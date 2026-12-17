import { Inject, Injectable, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { User } from '@prisma/client';
import { Database } from '../../common/db';
import { PaymentsService } from '../payments/payments.service';
@Injectable()
export class PayoutsService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(PaymentsService) private payments: PaymentsService,
  ) {}
  async onboard(user: User) {
    const stripe = this.payments.client();
    const country = process.env.PAYMENT_HOST_COUNTRY;
    if (
      !country ||
      !process.env.PAYMENT_ONBOARDING_RETURN_URL ||
      !process.env.PAYMENT_ONBOARDING_REFRESH_URL
    )
      throw new ServiceUnavailableException(
        'Host payout country and onboarding return URLs must be configured by the marketplace operator.',
      );
    let account = await this.db.hostAccount.findUnique({ where: { userId: user.id } });
    if (!account) {
      const connected = await stripe.accounts.create(
        {
          type: 'express',
          country,
          email: user.email,
          capabilities: { transfers: { requested: true } },
          metadata: { userId: user.id },
        },
        { idempotencyKey: `host-account:${user.id}` },
      );
      account = await this.db.hostAccount.upsert({
        where: { userId: user.id },
        create: { userId: user.id, connectedAccountId: connected.id },
        update: {},
      });
    }
    const link = await stripe.accountLinks.create({
      account: account.connectedAccountId,
      refresh_url: process.env.PAYMENT_ONBOARDING_REFRESH_URL,
      return_url: process.env.PAYMENT_ONBOARDING_RETURN_URL,
      type: 'account_onboarding',
    });
    return { url: link.url };
  }
  async earnings(user: User) {
    const bookings = await this.db.booking.findMany({
      where: { hostId: user.id, state: { in: ['CONFIRMED', 'COMPLETED'] } },
      select: { hostNet: true, currency: true },
    });
    const payouts = await this.db.payout.findMany({
      where: { booking: { hostId: user.id } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const paid = await this.db.payout.groupBy({
      by: ['currency'],
      where: { booking: { hostId: user.id }, state: 'PAID' },
      _sum: { amount: true },
    });
    const currencies = Array.from(
      new Set([...bookings.map((b) => b.currency), ...paid.map((p) => p.currency)]),
    );
    const totalsByCurrency = currencies.map((currency) => ({
      currency,
      earnedMinor: bookings
        .filter((b) => b.currency === currency)
        .reduce((sum, b) => sum + b.hostNet, 0),
      paidMinor: paid.find((p) => p.currency === currency)?._sum.amount || 0,
    }));
    return {
      totalsByCurrency,
      earnedMinor: bookings.filter((b) => b.currency === 'USD').reduce((a, b) => a + b.hostNet, 0),
      paidMinor: payouts
        .filter((p) => p.state === 'PAID' && p.currency === 'USD')
        .reduce((a, p) => a + p.amount, 0),
      currency: 'USD',
      payouts,
      connected: !!(await this.db.hostAccount.findUnique({ where: { userId: user.id } })),
    };
  }
  async schedule() {
    if (!process.env.PAYMENT_SECRET_KEY) return;
    const delay = Number(process.env.PAYOUT_DELAY_DAYS || 2);
    if (!Number.isFinite(delay) || delay < 1)
      throw new Error('PAYOUT_DELAY_DAYS must be at least 1.');
    const due = await this.db.booking.findMany({
      where: {
        state: { in: ['COMPLETED', 'CANCELLED'] },
        payoutPaused: false,
        checkOut: { lt: new Date(Date.now() - delay * 86400000) },
        hostNet: { gt: 0 },
        payout: null,
        payments: { some: { state: 'CAPTURED' } },
      },
      include: { payments: { include: { refunds: true } } },
      take: 20,
    });
    for (const b of due) {
      if (b.state === 'CANCELLED' && (b.cancellationRefundAmount === null || b.cancellationRefundAmount >= b.total)) continue;
      if (b.payments.some((payment) => payment.refunds.some((refund) => refund.state !== 'SUCCEEDED'))) continue;
      const amount = b.state === 'CANCELLED'
        ? Math.floor((b.hostNet * (b.total - (b.cancellationRefundAmount || 0))) / b.total)
        : b.hostNet;
      if (amount <= 0) continue;
      await this.db.$transaction(async (tx) => {
        const p = await tx.payout.upsert({
          where: { bookingId: b.id },
          create: { bookingId: b.id, amount, currency: b.currency },
          update: {},
        });
        await tx.job.upsert({
          where: { key: `payout:${p.id}` },
          create: { key: `payout:${p.id}`, type: 'PAYOUT', payload: { payoutId: p.id } },
          update: {},
        });
      });
    }
  }
  async transfer(payoutId: string) {
    const stripe = this.payments.client();
    const payout = await this.db.$transaction(async (tx) => {
      const p = await tx.payout.findUniqueOrThrow({ where: { id: payoutId } });
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${p.bookingId}::uuid FOR UPDATE`;
      const current = await tx.payout.findUniqueOrThrow({ where: { id: p.id } });
      if (current.state === 'PAID' || current.state === 'CANCELLED') return null;
      const b = await tx.booking.findUniqueOrThrow({
        where: { id: p.bookingId },
        include: {
          host: { include: { hostAccount: true } },
          payments: { include: { refunds: true } },
          supportTickets: true,
        },
      });
      if (b.payoutPaused)
        throw new ConflictException('An administrator has placed this payout on hold.');
      const settledCancellation = b.state === 'CANCELLED' &&
        b.cancellationRefundAmount !== null && b.cancellationRefundAmount < b.total;
      if (
        (!settledCancellation && b.state !== 'COMPLETED') ||
        b.payments.some((x) => x.refunds.some((refund) => refund.state !== 'SUCCEEDED'))
      ) {
        await tx.payout.update({ where: { id: p.id }, data: { state: 'CANCELLED' } });
        return null;
      }
      const account = b.host.hostAccount;
      if (!account || !b.host.active)
        throw new ConflictException('Host payout onboarding is incomplete.');
      if (b.supportTickets.some((t) => t.state !== 'RESOLVED'))
        throw new ConflictException('An open support case is holding this payout.');
      const payment = b.payments.find((x) => x.state === 'CAPTURED');
      if (!payment) throw new ConflictException('Captured payment is required.');
      await tx.payout.update({ where: { id: p.id }, data: { state: 'PROCESSING', error: null } });
      return { ...p, account: account.connectedAccountId, intentId: payment.providerIntentId };
    });
    if (!payout) return;
    let charge: string | undefined;
    try {
      const account = await stripe.accounts.retrieve(payout.account);
      if (
        !account.payouts_enabled ||
        !account.details_submitted ||
        account.capabilities?.transfers !== 'active'
      )
        throw new ConflictException('The payment provider has not enabled host payouts.');
      const intent = await stripe.paymentIntents.retrieve(payout.intentId);
      charge =
        typeof intent.latest_charge === 'string' ? intent.latest_charge : intent.latest_charge?.id;
      if (!charge) throw new ConflictException('A settled charge is required.');
      const chargeState = await stripe.charges.retrieve(charge);
      if (chargeState.disputed || chargeState.amount_refunded >= chargeState.amount)
        throw new ConflictException('Disputed or refunded payments cannot be paid out.');
    } catch (error) {
      // No transfer has been attempted yet; it is safe to return the payout to a held state.
      await this.db.payout.updateMany({
        where: { id: payout.id, state: 'PROCESSING', providerTransferId: null },
        data: {
          state: 'HELD',
          error: error instanceof Error ? error.message : 'Provider eligibility check failed',
        },
      });
      throw error;
    }
    // Same key survives retries and process failure after a successful external transfer.
    const transfer = await stripe.transfers.create(
      {
        amount: payout.amount,
        currency: payout.currency.toLowerCase(),
        destination: payout.account,
        source_transaction: charge,
        transfer_group: `booking:${payout.bookingId}`,
        metadata: { bookingId: payout.bookingId, payoutId: payout.id },
      },
      { idempotencyKey: `payout:${payout.id}` },
    );
    await this.db.$transaction(async (tx) => {
      await tx.payout.update({
        where: { id: payout.id },
        data: { state: 'PAID', providerTransferId: transfer.id, error: null },
      });
      await tx.ledgerEntry.createMany({
        data: [
          {
            eventKey: `payout:${payout.id}`,
            account: 'BOOKING_LIABILITY',
            amount: payout.amount,
            currency: payout.currency,
          },
          {
            eventKey: `payout:${payout.id}`,
            account: 'PROVIDER_CLEARING',
            amount: -payout.amount,
            currency: payout.currency,
          },
        ],
        skipDuplicates: true,
      });
    });
  }
}
