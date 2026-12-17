import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { z } from 'zod';
import * as argon2 from 'argon2';
import { adminUserSchema } from '@rental/validation';
import { Database } from '../../common/db';
import { AuthRequest, SessionGuard, parse, requireRole } from '../../common/http';
import { localDate, publicUser } from '../../common/domain';
import { protectPrivilegedAccount } from '../../common/admin-access';
import { updateAdminUser } from '../../common/admin-users';
@Controller('admin')
@UseGuards(SessionGuard)
export class AdminOperationsController {
  constructor(@Inject(Database) private db: Database) {}
  @Post('users') async createUser(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const { password, ...data } = parse(
      adminUserSchema.extend({ password: z.string().min(12).max(128) }),
      body,
    );
    protectPrivilegedAccount(req.user, 'GUEST', data.role);
    const user = await this.db.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: { ...data, passwordHash: await argon2.hash(password) },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'USER_CREATED',
          resourceId: u.id,
          detail: { role: u.role },
        },
      });
      return u;
    });
    return { data: { ...publicUser(user), active: user.active } };
  }
  @Patch('users/:id') async updateUser(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    return {
      data: await updateAdminUser(
        this.db,
        req.user,
        parse(z.uuid(), rawId),
        parse(adminUserSchema, body),
      ),
    };
  }
  @Post('users/:id/revoke-sessions') async revoke(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId);
    if (id === req.user.id) throw new ConflictException('Use Sign out for your current account.');
    const target = await this.db.user.findUnique({ where: { id } });
    if (!target) throw new NotFoundException();
    protectPrivilegedAccount(req.user, target.role);
    return {
      data: await this.db.$transaction(async (tx) => {
        const result = await tx.session.deleteMany({ where: { userId: id } });
        await tx.auditLog.create({
          data: { actorId: req.user.id, action: 'SESSIONS_REVOKED', resourceId: id },
        });
        return { revoked: result.count };
      }),
    };
  }
  @Get('properties/:id/calendar') async calendar(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Query('month') rawMonth?: string,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId);
    const property = await this.db.property.findUnique({ where: { id } });
    if (!property) throw new NotFoundException();
    const month = rawMonth || localDate(property.timezone).slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
      throw new ConflictException('Month must use YYYY-MM format.');
    const [year, monthNumber] = month.split('-').map(Number);
    const monthStart = new Date(Date.UTC(year, monthNumber - 1, 1));
    const monthEnd = new Date(Date.UTC(year, monthNumber, 1));
    const [claims, rates] = await Promise.all([
      this.db.inventoryClaim.findMany({
        where: {
          propertyId: id,
          active: true,
          checkIn: { lt: monthEnd },
          checkOut: { gt: monthStart },
        },
        include: {
          booking: {
            select: {
              contactName: true,
              guests: true,
              state: true,
              guest: { select: { name: true, profilePhotoUrl: true } },
            },
          },
        },
        orderBy: { checkIn: 'asc' },
      }),
      this.db.nightlyPrice.findMany({
        where: { propertyId: id, night: { gte: monthStart, lt: monthEnd } },
        orderBy: { night: 'asc' },
      }),
    ]);
    const rateByDate = new Map(
      rates.map((rate) => [rate.night.toISOString().slice(0, 10), rate.amount]),
    );
    const days = Array.from(
      { length: new Date(Date.UTC(year, monthNumber, 0)).getUTCDate() },
      (_, index) => {
        const date = new Date(Date.UTC(year, monthNumber - 1, index + 1));
        const dateKey = date.toISOString().slice(0, 10);
        const claim = claims.find((item) => item.checkIn <= date && item.checkOut > date);
        return {
          date: dateKey,
          status: !claim
            ? 'AVAILABLE'
            : claim.kind === 'BLOCK'
              ? 'BLOCKED'
              : claim.source === 'AIRBNB'
                ? 'BOOKED'
                : claim.kind === 'HOLD'
                  ? 'HELD'
                  : 'BOOKED',
          rate: rateByDate.get(dateKey) ?? property.nightlyPrice,
          claimKind: claim?.kind ?? null,
          claimReason: claim?.reason ?? null,
          claimSource: claim?.source ?? null,
          guestName: claim?.booking?.contactName ?? null,
          guests: claim?.booking?.guests ?? null,
          bookingState: claim?.booking?.state ?? null,
        };
      },
    );
    return {
      data: {
        property,
        month,
        days,
        claims,
        rates,
      },
    };
  }
  @Get('calendar') async calendarOverview(
    @Req() req: AuthRequest,
    @Query('month') rawMonth?: string,
  ) {
    requireRole(req, 'ADMIN');
    const month = rawMonth || new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
      throw new ConflictException('Month must use YYYY-MM format.');
    const [year, monthNumber] = month.split('-').map(Number);
    const monthStart = new Date(Date.UTC(year, monthNumber - 1, 1));
    const monthEnd = new Date(Date.UTC(year, monthNumber, 1));
    const properties = await this.db.property.findMany({
      where: { status: { not: 'DELETED' } },
      orderBy: { title: 'asc' },
      take: 100,
      select: {
        id: true,
        title: true,
        city: true,
        images: true,
        currency: true,
        nightlyPrice: true,
        timezone: true,
      },
    });
    const propertyIds = properties.map((property) => property.id);
    const [claims, rates] = propertyIds.length
      ? await Promise.all([
          this.db.inventoryClaim.findMany({
            where: {
              propertyId: { in: propertyIds },
              active: true,
              checkIn: { lt: monthEnd },
              checkOut: { gt: monthStart },
            },
            include: {
              booking: {
                select: {
                  contactName: true,
                  guests: true,
                  total: true,
                  currency: true,
                  state: true,
                  guest: { select: { id: true, name: true, profilePhotoUrl: true } },
                },
              },
            },
            orderBy: { checkIn: 'asc' },
          }),
          this.db.nightlyPrice.findMany({
            where: { propertyId: { in: propertyIds }, night: { gte: monthStart, lt: monthEnd } },
          }),
        ])
      : [[], []];
    const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    return {
      data: {
        month,
        listings: properties.map((property) => {
          const listingClaims = claims.filter((claim) => claim.propertyId === property.id);
          const rateByDate = new Map(
            rates
              .filter((rate) => rate.propertyId === property.id)
              .map((rate) => [rate.night.toISOString().slice(0, 10), rate.amount]),
          );
          const days = Array.from({ length: dayCount }, (_, index) => {
            const date = new Date(Date.UTC(year, monthNumber - 1, index + 1));
            const dateKey = date.toISOString().slice(0, 10);
            const claim = listingClaims.find(
              (item) => item.checkIn <= date && item.checkOut > date,
            );
            return {
              date: dateKey,
              status: !claim
                ? 'AVAILABLE'
                : claim.kind === 'BLOCK'
                  ? 'BLOCKED'
                  : claim.source === 'AIRBNB'
                    ? 'BOOKED'
                    : claim.kind === 'HOLD'
                      ? 'HELD'
                      : 'BOOKED',
              rate: rateByDate.get(dateKey) ?? property.nightlyPrice,
            };
          });
          return { property, days, claims: listingClaims };
        }),
      },
    };
  }
  @Post('properties/:id/blocks') async block(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId),
      v = parse(
        z
          .object({
            checkIn: z.iso.date(),
            checkOut: z.iso.date(),
            reason: z.string().trim().min(3).max(200),
          })
          .strict()
          .refine((x) => x.checkOut > x.checkIn, 'Check-out must follow check-in.'),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${id}::uuid FOR UPDATE`;
        if (!(await tx.property.findUnique({ where: { id } }))) throw new NotFoundException();
        const claim = await tx.inventoryClaim.create({
          data: {
            propertyId: id,
            checkIn: new Date(v.checkIn),
            checkOut: new Date(v.checkOut),
            kind: 'BLOCK',
            reason: v.reason,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'CALENDAR_BLOCKED',
            resourceId: claim.id,
            detail: { propertyId: id, ...v },
          },
        });
        return claim;
      }),
    };
  }
  @Delete('properties/:id/blocks/:blockId') async release(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Param('blockId') rawBlock: string,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId),
      blockId = parse(z.uuid(), rawBlock);
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${id}::uuid FOR UPDATE`;
        const b = await tx.inventoryClaim.findFirst({
          where: { id: blockId, propertyId: id, kind: 'BLOCK' },
        });
        if (!b) throw new NotFoundException();
        await tx.inventoryClaim.update({ where: { id: blockId }, data: { active: false } });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'CALENDAR_RELEASED',
            resourceId: blockId,
            detail: { propertyId: id },
          },
        });
        return { ok: true };
      }),
    };
  }
  @Put('properties/:id/nightly-prices') async rate(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId);
    const v = parse(
      z.union([
        z.object({ night: z.iso.date(), amount: z.number().int().min(100).max(10000000) }).strict(),
        z
          .object({
            startNight: z.iso.date(),
            lastNight: z.iso.date(),
            amount: z.number().int().min(100).max(10000000),
          })
          .strict()
          .refine(
            (range) => range.lastNight >= range.startNight,
            'Last night must be on or after the first night.',
          )
          .refine(
            (range) =>
              new Date(`${range.lastNight}T00:00:00Z`).getTime() -
                new Date(`${range.startNight}T00:00:00Z`).getTime() <=
              365 * 86_400_000,
            'A nightly rate range can cover up to 366 nights.',
          ),
      ]),
      body,
    );
    const nights: string[] = 'night' in v ? [v.night] : [];
    if ('startNight' in v) {
      const cursor = new Date(`${v.startNight}T00:00:00Z`);
      const last = new Date(`${v.lastNight}T00:00:00Z`);
      while (cursor <= last) {
        nights.push(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
    }
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${id}::uuid FOR UPDATE`;
        if (!(await tx.property.findUnique({ where: { id } }))) throw new NotFoundException();
        if (nights.length) {
          const sortedNights = nights.slice().sort();
          const startNight = new Date(`${sortedNights[0]}T00:00:00Z`);
          const lastNight = new Date(`${sortedNights.at(-1)}T00:00:00Z`);
          lastNight.setUTCDate(lastNight.getUTCDate() + 1);
          const confirmedBookings = await tx.booking.findMany({
            where: {
              propertyId: id,
              state: { in: ['CONFIRMED', 'COMPLETED'] },
              checkIn: { lt: lastNight },
              checkOut: { gt: startNight },
            },
            select: { checkIn: true, checkOut: true },
          });
          const lockedNight = nights.find((night) =>
            confirmedBookings.some((booking) => {
              const key = new Date(`${night}T00:00:00Z`);
              return booking.checkIn <= key && booking.checkOut > key;
            }),
          );
          if (lockedNight)
            throw new ConflictException(
              `The nightly rate for ${lockedNight} is locked because the stay is confirmed.`,
            );
          const externalClaim = await tx.inventoryClaim.findFirst({
            where: {
              propertyId: id,
              active: true,
              source: 'AIRBNB',
              checkIn: { lt: lastNight },
              checkOut: { gt: startNight },
            },
            select: { checkIn: true, checkOut: true },
          });
          const externalLockedNight =
            externalClaim &&
            nights.find((night) => {
              const key = new Date(`${night}T00:00:00Z`);
              return externalClaim.checkIn <= key && externalClaim.checkOut > key;
            });
          if (externalLockedNight)
            throw new ConflictException(
              `The nightly rate for ${externalLockedNight} is locked because Airbnb has reserved that date.`,
            );
        }
        const rates = [];
        for (const night of nights) {
          rates.push(
            await tx.nightlyPrice.upsert({
              where: {
                propertyId_night: { propertyId: id, night: new Date(`${night}T00:00:00Z`) },
              },
              create: { propertyId: id, night: new Date(`${night}T00:00:00Z`), amount: v.amount },
              update: { amount: v.amount },
            }),
          );
        }
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'NIGHTLY_RATE_UPDATED',
            resourceId: id,
            detail: { ...v, nightsUpdated: nights.length },
          },
        });
        return rates;
      }),
    };
  }
  @Delete('properties/:id/nightly-prices/:night') async deleteRate(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Param('night') rawNight: string,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId),
      night = parse(z.iso.date(), rawNight);
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${id}::uuid FOR UPDATE`;
      if (!(await tx.property.findUnique({ where: { id } }))) throw new NotFoundException();
      const nightDate = new Date(`${night}T00:00:00Z`);
      const confirmedBooking = await tx.booking.findFirst({
        where: {
          propertyId: id,
          state: { in: ['CONFIRMED', 'COMPLETED'] },
          checkIn: { lte: nightDate },
          checkOut: { gt: nightDate },
        },
        select: { id: true },
      });
      if (confirmedBooking)
        throw new ConflictException(
          `The nightly rate for ${night} is locked because the stay is confirmed.`,
        );
      const externalClaim = await tx.inventoryClaim.findFirst({
        where: {
          propertyId: id,
          active: true,
          source: 'AIRBNB',
          checkIn: { lte: nightDate },
          checkOut: { gt: nightDate },
        },
        select: { id: true },
      });
      if (externalClaim)
        throw new ConflictException(
          `The nightly rate for ${night} is locked because Airbnb has reserved that date.`,
        );
      await tx.nightlyPrice.deleteMany({ where: { propertyId: id, night: new Date(night) } });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'NIGHTLY_RATE_REMOVED',
          resourceId: id,
          detail: { night },
        },
      });
    });
    return { data: { ok: true } };
  }
  @Post('bookings/:id/complete') async complete(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId);
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${id}::uuid FOR UPDATE`;
        const b = await tx.booking.findUnique({
          where: { id },
          include: { property: true, payments: true },
        });
        if (!b) throw new NotFoundException();
        if (b.state === 'COMPLETED') return b;
        if (
          b.state !== 'CONFIRMED' ||
          b.checkOut.toISOString().slice(0, 10) >= localDate(b.property.timezone) ||
          !b.payments.some((p) => p.state === 'CAPTURED')
        )
          throw new ConflictException(
            'Only a paid confirmed stay after its checkout date can be completed.',
          );
        const result = await tx.booking.update({ where: { id }, data: { state: 'COMPLETED' } });
        await tx.auditLog.create({
          data: { actorId: req.user.id, action: 'STAY_COMPLETED', resourceId: id },
        });
        return result;
      }),
    };
  }
  @Post('bookings/:id/payout-hold') async payoutHold(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId),
      v = parse(
        z.object({ paused: z.boolean(), reason: z.string().trim().min(3).max(500) }).strict(),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${id}::uuid FOR UPDATE`;
        const b = await tx.booking.findUnique({ where: { id }, include: { payout: true } });
        if (!b) throw new NotFoundException();
        if (b.payout && ['PROCESSING', 'PAID'].includes(b.payout.state))
          throw new ConflictException('A transfer already in progress or paid cannot be held.');
        await tx.booking.update({
          where: { id },
          data: { payoutPaused: v.paused, payoutPauseReason: v.paused ? v.reason : null },
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: v.paused ? 'PAYOUT_HELD' : 'PAYOUT_RELEASED',
            resourceId: id,
            detail: { reason: v.reason },
          },
        });
        return { ok: true };
      }),
    };
  }
  @Post('jobs/:id/retry') async retry(@Req() req: AuthRequest, @Param('id') rawId: string) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId);
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Job" WHERE id=${id}::uuid FOR UPDATE`;
        const job = await tx.job.findUnique({ where: { id } });
        if (!job) throw new NotFoundException();
        if (job.state !== 'PENDING')
          throw new ConflictException('Only pending jobs can be retried.');
        await tx.job.update({ where: { id }, data: { nextRunAt: new Date(), error: null } });
        await tx.auditLog.create({
          data: { actorId: req.user.id, action: 'JOB_RETRY_REQUESTED', resourceId: id },
        });
        return { ok: true };
      }),
    };
  }
  @Post('payouts/:id/retry') async retryPayout(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId);
    await this.db.$transaction(async (tx) => {
      const initial = await tx.payout.findUnique({ where: { id } });
      if (!initial) throw new NotFoundException();
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${initial.bookingId}::uuid FOR UPDATE`;
      const p = await tx.payout.findUniqueOrThrow({ where: { id }, include: { booking: true } });
      if (!['HELD', 'PROCESSING'].includes(p.state) || p.booking.payoutPaused)
        throw new ConflictException(
          'Release the payout hold before requesting an eligible transfer retry.',
        );
      const key = `payout:${id}`;
      await tx.$queryRaw`SELECT id FROM "Job" WHERE key=${key} FOR UPDATE`;
      const job = await tx.job.findUnique({ where: { key } });
      if (job?.state === 'PROCESSING')
        throw new ConflictException('This payout job is already in progress.');
      await tx.job.upsert({
        where: { key: `payout:${id}` },
        create: { key: `payout:${id}`, type: 'PAYOUT', payload: { payoutId: id } },
        update: { state: 'PENDING', nextRunAt: new Date(), error: null },
      });
      await tx.auditLog.create({
        data: { actorId: req.user.id, action: 'PAYOUT_RETRY_REQUESTED', resourceId: id },
      });
    });
    return { data: { ok: true } };
  }
  @Post('payments/:id/reconcile') async reconcile(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId),
      p = await this.db.payment.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    const event = await this.db.providerEvent.findFirst({
      where: { payload: { path: ['data', 'object', 'id'], equals: p.providerIntentId } },
      orderBy: { createdAt: 'desc' },
    });
    if (!event)
      throw new ConflictException(
        'No verified event is stored. Check payment-provider webhook delivery first.',
      );
    await this.db.$transaction(async (tx) => {
      const key = `event:${event.id}`;
      await tx.$queryRaw`SELECT id FROM "Job" WHERE key=${key} FOR UPDATE`;
      const job = await tx.job.findUnique({ where: { key } });
      if (job?.state === 'PROCESSING')
        throw new ConflictException('This event is already processing.');
      await tx.providerEvent.update({ where: { id: event.id }, data: { processedAt: null } });
      await tx.job.upsert({
        where: { key: `event:${event.id}` },
        create: {
          key: `event:${event.id}`,
          type: 'PROVIDER_EVENT',
          payload: { eventId: event.id },
        },
        update: { state: 'PENDING', nextRunAt: new Date(), error: null },
      });
      await tx.auditLog.create({
        data: { actorId: req.user.id, action: 'PAYMENT_RECONCILE_REQUESTED', resourceId: id },
      });
    });
    return { data: { ok: true } };
  }
}
