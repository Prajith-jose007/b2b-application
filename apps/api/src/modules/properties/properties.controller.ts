import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Patch,
  Put,
  Delete,
  Query,
  Req,
  UseGuards,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { z } from 'zod';
import { randomInt } from 'node:crypto';
import { listingSchema } from '@rental/validation';
import { isUae, UAE_COUNTRY } from '@rental/types';
import { hideGuestGuide } from '../../common/domain';
import { financeSettings, assertCurrencyChangeSafe } from '../../common/finance';
import { Database } from '../../common/db';
import { AuthRequest, parse, requireRole, SessionGuard } from '../../common/http';
import { AirbnbCalendarService } from '../admin/airbnb-calendar.service';
@Controller()
export class PropertiesController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(AirbnbCalendarService) private airbnbCalendars: AirbnbCalendarService,
  ) {}
  @Get('properties') async list(@Query() query: Record<string, string>) {
    const q = parse(
      z
        .object({
          search: z.string().max(100).optional(),
          category: z.string().max(40).optional(),
          country: z.string().max(100).optional(),
          currency: z.enum(['AED', 'USD', 'GBP']).optional(),
          bedrooms: z.coerce.number().int().min(0).max(20).optional(),
          beds: z.coerce.number().int().min(1).max(40).optional(),
          bathrooms: z.coerce.number().int().min(1).max(20).optional(),
          guests: z.coerce.number().int().min(1).max(30).optional(),
          maxPrice: z.coerce.number().int().positive().optional(),
          sort: z.enum(['recommended', 'price-asc', 'price-desc']).optional(),
          cursor: z.uuid().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(24),
          checkIn: z.iso.date().optional(),
          checkOut: z.iso.date().optional(),
        })
        .refine(
          (v) => !(v.maxPrice || v.sort === 'price-asc' || v.sort === 'price-desc') || !!v.currency,
          'Choose a currency when filtering or sorting by price.',
        )
        .refine((v) => !!v.checkIn === !!v.checkOut, 'Provide both check-in and check-out dates.')
        .refine(
          (v) => !v.checkIn || !v.checkOut || v.checkOut > v.checkIn,
          'Check-out must follow check-in.',
        ),
      query,
    );
    const items = await this.db.property.findMany({
      where: {
        status: 'PUBLISHED',
        host: { active: true },
        ...(q.search
          ? {
              OR: [
                { city: { contains: q.search, mode: 'insensitive' as const } },
                { area: { contains: q.search, mode: 'insensitive' as const } },
                {
                  country: {
                    ...(isUae(q.search)
                      ? { in: [UAE_COUNTRY, 'UAE', 'U.A.E.'] }
                      : { contains: q.search }),
                    mode: 'insensitive' as const,
                  },
                },
                { title: { contains: q.search, mode: 'insensitive' as const } },
              ],
            }
          : {}),
        ...(q.category ? { category: q.category } : {}),
        ...(q.country
          ? {
              country: {
                ...(isUae(q.country)
                  ? { in: [UAE_COUNTRY, 'UAE', 'U.A.E.'] }
                  : { equals: q.country }),
                mode: 'insensitive' as const,
              },
            }
          : {}),
        ...(q.currency ? { currency: q.currency } : {}),
        ...(q.bedrooms !== undefined
          ? { bedrooms: q.bedrooms === 0 ? 0 : { gte: q.bedrooms } }
          : {}),
        ...(q.beds ? { beds: { gte: q.beds } } : {}),
        ...(q.bathrooms ? { bathrooms: { gte: q.bathrooms } } : {}),
        ...(q.guests ? { guests: { gte: q.guests } } : {}),
        ...(q.maxPrice ? { nightlyPrice: { lte: q.maxPrice } } : {}),
        ...(q.checkIn && q.checkOut
          ? {
              claims: {
                none: {
                  active: true,
                  checkIn: { lt: new Date(q.checkOut) },
                  checkOut: { gt: new Date(q.checkIn) },
                },
              },
            }
          : {}),
      },
      include: { reviews: { select: { rating: true } } },
      orderBy:
        q.sort === 'price-asc'
          ? [{ nightlyPrice: 'asc' }, { id: 'asc' }]
          : q.sort === 'price-desc'
            ? [{ nightlyPrice: 'desc' }, { id: 'asc' }]
            : [{ createdAt: 'asc' }, { id: 'asc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const hasMore = items.length > q.limit;
    const pageItems = items.slice(0, q.limit);
    return {
      data: pageItems.map(({ reviews, ...p }) => ({
        ...hideGuestGuide(p),
        rating: reviews.length
          ? reviews.reduce((a, r) => a + r.rating, 0) / reviews.length
          : undefined,
        reviewCount: reviews.length,
      })),
      page: { nextCursor: hasMore ? pageItems.at(-1)?.id : null, hasMore },
    };
  }
  @Get('properties/:id') async detail(@Param('id') rawId: string) {
    const id = parse(z.uuid(), rawId);
    const property = await this.db.property.findFirst({
      where: { id, status: 'PUBLISHED', host: { active: true } },
      include: {
        host: { select: { id: true, name: true } },
        reviews: {
          include: { author: { select: { name: true, profilePhotoUrl: true } } },
          orderBy: { createdAt: 'desc' },
          take: 30,
        },
      },
    });
    if (!property) throw new NotFoundException('This stay is not available.');
    const [propertyReviewStats, hostReviewStats, completedStays, oldestHostListing] =
      await Promise.all([
        this.db.review.aggregate({
          where: { propertyId: id },
          _count: { _all: true },
          _avg: { rating: true },
        }),
        this.db.review.aggregate({
          where: { property: { hostId: property.hostId } },
          _count: { _all: true },
          _avg: { rating: true },
        }),
        this.db.booking.count({ where: { hostId: property.hostId, state: 'COMPLETED' } }),
        this.db.property.aggregate({
          where: { hostId: property.hostId, status: 'PUBLISHED' },
          _min: { createdAt: true },
        }),
      ]);
    return {
      data: {
        ...hideGuestGuide(property),
        host: {
          ...property.host,
          reviewCount: hostReviewStats._count._all,
          rating: hostReviewStats._avg.rating,
          completedStays,
          hostingSince: oldestHostListing._min.createdAt,
        },
        cancellationHours: (await financeSettings(this.db)).cancellationHours,
        airbnbListingId: await this.airbnbCalendars.publicListingId(id),
        airbnbReviewOptions: await this.airbnbCalendars.publicReviewOptions(id),
        rating: propertyReviewStats._avg.rating ?? undefined,
        reviewCount: propertyReviewStats._count._all,
      },
    };
  }
  @Get('properties/:id/availability') async availability(@Param('id') rawId: string) {
    const id = parse(z.uuid(), rawId);
    const property = await this.db.property.findFirst({ where: { id, status: 'PUBLISHED' } });
    if (!property) throw new NotFoundException();
    const claims = await this.db.inventoryClaim.findMany({
      where: { propertyId: id, active: true, checkOut: { gte: new Date() } },
      select: { checkIn: true, checkOut: true },
    });
    return { data: claims };
  }
  @Post('properties/:id/reviews') @UseGuards(SessionGuard) async addManualReview(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    const id = parse(z.uuid(), rawId);
    requireRole(req, 'HOST', 'ADMIN');
    const input = parse(
      z
        .object({
          authorName: z.string().trim().min(1).max(100),
          rating: z.number().int().min(1).max(5),
          body: z.string().trim().min(10).max(2000),
        })
        .strict(),
      body,
    );
    const property = await this.db.property.findFirst({
      where: { id, ...(req.user.role === 'ADMIN' ? {} : { hostId: req.user.id }) },
      select: { id: true },
    });
    if (!property) throw new NotFoundException('Property not found.');
    return {
      data: await this.db.review.create({
        data: {
          propertyId: id,
          authorName: input.authorName,
          rating: input.rating,
          body: input.body,
          source: 'MANUAL',
        },
      }),
    };
  }
  @Get('properties/:id/nearby') async nearby(@Param('id') rawId: string) {
    const id = parse(z.uuid(), rawId);
    const property = await this.db.property.findFirst({
      where: { id, status: 'PUBLISHED', host: { active: true } },
      select: { latitude: true, longitude: true },
    });
    if (!property) throw new NotFoundException('This stay is not available.');
    const { latitude, longitude } = property;
    const query = `[out:json][timeout:12];(nwr(around:5000,${latitude},${longitude})[tourism~"hotel|motel|hostel|guest_house|attraction|museum|gallery|viewpoint|theme_park|zoo"];nwr(around:5000,${latitude},${longitude})[leisure~"park|stadium|playground"];nwr(around:5000,${latitude},${longitude})[amenity~"cinema|hospital|clinic|pharmacy|restaurant|pub|bar|nightclub|cafe"];nwr(around:5000,${latitude},${longitude})[shop=supermarket];nwr(around:5000,${latitude},${longitude})[railway=station];);out center tags;`;
    try {
      type NearbyElement = {
        type: string;
        id: number;
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: Record<string, string>;
      };
      let result: { elements?: NearbyElement[] } | null = null;
      for (const endpoint of [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
      ]) {
        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ data: query }),
            signal: AbortSignal.timeout(8000),
          });
          if (response.ok) {
            result = (await response.json()) as { elements?: NearbyElement[] };
            break;
          }
        } catch {
          /* Try the next OpenStreetMap endpoint. */
        }
      }
      if (!result) return { data: [] };
      const radians = (degrees: number) => (degrees * Math.PI) / 180;
      const distanceKm = (lat: number, lon: number) => {
        const dLat = radians(lat - latitude),
          dLon = radians(lon - longitude);
        const a =
          Math.sin(dLat / 2) ** 2 +
          Math.cos(radians(latitude)) * Math.cos(radians(lat)) * Math.sin(dLon / 2) ** 2;
        return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      };
      const places = (result.elements || [])
        .flatMap((element) => {
          const tags = element.tags || {};
          const category =
            tags.tourism &&
            ['attraction', 'museum', 'gallery', 'viewpoint', 'theme_park', 'zoo'].includes(
              tags.tourism,
            )
              ? 'Tourist attraction'
              : tags.tourism
                ? tags.tourism === 'hotel'
                  ? 'Hotel'
                  : 'Stay'
                : tags.leisure === 'park'
                  ? 'Park'
                  : tags.leisure === 'playground'
                    ? 'Playground'
                    : tags.amenity === 'cinema'
                      ? 'Cinema'
                      : tags.amenity === 'hospital' || tags.amenity === 'clinic'
                        ? 'Healthcare'
                        : tags.amenity === 'pharmacy'
                          ? 'Pharmacy'
                          : tags.amenity === 'restaurant'
                            ? 'Restaurant'
                            : ['pub', 'bar', 'nightclub'].includes(tags.amenity || '')
                              ? 'Pub or club'
                              : tags.amenity === 'cafe'
                                ? 'Cafe'
                                : tags.leisure === 'stadium'
                                  ? 'Stadium'
                                  : tags.shop === 'supermarket'
                                    ? 'Supermarket'
                                    : tags.railway === 'station'
                                      ? 'Train station'
                                      : null;
          const lat = element.lat ?? element.center?.lat,
            lon = element.lon ?? element.center?.lon;
          if (!category || lat === undefined || lon === undefined) return [];
          return [
            {
              id: `${element.type}-${element.id}`,
              name: tags.name || category,
              category,
              latitude: lat,
              longitude: lon,
              distanceKm: Math.round(distanceKm(lat, lon) * 10) / 10,
            },
          ];
        })
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 30);
      return { data: places };
    } catch {
      return { data: [] };
    }
  }
  @Post('host/onboarding') @UseGuards(SessionGuard) async onboarding(@Req() req: AuthRequest) {
    if (req.user.role === 'ADMIN')
      throw new ConflictException('Administrators cannot self-enroll as hosts.');
    const u = await this.db.user.update({ where: { id: req.user.id }, data: { role: 'HOST' } });
    return { data: { role: u.role } };
  }
  @Get('host/properties') @UseGuards(SessionGuard) async hostProperties(@Req() req: AuthRequest) {
    requireRole(req, 'HOST');
    return {
      data: await this.db.property.findMany({
        where: { hostId: req.user.id, status: { not: 'DELETED' } },
        orderBy: { createdAt: 'desc' },
      }),
    };
  }
  @Post('host/properties') @UseGuards(SessionGuard) async create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    requireRole(req, 'HOST');
    const input = parse(listingSchema, body);
    return {
      data: await this.db.property.create({
        data: {
          ...input,
          hostId: req.user.id,
          status: 'SUBMITTED',
          lockboxCode: String(randomInt(1000, 10000)),
        },
      }),
    };
  }
  @Patch('host/properties/:id') @UseGuards(SessionGuard) async update(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'HOST');
    const id = parse(z.uuid(), rawId);
    const p = await this.db.property.findFirst({ where: { id, hostId: req.user.id } });
    if (!p) throw new NotFoundException();
    const input = parse(listingSchema, body);
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${id}::uuid FOR UPDATE`;
        const current = await tx.property.findFirst({ where: { id, hostId: req.user.id } });
        if (!current) throw new NotFoundException();
        await assertCurrencyChangeSafe(tx, current, input.currency);
        return tx.property.update({ where: { id }, data: { ...input, status: 'SUBMITTED' } });
      }),
    };
  }
  @Post('host/properties/:id/blocks') @UseGuards(SessionGuard) async block(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'HOST');
    const id = parse(z.uuid(), rawId);
    const input = parse(
      z
        .object({
          checkIn: z.iso.date(),
          checkOut: z.iso.date(),
          reason: z.string().max(200).default('Host block'),
        })
        .refine((v) => v.checkOut > v.checkIn, 'Check-out must follow check-in.'),
      body,
    );
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${id}::uuid FOR UPDATE`;
        const p = await tx.property.findFirst({ where: { id, hostId: req.user.id } });
        if (!p) throw new NotFoundException();
        return tx.inventoryClaim.create({
          data: {
            propertyId: id,
            checkIn: new Date(input.checkIn),
            checkOut: new Date(input.checkOut),
            reason: input.reason,
            kind: 'BLOCK',
          },
        });
      }),
    };
  }
  @Get('host/properties/:id/blocks') @UseGuards(SessionGuard) async blocks(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    requireRole(req, 'HOST');
    const id = parse(z.uuid(), rawId);
    const p = await this.db.property.findFirst({ where: { id, hostId: req.user.id } });
    if (!p) throw new NotFoundException();
    return {
      data: await this.db.inventoryClaim.findMany({
        where: { propertyId: id, kind: 'BLOCK', active: true },
      }),
    };
  }
  @Delete('host/properties/:id/blocks/:blockId') @UseGuards(SessionGuard) async unblock(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Param('blockId') rawBlockId: string,
  ) {
    requireRole(req, 'HOST');
    const id = parse(z.uuid(), rawId),
      blockId = parse(z.uuid(), rawBlockId);
    await this.db.inventoryClaim.updateMany({
      where: { id: blockId, propertyId: id, kind: 'BLOCK', property: { hostId: req.user.id } },
      data: { active: false },
    });
    return { data: { ok: true } };
  }
  @Put('host/properties/:id/nightly-prices') @UseGuards(SessionGuard) async nightly(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'HOST');
    const id = parse(z.uuid(), rawId),
      v = parse(
        z.object({ night: z.iso.date(), amount: z.number().int().min(100).max(10000000) }).strict(),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${id}::uuid FOR UPDATE`;
        if (!(await tx.property.findFirst({ where: { id, hostId: req.user.id } })))
          throw new NotFoundException();
        return tx.nightlyPrice.upsert({
          where: { propertyId_night: { propertyId: id, night: new Date(v.night) } },
          create: { propertyId: id, night: new Date(v.night), amount: v.amount },
          update: { amount: v.amount },
        });
      }),
    };
  }
  @Get('host/properties/:id/nightly-prices') @UseGuards(SessionGuard) async rates(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    requireRole(req, 'HOST');
    const id = parse(z.uuid(), rawId);
    if (!(await this.db.property.findFirst({ where: { id, hostId: req.user.id } })))
      throw new NotFoundException();
    return {
      data: await this.db.nightlyPrice.findMany({
        where: { propertyId: id, night: { gte: new Date(Date.now() - 86400000) } },
        orderBy: { night: 'asc' },
        take: 366,
      }),
    };
  }
  @Get('wishlists') @UseGuards(SessionGuard) async saved(@Req() req: AuthRequest) {
    return {
      data: (
        await this.db.savedProperty.findMany({
          where: { userId: req.user.id, property: { status: 'PUBLISHED' } },
          include: { property: { include: { reviews: { select: { rating: true } } } } },
        })
      ).map(({ property }) => {
        const { reviews, ...details } = property;
        return {
          ...details,
          rating: reviews.length
            ? reviews.reduce((total, review) => total + review.rating, 0) / reviews.length
            : undefined,
          reviewCount: reviews.length,
        };
      }),
    };
  }
  @Put('wishlists/:id') @UseGuards(SessionGuard) async save(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    const id = parse(z.uuid(), rawId);
    if (!(await this.db.property.findFirst({ where: { id, status: 'PUBLISHED' } })))
      throw new NotFoundException();
    return {
      data: await this.db.savedProperty.upsert({
        where: { userId_propertyId: { userId: req.user.id, propertyId: id } },
        create: { userId: req.user.id, propertyId: id },
        update: {},
      }),
    };
  }
  @Delete('wishlists/:id') @UseGuards(SessionGuard) async unsave(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    const id = parse(z.uuid(), rawId);
    await this.db.savedProperty.deleteMany({ where: { userId: req.user.id, propertyId: id } });
    return { data: { ok: true } };
  }
}
