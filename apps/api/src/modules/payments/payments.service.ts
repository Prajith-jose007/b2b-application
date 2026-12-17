import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import Stripe from 'stripe';
import { Database } from '../../common/db';
import { localDate } from '../../common/domain';
import { BookingsService } from '../bookings/bookings.service';
import type { User } from '@prisma/client';
@Injectable()
export class PaymentsService {
  private stripe: Stripe | null;
  constructor(
    @Inject(Database) private db: Database,
    @Inject(BookingsService) private bookings: BookingsService,
  ) {
    this.stripe = process.env.PAYMENT_SECRET_KEY
      ? new Stripe(process.env.PAYMENT_SECRET_KEY)
      : null;
  }
  private provider() {
    if (!this.stripe)
      throw new ServiceUnavailableException(
        'Payments are not configured. Add Stripe test credentials to enable checkout. Your reservation is not confirmed.',
      );
    return this.stripe;
  }
  client() {
    return this.provider();
  }
  async intent(user: User, id: string) {
    const stripe = this.provider();
    const b = await this.bookings.detail(user, id);
    if (b.guestId !== user.id)
      throw new BadRequestException('Only the guest can initialize payment.');
    if (b.paymentMethod !== 'CARD')
      throw new ConflictException('Online payment is required to confirm this reservation.');
    if (b.state !== 'PENDING_PAYMENT' || !b.expiresAt || b.expiresAt < new Date())
      throw new ConflictException('This checkout has expired or already progressed.');
    // Stripe key remains stable across process crashes and repeated requests.
    const intent = await stripe.paymentIntents.create(
      {
        amount: b.total,
        currency: b.currency.toLowerCase(),
        capture_method: 'manual',
        payment_method_types: ['card'],
        metadata: { bookingId: b.id },
        transfer_group: `booking:${b.id}`,
      },
      { idempotencyKey: `booking-intent:${b.id}` },
    );
    await this.db.payment.upsert({
      where: { providerIntentId: intent.id },
      create: {
        bookingId: b.id,
        providerIntentId: intent.id,
        amount: b.total,
        currency: b.currency,
        state: 'CREATED',
      },
      update: {},
    });
    return {
      clientSecret: intent.client_secret,
      publishableKey: process.env.PAYMENT_PUBLISHABLE_KEY,
    };
  }
  async webhook(raw: Buffer, signature: string) {
    const stripe = this.provider();
    if (!process.env.PAYMENT_WEBHOOK_SECRET)
      throw new ServiceUnavailableException('Webhook signing is not configured.');
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(raw, signature, process.env.PAYMENT_WEBHOOK_SECRET);
    } catch {
      throw new BadRequestException('Invalid webhook signature.');
    }
    await this.db.providerEvent.upsert({
      where: { id: event.id },
      create: { id: event.id, type: event.type, payload: JSON.parse(JSON.stringify(event)) },
      update: {},
    });
    await this.db.job.upsert({
      where: { key: `event:${event.id}` },
      create: { key: `event:${event.id}`, type: 'PROVIDER_EVENT', payload: { eventId: event.id } },
      update: {},
    });
    return { received: true };
  }
  async processEvent(eventId: string) {
    const event = await this.db.providerEvent.findUniqueOrThrow({ where: { id: eventId } });
    if (event.processedAt) return;
    const raw = event.payload as unknown as Stripe.Event;
    if (!raw.type.startsWith('payment_intent.')) {
      await this.db.providerEvent.update({
        where: { id: eventId },
        data: { processedAt: new Date() },
      });
      return;
    }
    const obj = raw.data.object as Stripe.PaymentIntent;
    // Retrieve authoritative state instead of applying potentially out-of-order payloads.
    const intent = await this.provider().paymentIntents.retrieve(obj.id);
    await this.db.$transaction(async (tx) => {
      const bookingId = intent.metadata.bookingId;
      if (!bookingId) return;
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${bookingId}::uuid FOR UPDATE`;
      const b = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { property: true },
      });
      if (!b) return;
      if (intent.amount !== b.total || intent.currency.toUpperCase() !== b.currency)
        throw new Error('Provider amount/currency mismatch');
      const payment = await tx.payment.upsert({
        where: { providerIntentId: intent.id },
        create: {
          bookingId: b.id,
          providerIntentId: intent.id,
          amount: b.total,
          currency: b.currency,
        },
        update: {},
      });
      const today = localDate(b.property.timezone);
      const stayDateCurrent =
        today >= b.checkIn.toISOString().slice(0, 10) &&
        today <= b.checkOut.toISOString().slice(0, 10);
      if (
        b.expiresAt &&
        b.expiresAt < new Date() &&
        !['CONFIRMED', 'COMPLETED'].includes(b.state) &&
        payment.state !== 'CAPTURE_PENDING' &&
        !stayDateCurrent
      ) {
        b.state = 'EXPIRED';
        await tx.booking.update({ where: { id: b.id }, data: { state: 'EXPIRED' } });
        await tx.inventoryClaim.updateMany({ where: { bookingId: b.id }, data: { active: false } });
      }
      if (intent.status === 'succeeded' && b.bookingMode === 'APPROVAL' && !b.approvedAt) {
        b.state = 'FAILED';
        await tx.booking.update({ where: { id: b.id }, data: { state: 'FAILED' } });
        await tx.inventoryClaim.updateMany({ where: { bookingId: b.id }, data: { active: false } });
      }
      const terminated = ['CANCELLED', 'DECLINED', 'EXPIRED', 'FAILED'].includes(b.state);
      if (intent.status === 'requires_capture') {
        if (terminated) {
          await tx.payment.update({ where: { id: payment.id }, data: { state: 'AUTHORIZED' } });
          await tx.job.upsert({
            where: { key: `cancel:${payment.id}` },
            create: {
              key: `cancel:${payment.id}`,
              type: 'CANCEL_PAYMENT',
              payload: { paymentId: payment.id },
            },
            update: {},
          });
        } else if (b.state !== 'CONFIRMED' && payment.state !== 'CAPTURE_PENDING') {
          await tx.payment.update({ where: { id: payment.id }, data: { state: 'AUTHORIZED' } });
          if (b.bookingMode === 'APPROVAL' && !b.approvedAt) {
            await tx.booking.update({
              where: { id: b.id },
              data: { state: 'PENDING_APPROVAL', expiresAt: new Date(Date.now() + 24 * 3600000) },
            });
          } else {
            await tx.payment.update({
              where: { id: payment.id },
              data: { state: 'CAPTURE_PENDING' },
            });
            await tx.booking.update({ where: { id: b.id }, data: { expiresAt: null } });
            await tx.job.upsert({
              where: { key: `capture:${payment.id}` },
              create: {
                key: `capture:${payment.id}`,
                type: 'CAPTURE',
                payload: { paymentId: payment.id },
              },
              update: {},
            });
          }
        }
      } else if (intent.status === 'succeeded') {
        if (payment.state === 'REFUNDED') {
          await tx.providerEvent.update({
            where: { id: eventId },
            data: { processedAt: new Date() },
          });
          return;
        }
        await tx.payment.update({ where: { id: payment.id }, data: { state: 'CAPTURED' } });
        const eventKey = `capture:${intent.id}`;
        await tx.ledgerEntry.createMany({
          data: [
            { eventKey, account: 'PROVIDER_CLEARING', amount: b.total, currency: b.currency },
            { eventKey, account: 'BOOKING_LIABILITY', amount: -b.total, currency: b.currency },
          ],
          skipDuplicates: true,
        });
        if (terminated)
          await tx.job.upsert({
            where: { key: `cancel:${payment.id}` },
            create: {
              key: `cancel:${payment.id}`,
              type: 'CANCEL_PAYMENT',
              payload: { paymentId: payment.id, refundAmount: b.cancellationRefundAmount ?? b.total },
            },
            update: {
              payload: { paymentId: payment.id, refundAmount: b.cancellationRefundAmount ?? b.total },
              state: 'PENDING',
              nextRunAt: new Date(),
            },
          });
        else {
          await tx.booking.update({
            where: { id: b.id },
            data: { state: 'CONFIRMED', confirmedAt: b.confirmedAt || new Date(), expiresAt: null },
          });
          await tx.inventoryClaim.updateMany({
            where: { bookingId: b.id, active: true },
            data: { kind: 'BOOKING' },
          });
        }
      } else if (
        intent.status === 'requires_payment_method' &&
        payment.state === 'CAPTURE_PENDING'
      ) {
        await tx.payment.update({ where: { id: payment.id }, data: { state: 'FAILED' } });
        if (!terminated && b.state !== 'CONFIRMED') {
          await tx.booking.update({
            where: { id: b.id },
            data: { state: 'FAILED', expiresAt: null },
          });
          await tx.inventoryClaim.updateMany({
            where: { bookingId: b.id },
            data: { active: false },
          });
        }
      } else if (intent.status === 'canceled') {
        await tx.payment.update({ where: { id: payment.id }, data: { state: 'VOIDED' } });
        if (!terminated && b.state !== 'CONFIRMED') {
          await tx.booking.update({
            where: { id: b.id },
            data: { state: 'FAILED', expiresAt: null },
          });
          await tx.inventoryClaim.updateMany({
            where: { bookingId: b.id },
            data: { active: false },
          });
        }
      }
      await tx.providerEvent.update({
        where: { id: eventId },
        data: { processedAt: new Date(), error: null },
      });
    });
  }
  async runJob(type: string, payload: unknown): Promise<void> {
    const data = payload as { paymentId?: string; eventId?: string; refundAmount?: number };
    if (type === 'PROVIDER_EVENT') return this.processEvent(data.eventId!);
    const p = await this.db.payment.findUniqueOrThrow({ where: { id: data.paymentId! } });
    const stripe = this.provider();
    if (type === 'CAPTURE') {
      const b = await this.db.booking.findUniqueOrThrow({ where: { id: p.bookingId } });
      if (['CANCELLED', 'EXPIRED', 'DECLINED', 'FAILED'].includes(b.state))
        return this.runJob('CANCEL_PAYMENT', payload);
      const intent = await stripe.paymentIntents.retrieve(p.providerIntentId);
      if (intent.status === 'requires_capture')
        await stripe.paymentIntents.capture(intent.id, {}, { idempotencyKey: `capture:${p.id}` });
      else if (intent.status !== 'succeeded')
        throw new Error(`Capture unavailable: ${intent.status}`);
      // Reservation confirmation still waits for the verified webhook.
    } else if (type === 'CANCEL_PAYMENT') {
      const refundAmount = Math.max(0, Math.min(p.amount, Math.trunc(data.refundAmount ?? p.amount)));
      if (refundAmount === 0) return;
      const intent = await stripe.paymentIntents.retrieve(p.providerIntentId);
      if (intent.status === 'succeeded') {
        const initiatedRefund = await stripe.refunds.create(
          {
            payment_intent: intent.id,
            ...(refundAmount < p.amount ? { amount: refundAmount } : {}),
          },
          { idempotencyKey: `refund:${p.id}:${refundAmount}` },
        );
        const refund = await stripe.refunds.retrieve(initiatedRefund.id);
        await this.db.$transaction(async (tx) => {
          await tx.refund.upsert({
            where: { providerRefundId: refund.id },
            create: {
              paymentId: p.id,
              providerRefundId: refund.id,
              amount: refund.amount,
              state: refund.status === 'succeeded' ? 'SUCCEEDED' : 'PROCESSING',
            },
            update: { state: refund.status === 'succeeded' ? 'SUCCEEDED' : 'PROCESSING' },
          });
          if (refund.status === 'succeeded') {
            if (refund.amount >= p.amount)
              await tx.payment.update({ where: { id: p.id }, data: { state: 'REFUNDED' } });
            await tx.ledgerEntry.createMany({
              data: [
                {
                  eventKey: `refund:${refund.id}`,
                  account: 'PROVIDER_CLEARING',
                  amount: -refund.amount,
                  currency: p.currency,
                },
                {
                  eventKey: `refund:${refund.id}`,
                  account: 'BOOKING_LIABILITY',
                  amount: refund.amount,
                  currency: p.currency,
                },
              ],
              skipDuplicates: true,
            });
          }
        });
        if (refund.status !== 'succeeded')
          throw new Error('Refund pending; reconciliation will retry.');
      } else if (intent.status !== 'canceled') {
        await stripe.paymentIntents.cancel(intent.id, {}, { idempotencyKey: `void:${p.id}` });
        await this.db.payment.update({ where: { id: p.id }, data: { state: 'VOIDED' } });
      }
    }
  }
}
