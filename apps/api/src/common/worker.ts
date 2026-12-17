import { Queue, Worker as BullWorker } from 'bullmq';
import { randomInt } from 'node:crypto';
import { Inject, Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PayoutsService } from '../modules/payouts/payouts.service';
import { Database } from './db';
import { PaymentsService } from '../modules/payments/payments.service';
import { MessageHub } from '../modules/messages/message-hub';
import { localDate } from './domain';
import { bookingConfirmationMessage, bookingWelcomeLocation, bookingWelcomeMapUrl, bookingWelcomeMessage } from './booking-welcome';
import { AirbnbCalendarService } from '../modules/admin/airbnb-calendar.service';
import { BookingEmailService } from '../modules/admin/booking-email.service';
import { metaWhatsAppConfigured, sendMetaWhatsAppTemplate } from './whatsapp';
function whatsappNumber(phone: string, country: string) {
  const compact = phone.replace(/[\s().-]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  const countryCode = country.toLowerCase().includes('kenya')
    ? '254'
    : country.toLowerCase().includes('united kingdom')
      ? '44'
      : country.toLowerCase().includes('uae') || country.toLowerCase().includes('emirates')
        ? '971'
        : country.toLowerCase().includes('united states')
          ? '1'
          : null;
  if (!countryCode) return null;
  const national = compact.replace(/^0/, '');
  return /^\d{7,12}$/.test(national) ? `+${countryCode}${national}` : null;
}
function localMinuteOfDay(timezone: string, instant: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  return hour * 60 + minute;
}
@Injectable()
export class Worker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastInspectionSchedule = 0;
  private lastGuestGuideSchedule = 0;
  private lastDayOfCheckInSchedule = 0;
  private lastBookingConfirmationSchedule = 0;
  private lastAirbnbCalendarSync = 0;
  private lastBookingEmailSync = 0;
  private lastCheckoutCleaningSchedule = 0;
  private queue?: Queue;
  private consumer?: BullWorker;
  constructor(
    @Inject(Database) private db: Database,
    @Inject(PaymentsService) private payments: PaymentsService,
    @Inject(PayoutsService) private payouts: PayoutsService,
    @Inject(MessageHub) private messages: MessageHub,
    @Inject(AirbnbCalendarService) private airbnbCalendars: AirbnbCalendarService,
    @Inject(BookingEmailService) private bookingEmails: BookingEmailService,
  ) {}
  onModuleInit() {
    if (process.env.DISABLE_WORKER === 'true') return;
    if (process.env.REDIS_URL) {
      const url = new URL(process.env.REDIS_URL);
      const connection = {
        host: url.hostname,
        port: Number(url.port || 6379),
        username: url.username ? decodeURIComponent(url.username) : undefined,
        password: url.password ? decodeURIComponent(url.password) : undefined,
        db: Number(url.pathname.slice(1) || 0),
        ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
      };
      this.queue = new Queue('roam-jobs', {
        connection: { ...connection, maxRetriesPerRequest: 1 },
      });
      // BullMQ's repeat scheduler survives API restarts and runs once across the
      // worker fleet. The database lease still protects a property if a manual
      // sync or a second scheduler overlaps it.
      void this.queue.upsertJobScheduler(
        'airbnb-calendar-sync-every-30m',
        { every: 30 * 60 * 1000 },
        { name: 'airbnb-calendar-sync', data: {} },
      ).catch(() => console.warn('Could not register the recurring Airbnb calendar sync job.'));
      void this.queue.upsertJobScheduler(
        'booking-email-import-every-30m',
        { every: 30 * 60 * 1000 },
        { name: 'booking-email-import', data: {} },
      ).catch(() => console.warn('Could not register the recurring booking email import job.'));
      this.consumer = new BullWorker('roam-jobs', async (job) => {
        if (job.name === 'airbnb-calendar-sync') {
          await this.airbnbCalendars.syncConfigured();
          return;
        }
        if (job.name === 'booking-email-import') {
          await this.bookingEmails.sync(30);
          return;
        }
        if (job.data?.id) await this.execute(job.data.id);
      }, {
        connection: { ...connection, maxRetriesPerRequest: null },
        concurrency: 4,
      });
      this.queue.on('error', () =>
        console.warn('Redis producer unavailable; durable database fallback remains enabled.'),
      );
      this.consumer.on('error', () => console.warn('Redis consumer unavailable; reconnecting.'));
    }
    this.timer = setInterval(() => void this.tick(), 5000);
  }
  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.consumer?.close();
    await this.queue?.close();
  }
  private async execute(id: string) {
    const job = await this.db.job.findUnique({ where: { id } });
    if (!job || job.state !== 'PENDING' || job.nextRunAt > new Date()) return;
    const claimed = await this.db.job.updateMany({
      where: { id: job.id, state: 'PENDING' },
      data: { state: 'PROCESSING', nextRunAt: new Date() },
    });
    if (!claimed.count) return;
    try {
      if (job.type === 'PAYOUT')
        await this.payouts.transfer((job.payload as { payoutId: string }).payoutId);
      else await this.payments.runJob(job.type, job.payload);
      await this.db.job.update({ where: { id: job.id }, data: { state: 'DONE', error: null } });
    } catch (e) {
      await this.db.job.update({
        where: { id: job.id },
        data: {
          state: 'PENDING',
          attempts: { increment: 1 },
          error: e instanceof Error ? e.message : 'Job failed',
          nextRunAt: new Date(
            Date.now() + Math.min(3600000, 5000 * 2 ** Math.min(job.attempts, 10)),
          ),
        },
      });
    }
  }
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      // Recovery is safe because every provider operation has a persisted stable key.
      await this.db.job.updateMany({
        where: { state: 'PROCESSING', nextRunAt: { lt: new Date(Date.now() - 120000) } },
        data: { state: 'PENDING' },
      });
      const jobs = await this.db.job.findMany({
        where: { state: 'PENDING', nextRunAt: { lte: new Date() } },
        take: 10,
        orderBy: { createdAt: 'asc' },
      });
      for (const job of jobs) {
        if (!this.queue) {
          await this.execute(job.id);
          continue;
        }
        let timeout: NodeJS.Timeout | undefined;
        try {
          await Promise.race([
            this.queue.add(
              job.type,
              { id: job.id },
              { jobId: job.id, removeOnComplete: true, removeOnFail: true },
            ),
            new Promise((_, reject) => {
              timeout = setTimeout(() => reject(new Error('Redis dispatch timed out')), 2000);
            }),
          ]);
        } catch {
          await this.execute(job.id);
        } finally {
          if (timeout) clearTimeout(timeout);
        }
      }
      if (Date.now() - this.lastInspectionSchedule > 60000) {
        this.lastInspectionSchedule = Date.now();
        await this.scheduleInspectionTasks();
      }
      if (Date.now() - this.lastGuestGuideSchedule > 60000) {
        this.lastGuestGuideSchedule = Date.now();
        await this.sendDayBeforeCheckInReminders();
      }
      if (Date.now() - this.lastDayOfCheckInSchedule > 5000) {
        this.lastDayOfCheckInSchedule = Date.now();
        await this.sendDayOfCheckInDetails();
      }
      if (Date.now() - this.lastCheckoutCleaningSchedule > 60000) {
        this.lastCheckoutCleaningSchedule = Date.now();
        await this.scheduleCheckoutCleaningAlerts();
      }
      if (Date.now() - this.lastBookingConfirmationSchedule > 30000) {
        this.lastBookingConfirmationSchedule = Date.now();
        await this.sendBookingConfirmations();
      }
      // Without Redis, retain a process timer fallback. With Redis, the durable
      // repeat job above is the production scheduler.
      if (!this.queue && Date.now() - this.lastAirbnbCalendarSync > 30 * 60 * 1000) {
        this.lastAirbnbCalendarSync = Date.now();
        await this.airbnbCalendars.syncConfigured();
      }
      if (!this.queue && Date.now() - this.lastBookingEmailSync > 30 * 60 * 1000) {
        this.lastBookingEmailSync = Date.now();
        await this.bookingEmails.sync(30);
      }
      const expired = await this.db.booking.findMany({
        where: {
          state: { in: ['PENDING_PAYMENT', 'PENDING_APPROVAL'] },
          OR: [
            { expiresAt: { lt: new Date() } },
            { paymentMethod: 'OFFLINE', checkOut: { lt: new Date(Date.now() + 86400000) } },
          ],
        },
        include: { property: { select: { timezone: true } } },
        take: 30,
      });
      for (const b of expired) {
        const today = localDate(b.property.timezone);
        const checkIn = b.checkIn.toISOString().slice(0, 10);
        const checkOut = b.checkOut.toISOString().slice(0, 10);
        if (today >= checkIn && today <= checkOut) continue;
        await this.db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${b.propertyId}::uuid FOR UPDATE`;
          await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${b.id}::uuid FOR UPDATE`;
          const current = await tx.booking.findUniqueOrThrow({
            where: { id: b.id },
            include: { payments: true },
          });
          const holdExpired = !!current.expiresAt && current.expiresAt <= new Date();
          const offlineStayEnded = current.paymentMethod === 'OFFLINE' && today > checkOut;
          if (
            !['PENDING_PAYMENT', 'PENDING_APPROVAL'].includes(current.state) ||
            (!holdExpired && !offlineStayEnded) ||
            current.payments.some((p) => p.state === 'CAPTURE_PENDING')
          )
            return;
          await tx.booking.update({ where: { id: b.id }, data: { state: 'EXPIRED' } });
          await tx.inventoryClaim.updateMany({
            where: { bookingId: b.id },
            data: { active: false },
          });
          for (const p of current.payments)
            await tx.job.upsert({
              where: { key: `cancel:${p.id}` },
              create: {
                key: `cancel:${p.id}`,
                type: 'CANCEL_PAYMENT',
                payload: { paymentId: p.id },
              },
              update: {},
            });
        });
      }
      await this.db.booking.updateMany({
        where: { state: 'CONFIRMED', checkOut: { lt: new Date(Date.now() - 86400000) } },
        data: { state: 'COMPLETED' },
      });
      await this.payouts.schedule();
      await this.db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    } catch (e) {
      console.error('Worker cycle failed', e instanceof Error ? e.message : e);
    } finally {
      this.running = false;
    }
  }

  private async sendDayBeforeCheckInReminders(now = new Date()) {
    const emailConfigured = !!(process.env.EMAIL_PROVIDER_API_KEY && process.env.EMAIL_FROM);
    const useMetaWhatsApp = metaWhatsAppConfigured() && !!process.env.META_WHATSAPP_DAY_BEFORE_TEMPLATE;
    const useTwilioWhatsApp = !!(
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_WHATSAPP_FROM &&
      process.env.TWILIO_WHATSAPP_DAY_BEFORE_CONTENT_SID
    );
    const whatsappConfigured = useMetaWhatsApp || useTwilioWhatsApp;
    const candidateStart = new Date(now.getTime() - 2 * 86400000);
    const candidateEnd = new Date(now.getTime() + 3 * 86400000);
    const bookings = await this.db.booking.findMany({
      where: {
        state: 'CONFIRMED',
        checkIn: { gte: candidateStart, lte: candidateEnd },
        OR: [
          { dayBeforeCheckInMessageSentAt: null },
          ...(emailConfigured ? [{ dayBeforeCheckInEmailSentAt: null }] : []),
          ...(whatsappConfigured ? [{ dayBeforeCheckInWhatsAppSentAt: null, contactPhone: { not: null } }] : []),
        ],
      },
      include: {
        property: true,
        guest: { select: { id: true, name: true, email: true } },
        host: { select: { id: true } },
        conversation: true,
      },
      take: 100,
      orderBy: { checkIn: 'asc' },
    });
    for (const booking of bookings) {
      const { property } = booking;
      const today = localDate(property.timezone, now);
      const checkIn = booking.checkIn.toISOString().slice(0, 10);
      const reminderDate = new Date(`${checkIn}T00:00:00Z`);
      reminderDate.setUTCDate(reminderDate.getUTCDate() - 1);
      if (today !== reminderDate.toISOString().slice(0, 10)) continue;
      const isValleyHeights = property.title.toLowerCase().includes('valley heights');
      const isRiara = `${property.title} ${property.area || ''}`.toLowerCase().includes('riara');
      const mapUrl = bookingWelcomeMapUrl(property);
      const address = isRiara
        ? 'Riara One Residence\nRiara road\nLavington\nNairobi'
        : isValleyHeights
          ? 'Valley Heights Apartments\nOloitoktok road\nLavington\nNairobi'
          : bookingWelcomeLocation(property);
      const locationLabel = isRiara ? 'Riara location' : `${bookingWelcomeLocation(property)} location`;
      const message = [
        `Hello ${booking.contactName || booking.guest.name}, your check-in at ${property.title} is tomorrow (${checkIn}).`,
        '',
        `Location: ${isValleyHeights ? 'Please use this address and pin to locate the apartment at check-in time. Type this address on Uber.\n' : ''}${address}\n${mapUrl}`,
        'Your room number, Wi-Fi details, and self check-in door code will be sent on your check-in day.',
        isValleyHeights ? 'Check-in is from 14:00; please show your ID to building security.' : 'Check-in is from 14:00.',
      ].filter(Boolean).join('\n\n').slice(0, 4000);

      if (!booking.dayBeforeCheckInMessageSentAt && booking.conversation) {
        try {
          await this.db.message.upsert({
            where: {
              senderId_clientMessageId: {
                senderId: booking.host.id,
                clientMessageId: `${booking.id}:check-in-reminder`,
              },
            },
            create: {
              conversationId: booking.conversation.id,
              senderId: booking.host.id,
              clientMessageId: `${booking.id}:check-in-reminder`,
              body: message,
            },
            update: {},
          });
          await this.db.booking.update({
            where: { id: booking.id },
            data: { dayBeforeCheckInMessageSentAt: new Date() },
          });
          await this.messages.publish(booking.conversation.id);
        } catch (error) {
          console.error(
            'Guest check-in app message delivery failed.',
            error instanceof Error ? error.message : 'Unknown error',
          );
        }
      }

      const registeredEmail = booking.guest.email;
      const recipientEmail = registeredEmail.endsWith('@accounts.roam.invalid')
        ? booking.contactEmail || registeredEmail
        : registeredEmail;
      if (
        !booking.dayBeforeCheckInEmailSentAt &&
        emailConfigured &&
        !recipientEmail.endsWith('@accounts.roam.invalid')
      ) {
        try {
          const response = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.EMAIL_PROVIDER_API_KEY}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: process.env.EMAIL_FROM,
              to: [recipientEmail],
              subject: `Your check-in details for tomorrow · ${property.title}`,
              text: message,
            }),
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
          await this.db.booking.update({
            where: { id: booking.id },
            data: { dayBeforeCheckInEmailSentAt: new Date() },
          });
        } catch (error) {
          console.error(
            'Guest check-in email delivery failed.',
            error instanceof Error ? error.message : 'Unknown error',
          );
        }
      }

      if (whatsappConfigured && !booking.dayBeforeCheckInWhatsAppSentAt && booking.contactPhone) {
        const toNumber = whatsappNumber(booking.contactPhone, property.country);
        if (!toNumber) continue;
        try {
          if (useMetaWhatsApp) {
            await sendMetaWhatsAppTemplate(toNumber, process.env.META_WHATSAPP_DAY_BEFORE_TEMPLATE!, [
              booking.contactName || booking.guest.name,
              locationLabel,
              address,
              mapUrl,
            ]);
          } else {
          const accountSid = process.env.TWILIO_ACCOUNT_SID!;
          const authorization = Buffer.from(`${accountSid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
          const from = process.env.TWILIO_WHATSAPP_FROM!.startsWith('whatsapp:')
            ? process.env.TWILIO_WHATSAPP_FROM!
            : `whatsapp:${process.env.TWILIO_WHATSAPP_FROM}`;
          const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
            method: 'POST',
            headers: { Authorization: `Basic ${authorization}`, 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              To: `whatsapp:${toNumber}`,
              From: from,
              ContentSid: process.env.TWILIO_WHATSAPP_DAY_BEFORE_CONTENT_SID!,
              ContentVariables: JSON.stringify({
                '1': booking.contactName || booking.guest.name,
                '2': locationLabel,
                '3': address,
                '4': mapUrl,
              }),
            }),
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok) throw new Error(`WhatsApp provider returned ${response.status}`);
          }
          await this.db.booking.update({
            where: { id: booking.id },
            data: { dayBeforeCheckInWhatsAppSentAt: new Date() },
          });
        } catch (error) {
          console.error('Guest day-before check-in WhatsApp delivery failed.', error instanceof Error ? error.message : 'Unknown error');
        }
      }
    }
  }

  private async sendDayOfCheckInDetails(now = new Date()) {
    const emailEnabled = !!(process.env.EMAIL_PROVIDER_API_KEY && process.env.EMAIL_FROM);
    const useMetaWhatsApp = metaWhatsAppConfigured() && !!process.env.META_WHATSAPP_CHECKIN_TEMPLATE;
    const useTwilioWhatsApp = !!(
      process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_WHATSAPP_FROM && process.env.TWILIO_WHATSAPP_CHECKIN_CONTENT_SID
    );
    const whatsappEnabled = useMetaWhatsApp || useTwilioWhatsApp;
    const pending = [
      { dayOfCheckInMessageSentAt: null },
      ...(emailEnabled ? [{ dayOfCheckInEmailSentAt: null }] : []),
      ...(whatsappEnabled ? [{ dayOfCheckInWhatsAppSentAt: null, contactPhone: { not: null } }] : []),
    ];
    const bookings = await this.db.booking.findMany({
      where: { state: 'CONFIRMED', checkIn: { gte: new Date(now.getTime() - 86400000), lte: new Date(now.getTime() + 86400000) }, OR: pending },
      include: {
        property: true,
        guest: { select: { name: true, email: true } },
        host: { select: { id: true } },
        conversation: { select: { id: true } },
      },
      take: 100,
      orderBy: { checkIn: 'asc' },
    });
    for (const booking of bookings) {
      const { property } = booking;
      const checkIn = booking.checkIn.toISOString().slice(0, 10);
      if (localDate(property.timezone, now) !== checkIn) continue;
      const guestName = booking.contactName || booking.guest.name;
      const address = bookingWelcomeLocation(property);
      const mapUrl = bookingWelcomeMapUrl(property);
      const message = [
        `Hello ${guestName}, welcome to ${property.title}. Your self check-in details are below.`,
        `Room / apartment: ${property.roomNumber || 'Please contact your host for your room number.'}`,
        `Location: ${address}\n${mapUrl}`,
        booking.lockboxCode !== '0000' ? `Self check-in door code: ${booking.lockboxCode}` : 'Your host will send the self check-in door code shortly.',
        `Wi-Fi network: ${property.wifiNetwork || 'Please contact your host'}`,
        `Wi-Fi password: ${property.wifiPassword || 'Please contact your host'}`,
        `Equipment guide: ${property.equipmentGuide || 'Please message your host for equipment instructions.'}`,
        `House rules: ${property.guestRules || 'Please message your host if you need the house rules.'}`,
        'Check-in is from 14:00. Please present your ID to building security if required.',
      ].join('\n\n').slice(0, 4000);

      if (!booking.dayOfCheckInMessageSentAt && booking.conversation) {
        try {
          await this.db.message.upsert({
            where: { senderId_clientMessageId: { senderId: booking.host.id, clientMessageId: `${booking.id}:check-in-day-details` } },
            create: { conversationId: booking.conversation.id, senderId: booking.host.id, clientMessageId: `${booking.id}:check-in-day-details`, body: message },
            update: {},
          });
          await this.db.booking.update({ where: { id: booking.id }, data: { dayOfCheckInMessageSentAt: new Date() } });
          await this.messages.publish(booking.conversation.id);
        } catch (error) {
          console.error('Guest check-in-day app message delivery failed.', error instanceof Error ? error.message : 'Unknown error');
        }
      }

      const recipientEmail = booking.contactEmail || booking.guest.email;
      if (!booking.dayOfCheckInEmailSentAt && emailEnabled && !recipientEmail.endsWith('@accounts.roam.invalid')) {
        try {
          const response = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env.EMAIL_PROVIDER_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [recipientEmail], subject: `Your self check-in details · ${property.title}`, text: message }),
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
          await this.db.booking.update({ where: { id: booking.id }, data: { dayOfCheckInEmailSentAt: new Date() } });
        } catch (error) {
          console.error('Guest check-in-day email delivery failed.', error instanceof Error ? error.message : 'Unknown error');
        }
      }

      if (whatsappEnabled && !booking.dayOfCheckInWhatsAppSentAt && booking.contactPhone) {
        // Send at 06:00 or on the first worker poll after 06:00 in the property's
        // own timezone. Never send access codes before the scheduled morning.
        if (localMinuteOfDay(property.timezone, now) < 6 * 60) continue;
        const toNumber = whatsappNumber(booking.contactPhone, property.country);
        if (!toNumber) continue;
        try {
          const values = [
            guestName,
            property.roomNumber || 'Contact your host for your apartment number.',
            property.blockFloorDoor || 'Contact your host for block, floor, and door details.',
            booking.lockboxCode !== '0000' ? booking.lockboxCode : 'Your host will send this shortly.',
            property.wifiNetwork || 'Not provided',
            property.wifiPassword || 'Not provided',
          ];
          if (useMetaWhatsApp) {
            await sendMetaWhatsAppTemplate(toNumber, process.env.META_WHATSAPP_CHECKIN_TEMPLATE!, values);
          } else {
            const accountSid = process.env.TWILIO_ACCOUNT_SID!;
            const authorization = Buffer.from(`${accountSid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
            const from = process.env.TWILIO_WHATSAPP_FROM!.startsWith('whatsapp:') ? process.env.TWILIO_WHATSAPP_FROM! : `whatsapp:${process.env.TWILIO_WHATSAPP_FROM}`;
            const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
              method: 'POST',
              headers: { Authorization: `Basic ${authorization}`, 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({ To: `whatsapp:${toNumber}`, From: from, ContentSid: process.env.TWILIO_WHATSAPP_CHECKIN_CONTENT_SID!, ContentVariables: JSON.stringify(Object.fromEntries(values.map((value, index) => [String(index + 1), value]))) }),
              signal: AbortSignal.timeout(10000),
            });
            if (!response.ok) throw new Error(`WhatsApp provider returned ${response.status}`);
          }
          await this.db.booking.update({ where: { id: booking.id }, data: { dayOfCheckInWhatsAppSentAt: new Date() } });
        } catch (error) {
          console.error('Guest check-in-day WhatsApp delivery failed.', error instanceof Error ? error.message : 'Unknown error');
        }
      }
    }
  }

  private async sendBookingConfirmations() {
    const emailEnabled = !!(process.env.EMAIL_PROVIDER_API_KEY && process.env.EMAIL_FROM);
    const useMetaWhatsApp = metaWhatsAppConfigured() && !!process.env.META_WHATSAPP_BOOKING_TEMPLATE;
    const useTwilioWhatsApp = !!(
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_WHATSAPP_FROM &&
      process.env.TWILIO_WHATSAPP_CONTENT_SID
    );
    const whatsappEnabled = useMetaWhatsApp || useTwilioWhatsApp;
    const pending = [
      { bookingConfirmationMessageSentAt: null },
      ...(emailEnabled ? [{ bookingConfirmationEmailSentAt: null }] : []),
      ...(whatsappEnabled
        ? [{ bookingConfirmationWhatsAppSentAt: null, contactPhone: { not: null } }]
        : []),
    ];
    if (!pending.length) return;
    const bookings = await this.db.booking.findMany({
      where: {
        state: 'CONFIRMED',
        OR: pending,
      },
      include: {
        property: {
          select: {
            title: true,
            area: true,
            city: true,
            country: true,
            latitude: true,
            longitude: true,
          },
        },
        guest: { select: { name: true, email: true } },
        host: { select: { id: true } },
        conversation: { select: { id: true } },
      },
      orderBy: { confirmedAt: 'asc' },
      take: 100,
    });
    for (const booking of bookings) {
      const property = booking.property;
      const guestName = booking.contactName || booking.guest.name;
      const checkIn = booking.checkIn.toISOString().slice(0, 10);
      const checkOut = booking.checkOut.toISOString().slice(0, 10);
      const message = bookingConfirmationMessage(guestName, property, booking.checkIn, booking.checkOut);
      const welcomeMessage = bookingWelcomeMessage(guestName, property);
      const recipientEmail = booking.contactEmail || booking.guest.email;

      if (!booking.bookingConfirmationMessageSentAt && booking.conversation) {
        try {
          await this.db.message.create({
            data: {
              conversationId: booking.conversation.id,
              senderId: booking.host.id,
              clientMessageId: `booking-confirmation:${booking.id}`,
              body: message,
            },
          });
          await this.db.booking.update({
            where: { id: booking.id },
            data: { bookingConfirmationMessageSentAt: new Date() },
          });
          await this.messages.publish(booking.conversation.id);
        } catch (error) {
          console.error('Booking confirmation app message delivery failed.', error instanceof Error ? error.message : 'Unknown error');
        }
      }

      if (
        emailEnabled &&
        !booking.bookingConfirmationEmailSentAt &&
        !recipientEmail.endsWith('@accounts.roam.invalid')
      ) {
        try {
          const response = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.EMAIL_PROVIDER_API_KEY}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: process.env.EMAIL_FROM,
              to: [recipientEmail],
              subject: `Booking confirmed — ${property.title}`,
              text: welcomeMessage,
            }),
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
          await this.db.booking.update({
            where: { id: booking.id },
            data: { bookingConfirmationEmailSentAt: new Date() },
          });
        } catch (error) {
          console.error(
            'Booking confirmation email delivery failed.',
            error instanceof Error ? error.message : 'Unknown error',
          );
        }
      }

      if (whatsappEnabled && !booking.bookingConfirmationWhatsAppSentAt && booking.contactPhone) {
        const toNumber = whatsappNumber(booking.contactPhone, property.country);
        if (!toNumber) continue;
        try {
          if (useMetaWhatsApp) {
            await sendMetaWhatsAppTemplate(toNumber, process.env.META_WHATSAPP_BOOKING_TEMPLATE!, [
              guestName,
              bookingWelcomeLocation(property),
            ]);
          } else {
          const accountSid = process.env.TWILIO_ACCOUNT_SID!;
          const credentials = Buffer.from(
            `${accountSid}:${process.env.TWILIO_AUTH_TOKEN}`,
          ).toString('base64');
          const from = process.env.TWILIO_WHATSAPP_FROM!.startsWith('whatsapp:')
            ? process.env.TWILIO_WHATSAPP_FROM!
            : `whatsapp:${process.env.TWILIO_WHATSAPP_FROM}`;
          const response = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${credentials}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: new URLSearchParams({
                To: `whatsapp:${toNumber}`,
                From: from,
                ContentSid: process.env.TWILIO_WHATSAPP_CONTENT_SID!,
                ContentVariables: JSON.stringify({
                  '1': guestName,
                  '2': bookingWelcomeLocation(property),
                }),
              }),
              signal: AbortSignal.timeout(10000),
            },
          );
          if (!response.ok) throw new Error(`WhatsApp provider returned ${response.status}`);
          }
          await this.db.booking.update({
            where: { id: booking.id },
            data: { bookingConfirmationWhatsAppSentAt: new Date() },
          });
        } catch (error) {
          console.error(
            'Booking confirmation WhatsApp delivery failed.',
            error instanceof Error ? error.message : 'Unknown error',
          );
        }
      }
    }
  }

  private async scheduleCheckoutCleaningAlerts(now = new Date()) {
    const candidates = await this.db.booking.findMany({
      where: {
        state: { in: ['CONFIRMED', 'COMPLETED'] },
        checkOut: {
          gte: new Date(now.getTime() - 86400000),
          lte: new Date(now.getTime() + 3 * 86400000),
        },
      },
      include: {
        property: {
          select: { id: true, title: true, roomNumber: true, timezone: true, lockboxCode: true },
        },
      },
      take: 300,
      orderBy: { checkOut: 'asc' },
    });

    for (const booking of candidates) {
      const tomorrow = new Date(`${localDate(booking.property.timezone, now)}T00:00:00.000Z`);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      if (booking.checkOut.toISOString().slice(0, 10) !== tomorrow.toISOString().slice(0, 10))
        continue;

      const nextBooking = await this.db.booking.findFirst({
        where: {
          propertyId: booking.propertyId,
          id: { not: booking.id },
          state: { in: ['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED'] },
          checkIn: { gte: booking.checkOut },
          checkedInAt: null,
        },
        select: { id: true, lockboxCode: true },
        orderBy: { checkIn: 'asc' },
      });
      const currentTask = await this.db.housekeepingTask.findUnique({
        where: { bookingId_taskType: { bookingId: booking.id, taskType: 'CLEANING' } },
        select: { id: true, nextLockboxCode: true, staffAlertSentAt: true },
      });
      let nextLockboxCode = currentTask?.nextLockboxCode ?? null;
      if (nextBooking && !nextLockboxCode) {
        nextLockboxCode = nextBooking.lockboxCode;
        if (nextLockboxCode === booking.property.lockboxCode) {
          do {
            nextLockboxCode = String(randomInt(1000, 10000));
          } while (nextLockboxCode === booking.property.lockboxCode);
          // Reserve this code for the future guest; activate it only after cleaning.
          await this.db.booking.update({
            where: { id: nextBooking.id },
            data: { lockboxCode: nextLockboxCode },
          });
        }
      }
      const instructions = [
        `Guest checks out tomorrow. Clean and prepare ${booking.property.title} after the 10:00 checkout.`,
        booking.property.roomNumber ? `Room number: ${booking.property.roomNumber}.` : null,
        nextBooking && nextLockboxCode
          ? `After cleaning, set the lockbox to ${nextLockboxCode} for the next guest.`
          : 'No next reservation is booked yet. The lockbox code will be rotated when cleaning is completed.',
      ]
        .filter(Boolean)
        .join(' ');
      if (!currentTask) {
        await this.db.housekeepingTask.create({
          data: {
            propertyId: booking.propertyId,
            bookingId: booking.id,
            taskType: 'CLEANING',
            priority: 'HIGH',
            dueAt: booking.checkOut,
            nextLockboxCode,
            instructions,
          },
        });
      } else if (currentTask.nextLockboxCode !== nextLockboxCode) {
        await this.db.housekeepingTask.update({
          where: { id: currentTask.id },
          data: {
            nextLockboxCode,
            instructions,
            ...(currentTask.staffAlertSentAt ? { staffAlertSentAt: null } : {}),
          },
        });
      }
    }

    // Airbnb stays are inventory claims, not local Bookings. Give housekeeping
    // the same one-day checkout lead time while retaining the external UID as
    // an idempotency key and keeping guest details out of the task.
    const externalClaims = await this.db.inventoryClaim.findMany({
      where: {
        source: 'AIRBNB', kind: 'EXTERNAL_BOOKING', active: true,
        checkOut: { gte: new Date(now.getTime() - 86400000), lte: new Date(now.getTime() + 3 * 86400000) },
        externalEventUid: { not: null },
      },
      include: { property: { select: { id: true, title: true, roomNumber: true, timezone: true, lockboxCode: true } } },
      take: 500,
    });
    for (const claim of externalClaims) {
      const tomorrow = new Date(`${localDate(claim.property.timezone, now)}T00:00:00.000Z`);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      if (claim.checkOut.toISOString().slice(0, 10) !== tomorrow.toISOString().slice(0, 10) || !claim.externalEventUid) continue;
      const taskUid = `airbnb-cleaning:${claim.externalEventUid}`;
      const existingTask = await this.db.housekeepingTask.findUnique({
        where: { externalEventUid: taskUid },
        select: { id: true, nextLockboxCode: true, staffAlertSentAt: true, status: true },
      });
      const nextBooking = await this.db.booking.findFirst({
        where: { propertyId: claim.propertyId, state: { in: ['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED'] }, checkIn: { gte: claim.checkOut }, checkedInAt: null },
        orderBy: { checkIn: 'asc' }, select: { id: true, lockboxCode: true },
      });
      let nextLockboxCode = existingTask?.nextLockboxCode ?? nextBooking?.lockboxCode ?? null;
      if (nextBooking && nextLockboxCode === claim.property.lockboxCode) {
        do { nextLockboxCode = String(randomInt(1000, 10000)); } while (nextLockboxCode === claim.property.lockboxCode);
        await this.db.booking.update({ where: { id: nextBooking.id }, data: { lockboxCode: nextLockboxCode } });
      }
      const instructions = [
        `Airbnb guest checks out tomorrow. Clean and prepare ${claim.property.title} after the 10:00 checkout.`,
        claim.property.roomNumber ? `Room number: ${claim.property.roomNumber}.` : null,
        nextBooking && nextLockboxCode ? `After cleaning, set the lockbox to ${nextLockboxCode} for the next guest.` : 'No next reservation is booked yet. The code will be rotated when cleaning is completed.',
      ].filter(Boolean).join(' ');
      if (existingTask?.status === 'CANCELLED') {
        await this.db.housekeepingTask.update({ where: { id: existingTask.id }, data: { status: 'PENDING', dueAt: claim.checkOut, nextLockboxCode, instructions } });
      } else {
        await this.db.housekeepingTask.upsert({
          where: { externalEventUid: taskUid },
          create: { propertyId: claim.propertyId, externalEventUid: taskUid, taskType: 'CLEANING', priority: 'HIGH', dueAt: claim.checkOut, nextLockboxCode, instructions },
          update: { dueAt: claim.checkOut, nextLockboxCode, instructions, ...(existingTask?.staffAlertSentAt ? { staffAlertSentAt: null } : {}) },
        });
      }
    }

    const inactiveExternalClaims = await this.db.inventoryClaim.findMany({
      where: { source: 'AIRBNB', kind: 'EXTERNAL_BOOKING', active: false, externalEventUid: { not: null } },
      select: { externalEventUid: true }, take: 1000,
    });
    if (inactiveExternalClaims.length) {
      await this.db.housekeepingTask.updateMany({
        where: { externalEventUid: { in: inactiveExternalClaims.map((claim) => `airbnb-cleaning:${claim.externalEventUid}`) }, status: { in: ['PENDING', 'ASSIGNED'] } },
        data: { status: 'CANCELLED' },
      });
    }

    if (!(process.env.EMAIL_PROVIDER_API_KEY && process.env.EMAIL_FROM)) return;
    const tasks = await this.db.housekeepingTask.findMany({
      where: {
        taskType: 'CLEANING',
        status: { notIn: ['COMPLETED', 'SUPERVISOR_APPROVED'] },
        staffAlertSentAt: null,
        assignedToId: { not: null },
        dueAt: { gte: new Date(now.getTime() - 2 * 86400000), lte: new Date(now.getTime() + 3 * 86400000) },
      },
      include: {
        assignedTo: { select: { name: true, email: true } },
        property: { select: { title: true, roomNumber: true, timezone: true } },
        booking: {
          select: { checkOut: true, contactName: true, guest: { select: { name: true } } },
        },
      },
      take: 100,
      orderBy: { dueAt: 'asc' },
    });
    for (const task of tasks) {
      const checkoutTomorrow = new Date(`${localDate(task.property.timezone, now)}T00:00:00.000Z`);
      checkoutTomorrow.setUTCDate(checkoutTomorrow.getUTCDate() + 1);
      const checkoutDate = task.booking?.checkOut ?? task.dueAt;
      if (!checkoutDate || checkoutDate.toISOString().slice(0, 10) !== checkoutTomorrow.toISOString().slice(0, 10)) continue;
      if (!task.assignedTo?.email || task.assignedTo.email.endsWith('@accounts.roam.invalid'))
        continue;
      const guest = task.booking?.contactName || task.booking?.guest.name || 'the Airbnb guest';
      const details = [
        `Hello ${task.assignedTo.name},`,
        '',
        `Cleaning is scheduled for tomorrow after ${guest} checks out of ${task.property.title} at 10:00.`,
        task.property.roomNumber ? `Room number: ${task.property.roomNumber}.` : null,
        task.nextLockboxCode
          ? `After cleaning, set the lockbox to ${task.nextLockboxCode} for the next guest.`
          : 'There is no next booking yet. The code will be rotated when cleaning is completed.',
        '',
        'Please mark the cleaning task complete in the ROAM administration workspace and upload completion evidence.',
      ]
        .filter(Boolean)
        .join('\n');
      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.EMAIL_PROVIDER_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: process.env.EMAIL_FROM,
            to: [task.assignedTo.email],
            subject: `Cleaning scheduled tomorrow · ${task.property.title}`,
            text: details,
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
        await this.db.housekeepingTask.update({
          where: { id: task.id },
          data: { staffAlertSentAt: new Date() },
        });
      } catch (error) {
        console.error(
          'Cleaning staff alert delivery failed.',
          error instanceof Error ? error.message : 'Unknown error',
        );
      }
    }
  }

  private async scheduleInspectionTasks() {
    const bookings = await this.db.booking.findMany({
      where: {
        state: { in: ['CONFIRMED', 'COMPLETED'] },
        checkOut: { gte: new Date(Date.now() - 7 * 86400000) },
        OR: [
          { checkIn: { lte: new Date(Date.now() + 2 * 86400000) } },
          { checkOut: { lte: new Date(Date.now() + 86400000) } },
        ],
      },
      include: { property: true },
      take: 500,
      orderBy: { checkIn: 'asc' },
    });
    for (const booking of bookings) {
      const today = localDate(booking.property.timezone);
      const tomorrow = new Date(`${today}T00:00:00.000Z`);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      const todayText = booking.checkIn.toISOString().slice(0, 10);
      const checkoutText = booking.checkOut.toISOString().slice(0, 10);
      const kind =
        todayText >= today && booking.checkIn <= tomorrow
          ? 'PRE_CHECK_IN'
          : checkoutText <= today
            ? 'CHECK_OUT'
            : null;
      if (!kind) continue;
      const taskType = kind === 'PRE_CHECK_IN' ? 'PRE_CHECK_IN_INSPECTION' : 'CHECK_OUT_INSPECTION';
      const priorInspection =
        kind === 'CHECK_OUT'
          ? await this.db.propertyInspection.findUnique({
              where: { bookingId_kind: { bookingId: booking.id, kind: 'PRE_CHECK_IN' } },
              include: { items: true },
            })
          : null;
      const template = priorInspection
        ? null
        : await this.db.inspectionTemplate.findFirst({
            where: {
              active: true,
              OR: [
                { propertyId: booking.propertyId },
                {
                  propertyId: null,
                  propertyCategory: booking.property.category,
                  bedrooms: booking.property.bedrooms,
                },
                { propertyId: null, propertyCategory: booking.property.category, bedrooms: null },
                { propertyId: null, propertyCategory: null, bedrooms: null },
              ],
            },
            orderBy: [{ propertyId: 'desc' }, { bedrooms: 'desc' }],
            include: {
              categories: {
                orderBy: { sortOrder: 'asc' },
                include: { items: { where: { enabled: true }, orderBy: { sortOrder: 'asc' } } },
              },
            },
          });
      const categories =
        template?.categories.map((category) => ({
          ...category,
          items: category.items.filter(
            (item) =>
              !item.bedroomCounts.length || item.bedroomCounts.includes(booking.property.bedrooms),
          ),
        })) || [];
      const snapshot =
        priorInspection?.templateSnapshot ||
        (template
          ? {
              id: template.id,
              name: template.name,
              version: template.version,
              categories: categories.map((c) => ({
                name: c.name,
                items: c.items.map((i) => ({
                  id: i.id,
                  name: i.name,
                  description: i.description,
                  expectedQuantity: i.expectedQuantity,
                  mandatory: i.mandatory,
                })),
              })),
            }
          : { categories: [] });
      const checklistItems =
        priorInspection?.items.map((item) => ({
          templateItemId: item.templateItemId,
          nameSnapshot: item.nameSnapshot,
          categorySnapshot: item.categorySnapshot,
          descriptionSnapshot: item.descriptionSnapshot,
          mandatory: item.mandatory,
          expectedQuantity: item.expectedQuantity,
          currency: item.currency,
        })) ||
        categories.flatMap((c) =>
          c.items.map((item) => ({
            templateItemId: item.id,
            nameSnapshot: item.name,
            categorySnapshot: c.name,
            descriptionSnapshot: item.description,
            mandatory: item.mandatory,
            expectedQuantity: item.expectedQuantity,
            currency: booking.property.currency,
          })),
        );
      await this.db.$transaction(async (tx) => {
        let inspectionId: string | null = null;
        if (template) {
          const inspection = await tx.propertyInspection.upsert({
            where: { bookingId_kind: { bookingId: booking.id, kind } },
            create: {
              propertyId: booking.propertyId,
              bookingId: booking.id,
              inspectorId: null,
              kind,
              templateVersion: priorInspection?.templateVersion ?? template?.version,
              templateSnapshot: snapshot,
              items: { create: checklistItems },
            },
            update: {},
          });
          inspectionId = inspection.id;
        }
        await tx.housekeepingTask.upsert({
          where: { bookingId_taskType: { bookingId: booking.id, taskType } },
          create: {
            propertyId: booking.propertyId,
            bookingId: booking.id,
            inspectionId,
            taskType,
            priority: kind === 'PRE_CHECK_IN' ? 'HIGH' : 'NORMAL',
            dueAt: kind === 'PRE_CHECK_IN' ? booking.checkIn : booking.checkOut,
            instructions: template
              ? `${kind.replaceAll('_', ' ').toLowerCase()} inspection task.`
              : 'Create an inspection checklist template, then start the property inspection.',
          },
          update: inspectionId ? { inspectionId } : {},
        });
        if (kind === 'CHECK_OUT') {
          await tx.housekeepingTask.upsert({
            where: { bookingId_taskType: { bookingId: booking.id, taskType: 'CLEANING' } },
            create: {
              propertyId: booking.propertyId,
              bookingId: booking.id,
              taskType: 'CLEANING',
              priority: 'HIGH',
              dueAt: booking.checkOut,
              instructions: 'Guest checked out. Clean and prepare the apartment for the next stay.',
            },
            update: {},
          });
        }
      });
    }
  }
}
