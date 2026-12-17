import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Param,
  Query,
  Req,
  Res,
  Inject,
  UseGuards,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import type { Response } from 'express';
import { Prisma } from '@prisma/client';
import { Database } from '../../common/db';
import { AuthRequest, SessionGuard, requireRole, parse } from '../../common/http';
import { ADMIN_PERMISSIONS } from '../../common/admin-access';
import { localDate } from '../../common/domain';
import { filtersInput, contentInput } from './schemas';
export const configuration = z
  .object({
    brandName: z.string().trim().min(2).max(80),
    supportEmail: z.email(),
    countries: z.array(z.string().min(2).max(80)).min(1).max(100),
    currencies: z
      .array(z.string().regex(/^[A-Z]{3}$/))
      .min(1)
      .max(20),
    maintenanceMessage: z.string().max(500),
    mobileItineraries: z.boolean(),
    homepageBannerPhotos: z.array(z.string().trim().min(1).max(2048)).max(20).optional(),
    homepageBannerPhotosCustomized: z.boolean().optional(),
    homepageBannerStill: z.string().trim().max(2048).nullable().optional(),
    homepageHeroLayout: z.enum(['CAROUSEL_LEFT', 'CAROUSEL_RIGHT']).optional(),
    homepageCarouselWidth: z.enum(['60', '70']).optional(),
    homepageSearchCta: z.string().trim().min(2).max(40).optional(),
    homepageEditorialCta: z.string().trim().min(2).max(40).optional(),
    propertyPageSections: z.object({
      ratingBanner: z.boolean(),
      offers: z.boolean(),
      thingsToKnow: z.boolean(),
      location: z.boolean(),
      nearbyAmenities: z.boolean(),
      reviews: z.boolean(),
      host: z.boolean(),
    }).optional(),
    propertyPageOrder: z.array(z.enum(['offers', 'thingsToKnow', 'location', 'nearbyAmenities', 'reviews'])).max(5).optional(),
    propertyAvailabilityCta: z.string().trim().min(2).max(50).optional(),
    propertyReserveCta: z.string().trim().min(2).max(50).optional(),
  })
  .strict();
function bookingWhere(raw: unknown): Prisma.BookingWhereInput {
  const q = parse(filtersInput, raw);
  return {
    ...(q.from || q.to
      ? {
          createdAt: {
            ...(q.from ? { gte: new Date(q.from) } : {}),
            ...(q.to ? { lt: new Date(new Date(q.to).getTime() + 86400000) } : {}),
          },
        }
      : {}),
    ...(q.propertyId ? { propertyId: q.propertyId } : {}),
    ...(q.city || q.agentId
      ? {
          property: {
            ...(q.city ? { city: q.city } : {}),
            ...(q.agentId ? { agencyAccess: { some: { agencyId: q.agentId } } } : {}),
          },
        }
      : {}),
  };
}
@Controller('admin')
@UseGuards(SessionGuard)
export class ControlController {
  constructor(@Inject(Database) private db: Database) {}
  @Get('access') async access(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    const role = req.user.adminRoleId
      ? await this.db.adminRole.findUnique({ where: { id: req.user.adminRoleId } })
      : null;
    return {
      data: {
        superAdmin: !req.user.adminRoleId,
        roleName: role?.name || 'Super Admin',
        permissions: role?.permissions || ADMIN_PERMISSIONS,
      },
    };
  }
  @Get('roles') async roles(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: {
        permissions: ADMIN_PERMISSIONS,
        roles: await this.db.adminRole.findMany({
          include: { users: { select: { id: true, name: true, email: true } } },
          orderBy: { name: 'asc' },
        }),
      },
    };
  }
  @Post('roles') async createRole(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const v = parse(
      z
        .object({
          name: z.string().trim().min(3).max(80),
          permissions: z.array(z.enum(ADMIN_PERMISSIONS as [string, ...string[]])).max(40),
        })
        .strict(),
      body,
    );
    return {
      data: await this.db.$transaction(async (tx) => {
        const role = await tx.adminRole.create({
          data: {
            ...v,
            permissions: [
              ...new Set(
                v.permissions.filter(
                  (p) => !p.startsWith('access:') && !p.startsWith('integrations:'),
                ),
              ),
            ],
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'ADMIN_ROLE_CREATED',
            resourceId: role.id,
            detail: { permissions: role.permissions },
          },
        });
        return role;
      }),
    };
  }
  @Put('roles/:id/permissions') async permissions(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      v = parse(
        z
          .object({
            version: z.number().int().positive(),
            permissions: z.array(z.enum(ADMIN_PERMISSIONS as [string, ...string[]])).max(40),
          })
          .strict(),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        const result = await tx.adminRole.updateMany({
          where: { id, version: v.version },
          data: {
            permissions: [
              ...new Set(
                v.permissions.filter(
                  (p) => !p.startsWith('access:') && !p.startsWith('integrations:'),
                ),
              ),
            ],
            version: { increment: 1 },
          },
        });
        if (!result.count) throw new ConflictException('Role changed. Reload before saving.');
        await tx.session.deleteMany({ where: { user: { adminRoleId: id } } });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'ADMIN_PERMISSIONS_UPDATED',
            resourceId: id,
            detail: { permissions: v.permissions },
          },
        });
        return tx.adminRole.findUnique({ where: { id } });
      }),
    };
  }
  @Post('access/assign') async assign(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const v = parse(z.object({ userId: z.uuid(), roleId: z.uuid().nullable() }).strict(), body);
    if (v.userId === req.user.id)
      throw new ConflictException('You cannot change your own access profile.');
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE role='ADMIN' ORDER BY id FOR UPDATE`;
        const u = await tx.user.findUnique({ where: { id: v.userId } });
        if (!u || u.role !== 'ADMIN')
          throw new ConflictException('Choose an administrator account.');
        if (v.roleId && !(await tx.adminRole.findUnique({ where: { id: v.roleId } })))
          throw new NotFoundException('Role not found.');
        if (
          !u.adminRoleId &&
          v.roleId &&
          (await tx.user.count({ where: { role: 'ADMIN', active: true, adminRoleId: null } })) <= 1
        )
          throw new ConflictException('Keep at least one active Super Admin.');
        await tx.user.update({ where: { id: u.id }, data: { adminRoleId: v.roleId } });
        await tx.session.deleteMany({ where: { userId: u.id } });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'ADMIN_ROLE_ASSIGNED',
            resourceId: u.id,
            detail: { roleId: v.roleId },
          },
        });
        return { ok: true };
      }),
    };
  }
  @Get('dashboard/options') async options(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    const [properties, agencies] = await Promise.all([
      this.db.property.findMany({
        select: { id: true, title: true, city: true },
        take: 1000,
        orderBy: { title: 'asc' },
      }),
      this.db.agency.findMany({
        select: { id: true, name: true },
        take: 500,
        orderBy: { name: 'asc' },
      }),
    ]);
    return { data: { properties, agencies } };
  }
  @Get('reports/options') async reportOptions(@Req() req: AuthRequest) {
    return this.options(req);
  }
  @Get('dashboard') async dashboard(@Req() req: AuthRequest, @Query() query: unknown) {
    requireRole(req, 'ADMIN');
    const where = bookingWhere(query);
    const dashboardFilters = parse(filtersInput, query);
    const from = dashboardFilters.from ? new Date(`${dashboardFilters.from}T00:00:00.000Z`) : undefined;
    const to = dashboardFilters.to ? new Date(`${dashboardFilters.to}T00:00:00.000Z`) : undefined;
    if (to) to.setUTCDate(to.getUTCDate() + 1);
    const [
      bookings,
      externalClaims,
      properties,
      accounts,
      agencies,
      documents,
      expired,
      events,
      jobs,
      integrations,
      recentActivities,
    ] = await Promise.all([
      this.db.booking.findMany({
        where,
        include: {
          quote: true,
          property: { select: { id: true, title: true, nightlyPrice: true, timezone: true } },
          payments: { include: { refunds: true } },
          payout: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.db.inventoryClaim.findMany({
        where: {
          source: 'AIRBNB', kind: 'EXTERNAL_BOOKING', active: true,
          ...(dashboardFilters.propertyId ? { propertyId: dashboardFilters.propertyId } : {}),
          ...(dashboardFilters.city || dashboardFilters.agentId ? { property: {
            ...(dashboardFilters.city ? { city: dashboardFilters.city } : {}),
            ...(dashboardFilters.agentId ? { agencyAccess: { some: { agencyId: dashboardFilters.agentId } } } : {}),
          } } : {}),
          ...(from || to ? { AND: [
            ...(from ? [{ checkOut: { gte: from } }] : []),
            ...(to ? [{ checkIn: { lt: to } }] : []),
          ] } : {}),
        },
        select: { propertyId: true, checkIn: true, checkOut: true, property: { select: { timezone: true } } },
      }),
      this.db.property.groupBy({
        by: ['status'],
        where:
          where.propertyId || where.property
            ? {
                ...(where.propertyId ? { id: where.propertyId as string } : {}),
                ...((where.property as Prisma.PropertyWhereInput) || {}),
              }
            : {},
        _count: true,
      }),
      this.db.user.groupBy({ by: ['role', 'active'], _count: true }),
      this.db.agency.count({ where: { status: 'APPROVED' } }),
      this.db.verificationDocument.count({ where: { status: 'PENDING' } }),
      this.db.verificationDocument.count({
        where: { expiryDate: { lte: new Date() }, status: 'APPROVED' },
      }),
      this.db.providerEvent.count({ where: { error: { not: null } } }),
      this.db.job.count({ where: { state: 'PENDING', error: { not: null } } }),
      this.db.integrationInstance.findMany({
        select: { name: true, health: true, lastError: true },
      }),
      this.db.auditLog.findMany({
        take: 8,
        orderBy: { createdAt: 'desc' },
        select: { id: true, actorId: true, action: true, resourceId: true, createdAt: true },
      }),
    ]);
    const actors = await this.db.user.findMany({
      where: { id: { in: recentActivities.map((activity) => activity.actorId) } },
      select: { id: true, name: true },
    });
    const actorNames = new Map(actors.map((actor) => [actor.id, actor.name]));
    const financial = new Map<
        string,
        {
          currency: string;
          grossBookingValue: number;
          captured: number;
          platformFees: number;
          payoutsDue: number;
          refundsPending: number;
        }
      >(),
      trends = new Map<string, number>(),
      monthlyBookings = new Map<string, number>(),
      roomBookings = new Map<string, { propertyId: string; title: string; count: number }>(),
      monthlyRevenue = new Map<string, Map<string, number>>(),
      monthlyPrice = new Map<
        string,
        Map<string, { booked: number; listed: number; nights: number; bookings: number }>
      >(),
      states: Record<string, number> = {};
    const validStays = bookings.filter((b) => ['CONFIRMED', 'COMPLETED'].includes(b.state));
    for (const b of bookings) {
      states[b.state] = (states[b.state] || 0) + 1;
      const day = b.createdAt.toISOString().slice(0, 10);
      trends.set(day, (trends.get(day) || 0) + 1);
      if (['CONFIRMED', 'COMPLETED'].includes(b.state)) {
        const stayMonth = b.checkIn.toISOString().slice(0, 7);
        monthlyBookings.set(stayMonth, (monthlyBookings.get(stayMonth) || 0) + 1);
        const room = roomBookings.get(b.propertyId) || {
          propertyId: b.property.id,
          title: b.property.title,
          count: 0,
        };
        room.count += 1;
        roomBookings.set(b.propertyId, room);
        const difference = monthlyPrice.get(stayMonth) || new Map();
        const price = difference.get(b.currency) || {
          booked: 0,
          listed: 0,
          nights: 0,
          bookings: 0,
        };
        price.booked += b.quote.subtotal;
        price.listed += b.property.nightlyPrice * b.nights;
        price.nights += b.nights;
        price.bookings += 1;
        difference.set(b.currency, price);
        monthlyPrice.set(stayMonth, difference);
      }
      const f = financial.get(b.currency) || {
        currency: b.currency,
        grossBookingValue: 0,
        captured: 0,
        platformFees: 0,
        payoutsDue: 0,
        refundsPending: 0,
      };
      if (['CONFIRMED', 'COMPLETED'].includes(b.state)) f.grossBookingValue += b.total;
      const captured = b.payments.filter((p) => p.state === 'CAPTURED');
      f.captured += captured.reduce((s, p) => s + p.amount, 0);
      for (const payment of captured) {
        const month = payment.updatedAt.toISOString().slice(0, 7);
        const byCurrency = monthlyRevenue.get(month) || new Map<string, number>();
        byCurrency.set(payment.currency, (byCurrency.get(payment.currency) || 0) + payment.amount);
        monthlyRevenue.set(month, byCurrency);
      }
      if (captured.length && ['CONFIRMED', 'COMPLETED'].includes(b.state))
        f.platformFees +=
          b.quote.serviceFee +
          Math.round(((b.quote.subtotal + b.quote.cleaningFee) * b.quote.commissionBps) / 10000);
      if (b.state === 'COMPLETED' && captured.length && (!b.payout || b.payout.state === 'HELD'))
        f.payoutsDue += b.hostNet;
      f.refundsPending += b.payments
        .flatMap((p) => p.refunds)
        .filter((r) => r.state === 'REQUESTED')
        .reduce((s, r) => s + r.amount, 0);
      financial.set(b.currency, f);
    }
    const isLocalStayDate = (booking: (typeof bookings)[number], date: Date, edge: 'checkIn' | 'checkOut') =>
      booking[edge].toISOString().slice(0, 10) === localDate(booking.property.timezone, date);
    const externalArrivals = externalClaims.filter((claim) => claim.checkIn.toISOString().slice(0, 10) === localDate(claim.property.timezone)).length;
    const externalDepartures = externalClaims.filter((claim) => claim.checkOut.toISOString().slice(0, 10) === localDate(claim.property.timezone)).length;
    const externalOccupied = externalClaims.filter((claim) => {
      const day = localDate(claim.property.timezone);
      return claim.checkIn.toISOString().slice(0, 10) <= day && claim.checkOut.toISOString().slice(0, 10) > day;
    });
    const occupiedPropertyIds = new Set(
      bookings.filter((booking) => {
        const day = localDate(booking.property.timezone);
        return ['CONFIRMED', 'COMPLETED'].includes(booking.state)
          && booking.checkIn.toISOString().slice(0, 10) <= day
          && booking.checkOut.toISOString().slice(0, 10) > day;
      }).map((booking) => booking.propertyId),
    );
    const unavailablePropertyIds = new Set([
      ...occupiedPropertyIds,
      ...externalOccupied.map((claim) => claim.propertyId),
    ]);
    const publishedPropertyCount = properties.find((property) => property.status === 'PUBLISHED')?._count ?? 0;
    const financeAllowed =
      !req.user.adminRoleId ||
      (
        await this.db.adminRole.findUnique({ where: { id: req.user.adminRoleId } })
      )?.permissions.includes('finance:read');
    return {
      data: {
        financial: financeAllowed ? [...financial.values()] : [],
        upcomingBookings: bookings.filter(
          (b) =>
            ['CONFIRMED', 'COMPLETED'].includes(b.state) &&
            b.checkIn.toISOString().slice(0, 10) > localDate(b.property.timezone),
        ).length,
        checkouts: validStays.filter((b) => isLocalStayDate(b, new Date(), 'checkOut')).length,
        activeAirbnbReservations: externalClaims.length,
        airbnbCheckInsToday: externalArrivals,
        airbnbCheckOutsToday: externalDepartures,
        airbnbUnavailableListingsToday: externalOccupied.length,
        occupiedRoomsToday: occupiedPropertyIds.size,
        availableRoomsToday: Math.max(0, publishedPropertyCount - unavailablePropertyIds.size),
        mostBookedRooms: [...roomBookings.values()].sort((a, b) => b.count - a.count).slice(0, 6),
        monthlyBookings: [...monthlyBookings]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([month, count]) => ({ month, count })),
        monthlyRevenue: financeAllowed
          ? [...monthlyRevenue]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([month, totals]) => ({
                month,
                totals: [...totals].map(([currency, amount]) => ({ currency, amount })),
              }))
          : [],
        priceDifference: financeAllowed
          ? [...monthlyPrice]
              .sort(([a], [b]) => a.localeCompare(b))
              .flatMap(([month, byCurrency]) =>
                [...byCurrency].map(([currency, value]) => ({
                  month,
                  currency,
                  bookedAverageNightly: value.nights ? Math.round(value.booked / value.nights) : 0,
                  listedAverageNightly: value.nights ? Math.round(value.listed / value.nights) : 0,
                  difference: value.nights
                    ? Math.round((value.booked - value.listed) / value.nights)
                    : 0,
                  bookings: value.bookings,
                })),
              )
          : [],
        states,
        trends: [...trends]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([day, count]) => ({ day, count })),
        checkIns: bookings.filter(
          (b) =>
            ['CONFIRMED', 'COMPLETED'].includes(b.state) &&
            isLocalStayDate(b, new Date(), 'checkIn'),
        ).length,
        checkOuts: bookings.filter(
          (b) =>
            ['CONFIRMED', 'COMPLETED'].includes(b.state) &&
            isLocalStayDate(b, new Date(), 'checkOut'),
        ).length,
        properties,
        accounts,
        agencies,
        documents,
        expired,
        events,
        jobs,
        integrations,
        recentActivities: recentActivities.map((activity) => ({
          id: activity.id,
          actor: actorNames.get(activity.actorId) || 'Administrator',
          action: activity.action,
          target: activity.resourceId,
          createdAt: activity.createdAt,
        })),
        definitions: {
          financial:
            'Bookings created in the selected period; GBV includes confirmed/completed reservations. Captured is gross captured provider payments. Platform fees are snapshotted host commission plus guest service fee, before refunds. Payouts due are completed captured stays without a transfer or with a held transfer. Refunds pending are requested refunds.',
          agent:
            'Agency filter uses currently assigned property inventory, not booking attribution.',
          global:
            'Account, agency, compliance and system totals are current platform-wide values. Check-ins/outs use each property time zone. Upcoming bookings include confirmed, awaiting approval, and payment-pending stays with a future check-in. Airbnb iCal contributes date blocks only; it does not include guest identity or payment state.',
        },
      },
    };
  }
  @Get('reports/bookings') async report(
    @Req() req: AuthRequest,
    @Query() query: unknown,
    @Res() res: Response,
  ) {
    requireRole(req, 'ADMIN');
    const rows = await this.db.booking.findMany({
      where: bookingWhere(query),
      include: { property: { select: { title: true, city: true } } },
      orderBy: { createdAt: 'desc' },
      take: 10000,
    });
    const cell = (v: unknown) =>
      '"' +
      String(v ?? '')
        .replace(/^(?:\s*[=+@-]|[\t\r])/, "'" + '$&')
        .replaceAll('"', '""') +
      '"';
    const csv = [
      [
        'booking_id',
        'property',
        'city',
        'created_at',
        'check_in',
        'check_out',
        'state',
        'currency',
        'total_minor',
        'host_net_minor',
      ],
      ...rows.map((b) => [
        b.id,
        b.property.title,
        b.property.city,
        b.createdAt.toISOString(),
        b.checkIn.toISOString().slice(0, 10),
        b.checkOut.toISOString().slice(0, 10),
        b.state,
        b.currency,
        b.total,
        b.hostNet,
      ]),
    ]
      .map((r) => r.map(cell).join(','))
      .join('\r\n');
    await this.db.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'BOOKING_REPORT_EXPORTED',
        resourceId: 'bookings',
        detail: { rows: rows.length, filters: parse(filtersInput, query) },
      },
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'attachment; filename="bookings.csv"');
    res.type('text/csv').send(csv);
  }
  @Get('content') async content(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: await this.db.contentEntry.findMany({ orderBy: { updatedAt: 'desc' }, take: 500 }),
    };
  }
  @Post('content') async createContent(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const v = parse(contentInput, body);
    return {
      data: await this.db.$transaction(async (tx) => {
        const c = await tx.contentEntry.create({ data: { ...v, createdBy: req.user.id } });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'CONTENT_CREATED',
            resourceId: c.id,
            detail: { slug: c.slug, status: c.status },
          },
        });
        return c;
      }),
    };
  }
  @Patch('content/:id') async editContent(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      { version, ...v } = parse(
        contentInput.extend({ version: z.number().int().positive() }),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        const c = await tx.contentEntry.updateMany({
          where: { id, version },
          data: { ...v, version: { increment: 1 } },
        });
        if (!c.count) throw new ConflictException('Content changed. Reload before saving.');
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'CONTENT_UPDATED',
            resourceId: id,
            detail: { slug: v.slug, status: v.status },
          },
        });
        return tx.contentEntry.findUnique({ where: { id } });
      }),
    };
  }
  @Get('settings/general') async settings(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return { data: await this.db.platformSetting.findUnique({ where: { key: 'general' } }) };
  }
  @Patch('settings/general') async saveSettings(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const { expectedUpdatedAt, ...v } = parse(
      configuration.extend({ expectedUpdatedAt: z.iso.datetime().nullable() }),
      body,
    );
    return {
      data: await this.db.$transaction(async (tx) => {
        // Advisory lock returns PostgreSQL `void`; executeRaw avoids asking Prisma to deserialize it.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(700022)`;
        const old = await tx.platformSetting.findUnique({ where: { key: 'general' } });
        if ((old?.updatedAt.toISOString() || null) !== expectedUpdatedAt)
          throw new ConflictException('Settings changed. Reload before saving.');
        const s = await tx.platformSetting.upsert({
          where: { key: 'general' },
          create: { key: 'general', value: v },
          update: { value: v },
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'GENERAL_SETTINGS_UPDATED',
            resourceId: 'general',
            detail: v,
          },
        });
        return s;
      }),
    };
  }
}
@Controller('content')
export class PublicContentController {
  constructor(@Inject(Database) private db: Database) {}
  @Get('configuration') async configuration() {
    const s = await this.db.platformSetting.findUnique({ where: { key: 'general' } });
    return { data: s?.value || { brandName: 'Roam', mobileItineraries: true } };
  }
  @Get() async list() {
    return {
      data: await this.db.contentEntry.findMany({
        where: { status: 'PUBLISHED', kind: { in: ['PAGE', 'BANNER'] } },
        select: { slug: true, kind: true, title: true, body: true, seoDescription: true },
        orderBy: { updatedAt: 'desc' },
        take: 100,
      }),
    };
  }
  @Get(':slug') async detail(@Param('slug') slug: string) {
    const c = await this.db.contentEntry.findFirst({
      where: { slug, status: 'PUBLISHED', kind: 'PAGE' },
      select: { title: true, body: true, seoDescription: true, slug: true },
    });
    if (!c) throw new NotFoundException();
    return { data: c };
  }
}
