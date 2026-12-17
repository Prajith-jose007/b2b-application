import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  ConflictException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { itinerarySchema } from '@rental/validation';
import { Database } from '../../common/db';
import { AuthRequest, SessionGuard, parse, requireRole } from '../../common/http';
const details = {
  days: {
    orderBy: { dayNumber: 'asc' as const },
    include: { activities: { orderBy: { position: 'asc' as const } } },
  },
} satisfies Prisma.ItineraryInclude;
const adminInfo = {
  booking: {
    select: {
      id: true,
      checkIn: true,
      checkOut: true,
      property: { select: { title: true } },
      guest: { select: { name: true, email: true } },
    },
  },
};
function nestedDays(days: z.infer<typeof itinerarySchema>['days']) {
  return days.map((day, index) => ({
    ...day,
    dayNumber: index + 1,
    activities: { create: day.activities.map((activity, position) => ({ ...activity, position })) },
  }));
}
@Controller()
export class ItinerariesController {
  constructor(@Inject(Database) private db: Database) {}
  @Get('itineraries') async publicList(@Query() query: unknown) {
    const q = parse(
      z.object({
        search: z.string().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(24),
      }),
      query,
    );
    const items = await this.db.itinerary.findMany({
      where: {
        visibility: 'PUBLIC',
        bookingId: null,
        status: 'PUBLISHED',
        ...(q.search
          ? {
              OR: [
                { title: { contains: q.search, mode: 'insensitive' as const } },
                { destination: { contains: q.search, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      include: { _count: { select: { days: true } } },
      orderBy: { updatedAt: 'desc' },
      take: q.limit,
    });
    return {
      data: items.map(({ _count, createdById, ...p }) => ({ ...p, dayCount: _count.days })),
    };
  }
  @Get('itineraries/:id') async publicDetail(@Param('id') rawId: string) {
    const id = parse(z.uuid(), rawId);
    const p = await this.db.itinerary.findFirst({
      where: { id, visibility: 'PUBLIC', bookingId: null, status: 'PUBLISHED' },
      include: details,
    });
    if (!p) throw new NotFoundException('Itinerary not found.');
    const { createdById, ...publicPlan } = p;
    return { data: publicPlan };
  }
  @Get('bookings/:id/itineraries') @UseGuards(SessionGuard) async bookingPlans(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    const id = parse(z.uuid(), rawId);
    const b = await this.db.booking.findFirst({
      where: { id, ...(req.user.role === 'ADMIN' ? {} : { guestId: req.user.id }) },
    });
    if (!b) throw new NotFoundException('Booking not found.');
    return {
      data: await this.db.itinerary.findMany({
        where: { bookingId: id, visibility: 'BOOKING', status: 'PUBLISHED' },
        include: details,
        orderBy: { updatedAt: 'desc' },
      }),
    };
  }
  @Get('admin/itineraries') @UseGuards(SessionGuard) async list(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    const items = await this.db.itinerary.findMany({
      include: { ...adminInfo, _count: { select: { days: true } } },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return { data: items.map(({ _count, ...p }) => ({ ...p, dayCount: _count.days })) };
  }
  @Get('admin/itineraries/:id') @UseGuards(SessionGuard) async detail(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    requireRole(req, 'ADMIN');
    const p = await this.db.itinerary.findUnique({
      where: { id: parse(z.uuid(), rawId) },
      include: { ...details, ...adminInfo },
    });
    if (!p) throw new NotFoundException('Itinerary not found.');
    return { data: p };
  }
  @Post('admin/itineraries') @UseGuards(SessionGuard) async create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const { days, ...input } = parse(itinerarySchema, body);
    return {
      data: await this.db.$transaction(async (tx) => {
        if (input.bookingId && !(await tx.booking.findUnique({ where: { id: input.bookingId } })))
          throw new NotFoundException('Booking not found.');
        const p = await tx.itinerary.create({
          data: {
            ...input,
            bookingId: input.bookingId || null,
            createdById: req.user.id,
            status: 'DRAFT',
            days: { create: nestedDays(days) },
          },
          include: details,
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'ITINERARY_CREATED',
            resourceId: p.id,
            detail: { visibility: p.visibility, bookingId: p.bookingId },
          },
        });
        return p;
      }),
    };
  }
  @Patch('admin/itineraries/:id') @UseGuards(SessionGuard) async update(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId);
    const { version, ...fields } = parse(
      z.object({ version: z.number().int().positive() }).passthrough(),
      body,
    );
    const { days, ...input } = parse(itinerarySchema, fields);
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Itinerary" WHERE id=${id}::uuid FOR UPDATE`;
        const existing = await tx.itinerary.findUnique({ where: { id } });
        if (!existing) throw new NotFoundException('Itinerary not found.');
        if (existing.version !== version)
          throw new ConflictException('This itinerary changed. Reload it before saving.');
        if (
          existing.status === 'PUBLISHED' &&
          (existing.visibility !== input.visibility ||
            existing.bookingId !== (input.bookingId || null))
        )
          throw new ConflictException('Unpublish before changing the audience or booking.');
        if (input.bookingId && !(await tx.booking.findUnique({ where: { id: input.bookingId } })))
          throw new NotFoundException('Booking not found.');
        await tx.itineraryDay.deleteMany({ where: { itineraryId: id } });
        const p = await tx.itinerary.update({
          where: { id },
          data: {
            ...input,
            bookingId: input.bookingId || null,
            version: { increment: 1 },
            days: { create: nestedDays(days) },
          },
          include: details,
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'ITINERARY_UPDATED',
            resourceId: id,
            detail: { fromVersion: version, toVersion: p.version },
          },
        });
        return p;
      }),
    };
  }
  @Post('admin/itineraries/:id/status') @UseGuards(SessionGuard) async status(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId),
      input = parse(
        z
          .object({
            status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']),
            version: z.number().int().positive(),
          })
          .strict(),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Itinerary" WHERE id=${id}::uuid FOR UPDATE`;
        const p = await tx.itinerary.findUnique({ where: { id }, include: details });
        if (!p) throw new NotFoundException('Itinerary not found.');
        if (p.version !== input.version)
          throw new ConflictException(
            'This itinerary changed. Reload it before changing its status.',
          );
        if (input.status === 'PUBLISHED')
          itinerarySchema.parse({
            title: p.title,
            summary: p.summary,
            destination: p.destination,
            country: p.country,
            coverImage: p.coverImage,
            visibility: p.visibility,
            bookingId: p.bookingId,
            days: p.days.map((d) => ({
              title: d.title,
              description: d.description,
              activities: d.activities.map((a) => ({
                time: a.time,
                title: a.title,
                description: a.description,
                location: a.location,
                durationMinutes: a.durationMinutes,
              })),
            })),
          });
        const result = await tx.itinerary.update({
          where: { id },
          data: {
            status: input.status,
            version: { increment: 1 },
            ...(input.status === 'PUBLISHED' && !p.publishedAt ? { publishedAt: new Date() } : {}),
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: `ITINERARY_${input.status}`,
            resourceId: id,
            detail: { version: result.version },
          },
        });
        return result;
      }),
    };
  }
}
