import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Query,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { updateAdminUser } from '../../common/admin-users';
import { listingSchema } from '@rental/validation';
import { z } from 'zod';
import { financeSettings, assertCurrencyChangeSafe } from '../../common/finance';
import { BookingsService } from '../bookings/bookings.service';
import { Database } from '../../common/db';
import { AuthRequest, parse, SessionGuard, requireRole } from '../../common/http';
@Controller('admin')
@UseGuards(SessionGuard)
export class AdminController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(BookingsService) private bookingsService: BookingsService,
  ) {}
  @Get('settings') async settings(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return { data: await financeSettings(this.db) };
  }
  @Put('settings') async updateSettings(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const v = parse(
      z
        .object({
          commissionBps: z.number().int().min(0).max(5000),
          cancellationHours: z.number().int().min(0).max(720),
        })
        .strict(),
      body,
    );
    await this.db.$transaction(async (tx) => {
      await tx.platformSetting.upsert({
        where: { key: 'finance' },
        create: { key: 'finance', value: v },
        update: { value: v },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'FINANCE_SETTINGS_UPDATED',
          resourceId: 'finance',
          detail: v,
        },
      });
    });
    return { data: v };
  }
  @Post('bookings/:id/refund') async refund(@Req() req: AuthRequest, @Param('id') rawId: string) {
    requireRole(req, 'ADMIN');
    return { data: await this.bookingsService.cancel(req.user, parse(z.uuid(), rawId)) };
  }
  @Get('metrics') async metrics(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    const [users, properties, bookings, pending, revenue, volumes] = await Promise.all([
      this.db.user.count(),
      this.db.property.count(),
      this.db.booking.count({ where: { state: 'CONFIRMED' } }),
      this.db.property.count({ where: { status: 'SUBMITTED' } }),
      this.db.payment.aggregate({
        where: { state: 'CAPTURED', currency: 'USD' },
        _sum: { amount: true },
      }),
      this.db.payment.groupBy({
        by: ['currency'],
        where: { state: 'CAPTURED' },
        _sum: { amount: true },
      }),
    ]);
    return {
      data: {
        users,
        properties,
        bookings,
        pending,
        grossVolume: revenue._sum.amount || 0,
        grossVolumes: volumes.map((v) => ({ currency: v.currency, amount: v._sum.amount || 0 })),
      },
    };
  }
  @Get('hosts') async hosts(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: await this.db.user.findMany({
        where: { role: 'HOST', active: true },
        select: { id: true, name: true, email: true },
        orderBy: { name: 'asc' },
        take: 500,
      }),
    };
  }
  @Post('properties') async createProperty(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const { hostId, ...fields } = parse(z.object({ hostId: z.uuid() }).passthrough(), body);
    const input = parse(listingSchema, fields);
    const property = await this.db.$transaction(async (tx) => {
      const host = await tx.user.findFirst({ where: { id: hostId, role: 'HOST', active: true } });
      if (!host) throw new ConflictException('Select an active host account to own this listing.');
      const property = await tx.property.create({
        data: { ...input, hostId, status: 'SUBMITTED', lockboxCode: String(randomInt(1000, 10000)) },
        include: { host: { select: { id: true, name: true } } },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'LISTING_CREATED',
          resourceId: property.id,
          detail: { hostId },
        },
      });
      return property;
    });
    return { data: property };
  }
  @Patch('properties/:id') async updateProperty(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId);
    const { hostId, ...fields } = parse(z.object({ hostId: z.uuid() }).passthrough(), body);
    const input = parse(listingSchema, fields);
    const property = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${id}::uuid FOR UPDATE`;
      const existing = await tx.property.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Listing not found.');
      await assertCurrencyChangeSafe(tx, existing, input.currency);
      if (hostId !== existing.hostId)
        throw new ConflictException('The host cannot be changed when editing an existing listing.');
      const reservation = await tx.booking.findFirst({
        where: {
          propertyId: id,
          state: { in: ['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED'] },
          checkOut: { gt: new Date() },
          guests: { gt: input.guests },
        },
      });
      if (reservation)
        throw new ConflictException(
          'Guest capacity cannot be lower than an active reservation’s guest count.',
        );
      const updated = await tx.property.update({
        where: { id },
        data: input,
        include: { host: { select: { id: true, name: true } } },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'LISTING_UPDATED',
          resourceId: id,
          detail: { before: JSON.parse(JSON.stringify(existing)), after: input },
        },
      });
      return updated;
    });
    return { data: property };
  }
  @Get('properties') async properties(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: await this.db.property.findMany({
        where: { status: { not: 'DELETED' } },
        include: { host: { select: { name: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    };
  }
  @Delete('properties/:id') async deleteProperty(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId);
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${id}::uuid FOR UPDATE`;
      const property = await tx.property.findUnique({ where: { id } });
      if (!property) throw new NotFoundException('Listing not found.');
      const bookingCount = await tx.booking.count({ where: { propertyId: id } });
      if (bookingCount) {
        await tx.property.update({ where: { id }, data: { status: 'DELETED' } });
        await tx.savedProperty.deleteMany({ where: { propertyId: id } });
        await tx.agencyProperty.deleteMany({ where: { propertyId: id } });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'LISTING_DELETED',
            resourceId: id,
            detail: { title: property.title, hostId: property.hostId, bookingHistoryRetained: true },
          },
        });
        return;
      }

      await tx.inventoryClaim.deleteMany({ where: { propertyId: id } });
      await tx.nightlyPrice.deleteMany({ where: { propertyId: id } });
      await tx.quote.deleteMany({ where: { propertyId: id } });
      await tx.savedProperty.deleteMany({ where: { propertyId: id } });
      await tx.agencyProperty.deleteMany({ where: { propertyId: id } });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'LISTING_DELETED',
          resourceId: id,
          detail: { title: property.title, hostId: property.hostId },
        },
      });
      await tx.property.delete({ where: { id } });
    });
    return { data: { ok: true } };
  }
  @Post('properties/:id/review') async review(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId),
      input = parse(
        z.object({
          decision: z.enum([
            'PUBLISHED',
            'REVISION_REQUESTED',
            'SUSPENDED',
            'ARCHIVED',
            'SUBMITTED',
          ]),
          note: z.string().max(1000).default(''),
        }),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        const p = await tx.property.findUnique({ where: { id } });
        if (!p) throw new NotFoundException();
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: `LISTING_${input.decision}`,
            resourceId: id,
            detail: { note: input.note },
          },
        });
        return tx.property.update({
          where: { id },
          data: { status: input.decision, moderationNote: input.note },
        });
      }),
    };
  }
  @Get('users') async users(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    const users = await this.db.user.findMany({
      select: { id: true, name: true, email: true, role: true, active: true, createdAt: true, profilePhotoUrl: true },
      take: 100,
      orderBy: { createdAt: 'desc' },
    });
    const documents = users.length ? await this.db.verificationDocument.findMany({
      where: { ownerType: 'GUEST', ownerId: { in: users.map((user) => user.id) } },
      select: { id: true, ownerId: true, originalName: true, status: true, scanStatus: true, createdAt: true, type: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    }) : [];
    return { data: users.map((user) => ({ ...user, kycDocuments: documents.filter((document) => document.ownerId === user.id) })) };
  }
  @Post('users/:id/status') async status(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId),
      input = parse(z.object({ active: z.boolean() }), body);
    await updateAdminUser(this.db, req.user, id, input);
    return { data: { ok: true } };
  }
  @Get('bookings') async bookings(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: await this.db.booking.findMany({
        include: {
          property: true,
          guest: { select: { id: true, name: true, email: true, profilePhotoUrl: true } },
          conversation: { select: { id: true } },
          reviews: { select: { id: true, rating: true, body: true, source: true, authorName: true, createdAt: true } },
          guestReview: { select: { id: true, rating: true, body: true, createdAt: true } },
          payments: { select: { state: true, id: true } },
          payout: { select: { state: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    };
  }
  @Get('external-calendar-activity') async externalCalendarActivity(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    const [claims, emailImports] = await Promise.all([
      this.db.inventoryClaim.findMany({
        where: {
          source: 'AIRBNB',
          kind: 'EXTERNAL_BOOKING',
          active: true,
          NOT: { externalEventUid: { contains: ':airbnb-email:' } },
        },
        select: { id: true, checkIn: true, checkOut: true, property: { select: { id: true, title: true, timezone: true, images: true } } },
        orderBy: { checkIn: 'asc' },
        take: 1000,
      }),
      this.db.reservationEmailImport.findMany({
        where: { status: 'IMPORTED', originVerified: true, propertyId: { not: null }, reservationReference: { not: null }, OR: [{ eventType: 'CANCELLATION' }, { checkIn: { not: null }, checkOut: { not: null } }] },
        select: { id: true, propertyId: true, reservationReference: true, guestName: true, checkIn: true, checkOut: true, receivedAt: true, eventType: true, property: { select: { id: true, title: true, timezone: true, images: true } } },
        orderBy: { receivedAt: 'desc' },
        take: 2000,
      }),
    ]);
    // Keep the latest authenticated email event for a reservation reference.
    const latestEmailByReservation = new Map<string, (typeof emailImports)[number]>();
    for (const item of emailImports) {
      const key = `${item.propertyId}:${item.reservationReference}`;
      if (!latestEmailByReservation.has(key)) latestEmailByReservation.set(key, item);
    }
    const importedEmailReservations = [...latestEmailByReservation.values()]
      .filter((item) => item.eventType !== 'CANCELLATION' && item.property && item.checkIn && item.checkOut)
      .map((item) => ({ id: item.id, source: 'EMAIL' as const, guestName: item.guestName, checkIn: item.checkIn!, checkOut: item.checkOut!, property: item.property! }));
    const calendarBlocks = claims
      .filter((claim) => !importedEmailReservations.some((email) => email.property.id === claim.property.id && email.checkIn < claim.checkOut && email.checkOut > claim.checkIn))
      .map((claim) => ({ id: claim.id, source: 'ICAL' as const, guestName: null, checkIn: claim.checkIn, checkOut: claim.checkOut, property: claim.property }));
    // iCal never includes guest identity or reservation status; keep those
    // date-only blocks visibly separate from authenticated email imports.
    return { data: [...importedEmailReservations, ...calendarBlocks].sort((a, b) => a.checkIn.getTime() - b.checkIn.getTime()) };
  }
  @Get('payments') async payments(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: await this.db.payment.findMany({
        include: { refunds: true },
        take: 100,
        orderBy: { createdAt: 'desc' },
      }),
    };
  }
  @Post('bookings/:id/guest-review') async guestReview(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId);
    const input = parse(z.object({ rating: z.number().int().min(1).max(5), body: z.string().trim().min(10).max(2000) }).strict(), body);
    const booking = await this.db.booking.findUnique({ where: { id }, select: { id: true, guestId: true, state: true } });
    if (!booking) throw new NotFoundException('Reservation not found.');
    if (booking.state !== 'COMPLETED') throw new ConflictException('Only a completed stay can be reviewed.');
    const existing = await this.db.guestReview.findUnique({ where: { bookingId: id }, select: { id: true } });
    if (existing) throw new ConflictException('A guest review has already been submitted for this stay.');
    return { data: await this.db.guestReview.create({ data: { bookingId: id, reviewerId: req.user.id, guestId: booking.guestId, ...input } }) };
  }
  @Get('audit-logs') async audit(@Req() req: AuthRequest, @Query() query: unknown) {
    requireRole(req, 'ADMIN');
    const q = parse(
      z
        .object({
          search: z.string().max(100).optional(),
          from: z.iso.date().optional(),
          to: z.iso.date().optional(),
          cursor: z.uuid().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50),
        })
        .refine((v) => !v.from || !v.to || v.to >= v.from, 'End date must follow start date.'),
      query,
    );
    const role = req.user.adminRoleId
      ? await this.db.adminRole.findUnique({ where: { id: req.user.adminRoleId } })
      : null;
    const actionPrefixes: Record<string, string[]> = {
      users: ['USER_', 'SESSIONS_'],
      properties: ['PROPERTY_', 'CALENDAR_', 'NIGHTLY_'],
      bookings: ['BOOKING_', 'RESERVATION_', 'STAY_', 'ITINERARY_', 'SUPPORT_', 'JOB_'],
      finance: ['PAYMENT_', 'PAYOUT_', 'REFUND_', 'FINANCE_'],
      agents: ['AGENCY_'],
      documents: ['DOCUMENT_'],
      cms: ['CONTENT_'],
      settings: ['GENERAL_'],
    };
    const prefixes = Object.entries(actionPrefixes)
      .filter(([domain]) => role?.permissions.includes(domain + ':read'))
      .flatMap(([, values]) => values);
    const items = await this.db.auditLog.findMany({
      where: {
        ...(req.user.adminRoleId
          ? { AND: [{ OR: prefixes.map((prefix) => ({ action: { startsWith: prefix } })) }] }
          : {}),
        ...(q.search
          ? {
              OR: [
                { action: { contains: q.search, mode: 'insensitive' } },
                { resourceId: { contains: q.search, mode: 'insensitive' } },
              ],
            }
          : {}),
        ...(q.from || q.to
          ? {
              createdAt: {
                ...(q.from ? { gte: new Date(q.from) } : {}),
                ...(q.to ? { lt: new Date(new Date(q.to).getTime() + 86400000) } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const hasMore = items.length > q.limit,
      data = items.slice(0, q.limit);
    return { data, page: { hasMore, nextCursor: hasMore ? data[data.length - 1].id : null } };
  }
  @Get('jobs') async jobs(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: await this.db.job.findMany({
        select: { id: true, type: true, state: true, attempts: true, error: true, nextRunAt: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    };
  }
}
