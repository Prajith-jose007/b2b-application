import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Inject,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database } from '../../common/db';
import { hash, parse } from '../../common/http';
@Controller('partner/properties')
export class PartnerController {
  private buckets = new Map<string, { count: number; until: number }>();
  constructor(@Inject(Database) private db: Database) {}
  private async client(req: Request, scope: string) {
    const token = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7)
      : '';
    const c = token
      ? await this.db.agencyClient.findUnique({
          where: { secretHash: hash(token) },
          include: { agency: true },
        })
      : null;
    if (
      !c ||
      c.revokedAt ||
      c.expiresAt <= new Date() ||
      c.agency.status !== 'APPROVED' ||
      !c.agency.apiEnabled
    )
      throw new UnauthorizedException('Invalid or expired agency credential.');
    const types = await this.db.documentType.findMany({
      where: {
        ownerType: 'AGENCY',
        required: true,
        active: true,
        OR: [{ country: '' }, { country: c.agency.country }],
      },
    });
    for (const type of types) {
      const current = await this.db.verificationDocument.findFirst({
        where: {
          typeId: type.id,
          ownerId: c.agencyId,
          status: 'APPROVED',
          scanStatus: 'CLEAN',
          ...(type.requiresExpiry
            ? { expiryDate: { gt: new Date() } }
            : { OR: [{ expiryDate: null }, { expiryDate: { gt: new Date() } }] }),
        },
      });
      if (!current)
        throw new ForbiddenException(
          'Agency verification requires renewal before API access can continue.',
        );
    }
    if (!c.scopes.includes(scope))
      throw new ForbiddenException('Credential scope is not permitted.');
    const now = Date.now();
    if (this.buckets.size > 10000)
      for (const [id, b] of this.buckets) if (b.until < now) this.buckets.delete(id);
    const b = this.buckets.get(c.id);
    if (b && b.until > now && b.count >= 60)
      throw new ForbiddenException('Agency rate limit reached. Retry after one minute.');
    this.buckets.set(c.id, {
      count: b && b.until > now ? b.count + 1 : 1,
      until: b && b.until > now ? b.until : now + 60000,
    });
    await this.db.agencyClient.update({ where: { id: c.id }, data: { lastUsedAt: new Date() } });
    return c;
  }
  @Get() async properties(@Req() req: Request) {
    const c = await this.client(req, 'properties:read');
    return {
      data: await this.db.property.findMany({
        where: { status: 'PUBLISHED', agencyAccess: { some: { agencyId: c.agencyId } } },
        select: {
          id: true,
          title: true,
          city: true,
          country: true,
          area: true,
          images: true,
          nightlyPrice: true,
          currency: true,
          guests: true,
          bedrooms: true,
          beds: true,
          bathrooms: true,
        },
        take: 500,
      }),
    };
  }
  @Get(':id/availability') async availability(
    @Req() req: Request,
    @Param('id') raw: string,
    @Query() query: unknown,
  ) {
    const c = await this.client(req, 'availability:read'),
      id = parse(z.uuid(), raw),
      v = parse(
        z
          .object({ checkIn: z.iso.date(), checkOut: z.iso.date() })
          .strict()
          .refine((v) => v.checkOut > v.checkIn, 'Check-out must follow check-in.'),
        query,
      );
    const p = await this.db.property.findFirst({
      where: { id, status: 'PUBLISHED', agencyAccess: { some: { agencyId: c.agencyId } } },
    });
    if (!p) throw new NotFoundException();
    const conflict = await this.db.inventoryClaim.count({
      where: {
        propertyId: id,
        active: true,
        checkIn: { lt: new Date(v.checkOut) },
        checkOut: { gt: new Date(v.checkIn) },
        OR: [
          { kind: 'BLOCK' },
          { booking: { state: { in: ['CONFIRMED', 'COMPLETED'] } } },
          { booking: { expiresAt: { gt: new Date() } } },
        ],
      },
    });
    return {
      data: { propertyId: id, available: conflict === 0, checkIn: v.checkIn, checkOut: v.checkOut },
    };
  }
}
