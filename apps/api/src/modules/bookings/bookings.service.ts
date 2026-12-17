import {
  Injectable,
  Inject,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  GoneException,
  BadRequestException,
} from '@nestjs/common';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { Prisma, User } from '@prisma/client';
import { quoteSchema } from '@rental/validation';
import { financeSettings } from '../../common/finance';
import { Database } from '../../common/db';
import { bookingWelcomeMessage } from '../../common/booking-welcome';
import { MessageHub } from '../messages/message-hub';
import { AirbnbCalendarService } from '../admin/airbnb-calendar.service';
import { hash, parse } from '../../common/http';
import { DAY, cancellationRefundAmount, hideGuestGuide, localDate, priceStay, stayNights } from '../../common/domain';
function guestHasCheckInDetails(timezone: string, checkIn: Date) {
  return localDate(timezone) >= checkIn.toISOString().slice(0, 10);
}
function withoutGuestLockbox<T extends { lockboxCode: string }>(booking: T) {
  const { lockboxCode, ...safe } = booking;
  return safe;
}
@Injectable()
export class BookingsService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(MessageHub) private messages: MessageHub,
    @Inject(AirbnbCalendarService) private airbnbCalendars: AirbnbCalendarService,
  ) {}
  async quote(user: User | undefined, input: unknown) {
    const v = parse(quoteSchema, input);
    const contactName = v.contactName || user?.name || 'Guest';
    const contactEmail = v.contactEmail || user?.email || null;
    const contactPhone = v.contactPhone;
    const nights = stayNights(v.checkIn, v.checkOut);
    const adults = v.adults ?? v.guests;
    const children = v.children ?? 0;
    const infants = v.infants ?? 0;
    const guestCount = adults + children;
    const p = await this.db.property.findFirst({
      where: { id: v.propertyId, status: 'PUBLISHED', host: { active: true } },
    });
    if (!p) throw new NotFoundException('This stay is no longer available.');
    const nonRefundableEligible = p.nonRefundableOptionEnabled && nights < 28 &&
      new Date(v.checkIn).getTime() <= Date.now() + 60 * DAY;
    if (v.nonRefundable && !nonRefundableEligible)
      throw new BadRequestException('The non-refundable rate is unavailable for these dates.');
    if (user && p.hostId === user.id)
      throw new BadRequestException('You cannot book your own property.');
    if (nights < p.minNights || nights > p.maxNights)
      throw new BadRequestException(
        `This stay requires between ${p.minNights} and ${p.maxNights} nights.`,
      );
    if (guestCount > p.guests)
      throw new BadRequestException(`This stay accommodates up to ${p.guests} guests.`);
    if (v.checkIn < localDate(p.timezone))
      throw new BadRequestException('Check-in must be today or later.');
    if (new Date(v.checkOut).getTime() > Date.now() + 730 * DAY)
      throw new BadRequestException('Choose dates within the next two years.');
    const checkIn = new Date(v.checkIn),
      checkOut = new Date(v.checkOut);
    const occupied = await this.db.inventoryClaim.count({
      where: {
        propertyId: p.id,
        active: true,
        checkIn: { lt: checkOut },
        checkOut: { gt: checkIn },
      },
    });
    if (occupied)
      throw new ConflictException('These dates are already reserved. Try a different stay.');
    const overrides = await this.db.nightlyPrice.findMany({
      where: { propertyId: p.id, night: { gte: checkIn, lt: checkOut } },
    });
    const rates = Array.from(
      { length: nights },
      (_, i) =>
        overrides.find((r) => r.night.getTime() === checkIn.getTime() + i * DAY)?.amount ??
        p.nightlyPrice,
    );
    const priorPaidBooking = await this.db.booking.findFirst({
      where: {
        state: { in: ['CONFIRMED', 'COMPLETED'] },
        payments: { some: { state: 'CAPTURED' } },
        OR: [
          ...(user ? [{ guestId: user.id }] : []),
          ...(contactEmail ? [{ contactEmail: { equals: contactEmail, mode: 'insensitive' as const } }] : []),
        ],
      },
      select: { id: true },
    });
    const amounts = priceStay(rates, p.cleaningFee, priorPaidBooking ? 1000 : 0);
    const discountedSubtotal = amounts.subtotal - amounts.repeatGuestDiscount;
    const nonRefundableDiscount = v.nonRefundable
      ? Math.floor((discountedSubtotal * p.nonRefundableDiscountBps) / 10000)
      : 0;
    const serviceFee = Math.round((discountedSubtotal - nonRefundableDiscount) * 0.12);
    const total = discountedSubtotal - nonRefundableDiscount + amounts.cleaningFee + serviceFee + amounts.tax;
    const { commissionBps, cancellationHours } = await financeSettings(this.db);
    const hostNet = Math.floor(
      ((discountedSubtotal - nonRefundableDiscount + amounts.cleaningFee) *
        (10000 - commissionBps)) /
        10000,
    );
    return this.db.quote.create({
      data: {
        ...v,
        guests: guestCount,
        adults,
        children,
        infants,
        userId: user?.id ?? null,
        contactName,
        contactEmail,
        contactPhone,
        checkIn,
        checkOut,
        nights,
        ...amounts,
        serviceFee,
        total,
        nonRefundable: v.nonRefundable,
        nonRefundableDiscount,
        hostNet,
        commissionBps,
        cancellationHours,
        shortTermCancellationPolicy: p.shortTermCancellationPolicy,
        longTermCancellationPolicy: p.longTermCancellationPolicy,
        policy: v.nonRefundable
          ? 'NON_REFUNDABLE_V1'
          : nights >= 28
            ? 'FIRM_LONG_TERM_V1'
            : 'FLEXIBLE_V2',
        // An imported Airbnb calendar is necessarily delayed. Require host approval
        // when sharing inventory across channels so a new direct hold is not instant-confirmed
        // against a reservation Airbnb has not exported yet.
        bookingMode: this.airbnbCalendars.hasCalendarFeed(p.airbnbCalendarUrlEncrypted) ? 'APPROVAL' : p.bookingMode,
        currency: p.currency,
        expiresAt: new Date(Date.now() + 10 * 60000),
      },
    });
  }
  async hold(user: User | undefined, quoteId: string, key: string) {
    const scope = hash(`${quoteId}:hold:${key}`),
      requestHash = hash(quoteId);
    try {
      return await this.db.$transaction(
        async (tx) => {
          const quote = await tx.quote.findFirst({
            where: {
              id: quoteId,
              OR: [
                { userId: user?.id ?? null },
                ...(user ? [{ userId: null, booking: { is: { guestId: user.id } } }] : []),
              ],
            },
          });
          if (!quote) throw new NotFoundException('Quote not found.');
          await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${quote.propertyId}::uuid FOR UPDATE`;
          const previous = await tx.idempotencyKey.findUnique({ where: { id: scope } });
          if (previous) {
            if (previous.requestHash !== requestHash)
              throw new ConflictException('Idempotency key was used for a different quote.');
            return tx.booking.findUniqueOrThrow({
              where: { id: previous.resourceId },
              include: { property: true },
            });
          }
          if (quote.expiresAt < new Date())
            throw new GoneException('Your quote expired. Check availability again.');
          const p = await tx.property.findUniqueOrThrow({
            where: { id: quote.propertyId },
            include: { host: true },
          });
          if (p.status !== 'PUBLISHED' || !p.host.active)
            throw new ConflictException('The listing is no longer available.');
          if (!quote.contactName)
            throw new BadRequestException('Guest details are missing. Check availability again.');
          // Expire only unpaid holds. Authorized/capture-in-flight claims remain until reconciled.
          const expired = await tx.booking.findMany({
            where: {
              propertyId: p.id,
              state: 'PENDING_PAYMENT',
              expiresAt: { lt: new Date() },
              payments: { none: { state: { in: ['AUTHORIZED', 'CAPTURE_PENDING', 'CREATING'] } } },
            },
          });
          const today = localDate(p.timezone);
          for (const b of expired) {
            const checkInDay = b.checkIn.toISOString().slice(0, 10);
            const checkOutDay = b.checkOut.toISOString().slice(0, 10);
            if (today >= checkInDay && today <= checkOutDay) continue;
            await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${b.id}::uuid FOR UPDATE`;
            const current = await tx.booking.findUniqueOrThrow({
              where: { id: b.id },
              include: { payments: true },
            });
            if (
              current.state !== 'PENDING_PAYMENT' ||
              !current.expiresAt ||
              current.expiresAt > new Date() ||
              current.payments.some((p) => ['AUTHORIZED', 'CAPTURE_PENDING'].includes(p.state))
            )
              continue;
            await tx.inventoryClaim.updateMany({
              where: { bookingId: b.id },
              data: { active: false },
            });
            await tx.booking.update({ where: { id: b.id }, data: { state: 'EXPIRED' } });
          }
          let guest = user;
          if (!guest) {
            const existingEmail = quote.contactEmail
              ? await tx.user.findUnique({ where: { email: quote.contactEmail }, select: { id: true } })
              : null;
            guest = await tx.user.create({
              data: {
                name: quote.contactName,
                email: existingEmail
                  ? `guest-${randomUUID()}@accounts.roam.invalid`
                  : quote.contactEmail || `guest-${randomUUID()}@accounts.roam.invalid`,
                passwordHash: await argon2.hash(randomBytes(32).toString('base64url')),
              },
            });
          }
          const cleaningCode = await tx.housekeepingTask.findFirst({
            where: {
              propertyId: p.id,
              taskType: 'CLEANING',
              status: { notIn: ['COMPLETED', 'SUPERVISOR_APPROVED'] },
              nextLockboxCode: { not: null },
              dueAt: { lte: quote.checkIn },
            },
            orderBy: { dueAt: 'desc' },
            select: { nextLockboxCode: true },
          });
          let lockboxCode = cleaningCode?.nextLockboxCode ?? null;
          if (!lockboxCode) {
            do { lockboxCode = String(randomInt(1000, 10000)); } while (lockboxCode === p.lockboxCode);
            await tx.property.update({ where: { id: p.id }, data: { lockboxCode } });
            await tx.booking.updateMany({
              where: { propertyId: p.id, state: { in: ['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED'] }, checkIn: { gt: new Date() }, checkedInAt: null },
              data: { lockboxCode, bookingConfirmationEmailSentAt: null, bookingConfirmationWhatsAppSentAt: null },
            });
          }
          const booking = await tx.booking.create({
            data: {
              quoteId: quote.id,
              propertyId: p.id,
              guestId: guest.id,
              contactName: quote.contactName,
              contactEmail: quote.contactEmail,
              contactPhone: quote.contactPhone,
              lockboxCode,
              hostId: p.hostId,
              checkIn: quote.checkIn,
              checkOut: quote.checkOut,
              guests: quote.guests,
              adults: quote.adults,
              children: quote.children,
              infants: quote.infants,
              nights: quote.nights,
              total: quote.total,
              hostNet: quote.hostNet,
              bookingMode: quote.bookingMode,
              currency: quote.currency,
              expiresAt: new Date(Date.now() + 15 * 60000),
            },
          });
          await tx.inventoryClaim.create({
            data: {
              propertyId: p.id,
              bookingId: booking.id,
              checkIn: quote.checkIn,
              checkOut: quote.checkOut,
              kind: 'HOLD',
            },
          });
          const conversation = await tx.conversation.create({ data: { bookingId: booking.id } });
          await tx.message.create({
            data: {
              conversationId: conversation.id,
              senderId: p.hostId,
              clientMessageId: `booking-welcome:${booking.id}`,
              body: bookingWelcomeMessage(quote.contactName || guest.name, p),
            },
          });
          await tx.idempotencyKey.create({
            data: { id: scope, requestHash, resourceId: booking.id },
          });
          if (user)
            await tx.auditLog.create({
              data: { actorId: user.id, action: 'BOOKING_HELD', resourceId: booking.id },
            });
          return { ...withoutGuestLockbox(booking), property: hideGuestGuide(p) };
        },
        { timeout: 15000 },
      );
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2004', 'P2010'].includes(e.code)
      )
        throw new ConflictException('These dates were just reserved. Please choose other dates.');
      throw e;
    }
  }
  async list(user: User, host = false) {
    const bookings = await this.db.booking.findMany({
      where: host ? { hostId: user.id } : { guestId: user.id },
      include: {
        property: true,
        guest: { select: { id: true, name: true, email: true } },
        payments: { select: { id: true, state: true } },
        reviews: { select: { id: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return host ? bookings : bookings.map((booking) => booking.state === 'CONFIRMED' && guestHasCheckInDetails(booking.property.timezone, booking.checkIn)
      ? booking
      : { ...withoutGuestLockbox(booking), property: hideGuestGuide(booking.property) });
  }
  async detail(user: User, id: string) {
    const b = await this.db.booking.findUnique({
      where: { id },
      include: { property: true, payments: true, quote: true },
    });
    if (!b || (![b.guestId, b.hostId].includes(user.id) && user.role !== 'ADMIN'))
      throw new NotFoundException();
    return b.guestId === user.id && (b.state !== 'CONFIRMED' || !guestHasCheckInDetails(b.property.timezone, b.checkIn))
      ? { ...withoutGuestLockbox(b), property: hideGuestGuide(b.property) }
      : b;
  }
  async submitCheckout(user: User, id: string, damageDescription?: string) {
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${id}::uuid FOR UPDATE`;
      const booking = await tx.booking.findUnique({ where: { id }, include: { property: true, conversation: { select: { id: true } } } });
      if (!booking || booking.guestId !== user.id) throw new NotFoundException();
      if (booking.checkoutSubmittedAt)
        throw new ConflictException('Checkout has already been submitted.');
      if (booking.state !== 'CONFIRMED' || !booking.checkedInAt)
        throw new ConflictException('Only a checked-in guest can submit checkout.');
      if (localDate(booking.property.timezone) < booking.checkOut.toISOString().slice(0, 10))
        throw new ConflictException('Checkout submission is available on your departure date.');
      const description = damageDescription?.trim();
      const updated = await tx.booking.update({ where: { id }, data: { checkoutSubmittedAt: new Date() } });
      const guestName = booking.contactName || user.name;
      if (booking.conversation) {
        await tx.message.create({
          data: {
            conversationId: booking.conversation.id,
            senderId: booking.hostId,
            clientMessageId: `checkout-thanks:${booking.id}`,
            body: `Thank you for staying with us, ${guestName}. We hope you had a wonderful stay at ${booking.property.title}. When you have a moment, please leave a review from My bookings → Review your stay. Your feedback helps our host and future guests.\n\nWarm regards,\n${booking.property.title}`,
          },
        });
      }
      if (description) {
        await tx.damageReport.create({
          data: {
            propertyId: booking.propertyId,
            bookingId: booking.id,
            reportedById: user.id,
            itemName: 'Guest checkout damage report',
            description,
            severity: 'MODERATE',
            currency: booking.currency,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'GUEST_CHECKOUT_SUBMITTED',
          resourceId: booking.id,
          detail: { damageReported: !!description },
        },
      });
      return { booking: updated, conversationId: booking.conversation?.id };
    });
    if (result.conversationId) await this.messages.publish(result.conversationId);
    return result.booking;
  }
  async adminCheckIn(adminId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${id}::uuid FOR UPDATE`;
      const booking = await tx.booking.findUnique({ where: { id }, include: { property: true } });
      if (!booking) throw new NotFoundException();
      if (booking.state !== 'CONFIRMED')
        throw new ConflictException('Only a confirmed reservation can be marked as checked in.');
      if (booking.checkedInAt) throw new ConflictException('This guest is already checked in.');
      const today = localDate(booking.property.timezone);
      const checkIn = booking.checkIn.toISOString().slice(0, 10);
      const checkOut = booking.checkOut.toISOString().slice(0, 10);
      if (today < checkIn || today >= checkOut)
        throw new ConflictException('Check-in can only be recorded during the guest’s stay dates.');
      const now = new Date();
      const updated = await tx.booking.update({
        where: { id },
        data: {
          expiresAt: null,
          checkedInAt: now,
        },
        include: { property: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: 'GUEST_CHECKED_IN',
          resourceId: id,
          detail: { paymentMethod: booking.paymentMethod },
        },
      });
      return updated;
    });
  }
  async cancel(user: User, id: string) {
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${id}::uuid FOR UPDATE`;
      const b = await tx.booking.findUnique({
        where: { id },
        include: { payments: true, property: true, payout: true, quote: true },
      });
      if (!b || (![b.guestId, b.hostId].includes(user.id) && user.role !== 'ADMIN'))
        throw new NotFoundException();
      if (b.state === 'CANCELLED') return;
      if (b.payout && ['PROCESSING', 'PAID'].includes(b.payout.state))
        throw new ConflictException(
          'This stay is in payout processing. Contact support for changes.',
        );
      if (
        ![
          'PENDING_PAYMENT',
          'PENDING_APPROVAL',
          'CONFIRMED',
          ...(user.role === 'ADMIN' ? ['COMPLETED'] : []),
        ].includes(b.state)
      )
        throw new ConflictException('This reservation cannot be cancelled.');
      if (b.payments.some((p) => p.state === 'CAPTURE_PENDING'))
        throw new ConflictException('Payment is being reconciled. Try again shortly.');
      const refundAmount = ['CONFIRMED', 'COMPLETED'].includes(b.state)
        ? cancellationRefundAmount({
            total: b.total,
            nights: b.nights,
            checkIn: b.checkIn,
            checkOut: b.checkOut,
            confirmedAt: b.confirmedAt,
            timezone: b.property.timezone,
            cancellationHours: b.quote.cancellationHours,
            nonRefundable: b.quote.nonRefundable,
          })
        : b.total;
      await tx.booking.update({
        where: { id },
        data: {
          state: 'CANCELLED',
          cancelledAt: new Date(),
          cancellationRefundAmount: refundAmount,
          expiresAt: null,
        },
      });
      await tx.inventoryClaim.updateMany({ where: { bookingId: id }, data: { active: false } });
      for (const p of b.payments)
        if (
          p.state === 'AUTHORIZED' || p.state === 'CREATED' ||
          (p.state === 'CAPTURED' && refundAmount > 0)
        )
          await tx.job.upsert({
            where: { key: `cancel:${p.id}` },
            create: {
              key: `cancel:${p.id}`,
              type: 'CANCEL_PAYMENT',
              payload: { paymentId: p.id, refundAmount: p.state === 'CAPTURED' ? refundAmount : undefined },
            },
            update: {
              payload: { paymentId: p.id, refundAmount: p.state === 'CAPTURED' ? refundAmount : undefined },
              state: 'PENDING',
              nextRunAt: new Date(),
            },
          });
      await tx.auditLog.create({
        data: { actorId: user.id, action: 'BOOKING_CANCELLED', resourceId: id },
      });
    });
    return this.detail(user, id);
  }
  async approve(user: User, id: string, approved: boolean) {
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${id}::uuid FOR UPDATE`;
      const b = await tx.booking.findUnique({
        where: { id },
        include: { payments: true, property: { select: { timezone: true } } },
      });
      if (!b || (b.hostId !== user.id && user.role !== 'ADMIN')) throw new NotFoundException();
      const today = localDate(b.property.timezone);
      const inStayDates =
        today >= b.checkIn.toISOString().slice(0, 10) &&
        today <= b.checkOut.toISOString().slice(0, 10);
      if (b.state !== 'PENDING_APPROVAL' || !b.expiresAt || (b.expiresAt < new Date() && !inStayDates))
        throw new ConflictException('This request is no longer awaiting approval.');
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: approved ? 'RESERVATION_APPROVED' : 'RESERVATION_DECLINED',
          resourceId: id,
        },
      });
      const payment = b.payments.find((p) => p.state === 'AUTHORIZED');
      if (!payment) throw new ConflictException('Payment authorization is required.');
      if (approved) {
        await tx.booking.update({
          where: { id },
          data: { state: 'PENDING_PAYMENT', approvedAt: new Date(), expiresAt: null },
        });
        await tx.payment.update({ where: { id: payment.id }, data: { state: 'CAPTURE_PENDING' } });
        await tx.job.upsert({
          where: { key: `capture:${payment.id}` },
          create: {
            key: `capture:${payment.id}`,
            type: 'CAPTURE',
            payload: { paymentId: payment.id },
          },
          update: {},
        });
      } else {
        await tx.booking.update({ where: { id }, data: { state: 'DECLINED', expiresAt: null } });
        await tx.inventoryClaim.updateMany({ where: { bookingId: id }, data: { active: false } });
        await tx.job.upsert({
          where: { key: `cancel:${payment.id}` },
          create: {
            key: `cancel:${payment.id}`,
            type: 'CANCEL_PAYMENT',
            payload: { paymentId: payment.id },
          },
          update: {},
        });
      }
    });
    return this.detail(user, id);
  }
}
