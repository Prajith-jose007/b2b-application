import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Req,
  Inject,
  UseGuards,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { Database } from '../../common/db';
import { AuthRequest, SessionGuard, requireRole, parse, hash } from '../../common/http';
import { agencyInput } from './schemas';
@Controller('admin')
@UseGuards(SessionGuard)
export class AgenciesController {
  constructor(@Inject(Database) private db: Database) {}
  @Get('agents') async list(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: await this.db.agency.findMany({
        include: {
          inventory: { include: { property: { select: { id: true, title: true, city: true } } } },
          clients: {
            select: {
              id: true,
              name: true,
              scopes: true,
              expiresAt: true,
              lastUsedAt: true,
              revokedAt: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    };
  }
  @Post('agents') async create(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const { propertyIds, ...v } = parse(agencyInput, body);
    return {
      data: await this.db.$transaction(async (tx) => {
        await this.inventory(tx, propertyIds);
        const a = await tx.agency.create({
          data: {
            ...v,
            createdBy: req.user.id,
            inventory: { create: propertyIds.map((propertyId) => ({ propertyId })) },
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'AGENCY_CREATED',
            resourceId: a.id,
            detail: { propertyIds },
          },
        });
        return a;
      }),
    };
  }
  private async inventory(tx: Prisma.TransactionClient, ids: string[]) {
    if (
      new Set(ids).size !== ids.length ||
      (await tx.property.count({ where: { id: { in: ids } } })) !== ids.length
    )
      throw new ConflictException('Choose existing, unique property assignments.');
  }
  @Patch('agents/:id') async update(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      { version, propertyIds, ...v } = parse(
        agencyInput.extend({ version: z.number().int().positive() }),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Agency" WHERE id=${id}::uuid FOR UPDATE`;
        const a = await tx.agency.findUnique({ where: { id } });
        if (!a) throw new NotFoundException();
        if (a.version !== version)
          throw new ConflictException('Agency changed. Reload before saving.');
        await this.inventory(tx, propertyIds);
        await tx.agencyProperty.deleteMany({ where: { agencyId: id } });
        const updated = await tx.agency.update({
          where: { id },
          data: {
            ...v,
            version: { increment: 1 },
            inventory: { create: propertyIds.map((propertyId) => ({ propertyId })) },
          },
        });
        if (!v.apiEnabled)
          await tx.agencyClient.updateMany({
            where: { agencyId: id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'AGENCY_UPDATED',
            resourceId: id,
            detail: { version, propertyIds, commissionBps: v.commissionBps },
          },
        });
        return updated;
      }),
    };
  }
  @Post('agents/:id/status') async status(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      v = parse(
        z
          .object({
            status: z.enum(['APPROVED', 'SUSPENDED', 'PENDING']),
            version: z.number().int().positive(),
            reason: z.string().trim().min(3).max(500),
          })
          .strict(),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Agency" WHERE id=${id}::uuid FOR UPDATE`;
        const a = await tx.agency.findUnique({ where: { id } });
        if (!a) throw new NotFoundException();
        if (a.version !== v.version)
          throw new ConflictException('Agency changed. Reload before saving.');
        if (v.status === 'APPROVED') {
          if (!a.licenseNumber)
            throw new ConflictException('Record the agency license number before approval.');
          const types = await tx.documentType.findMany({
            where: {
              ownerType: 'AGENCY',
              required: true,
              active: true,
              OR: [{ country: '' }, { country: a.country }],
            },
          });
          for (const t of types) {
            const doc = await tx.verificationDocument.findFirst({
              where: {
                typeId: t.id,
                ownerId: id,
                status: 'APPROVED',
                scanStatus: 'CLEAN',
                ...(t.requiresExpiry
                  ? { expiryDate: { gt: new Date() } }
                  : { OR: [{ expiryDate: null }, { expiryDate: { gt: new Date() } }] }),
              },
              orderBy: { createdAt: 'desc' },
            });
            if (!doc)
              throw new ConflictException(
                `Verify a current ${t.name} before approving this agency.`,
              );
          }
        }
        const result = await tx.agency.update({
          where: { id },
          data: {
            status: v.status,
            version: { increment: 1 },
            ...(v.status === 'APPROVED' ? { approvedBy: req.user.id, approvedAt: new Date() } : {}),
          },
        });
        if (v.status !== 'APPROVED')
          await tx.agencyClient.updateMany({
            where: { agencyId: id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: `AGENCY_${v.status}`,
            resourceId: id,
            detail: { reason: v.reason },
          },
        });
        return result;
      }),
    };
  }
  @Post('agents/:id/approve') async approve(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.status(req, id, { ...body, status: 'APPROVED' });
  }
  @Post('agents/:id/api-clients') async issue(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      v = parse(
        z
          .object({
            name: z.string().trim().min(3).max(80),
            scopes: z
              .array(z.enum(['properties:read', 'availability:read']))
              .min(1)
              .max(2),
            expiresAt: z.iso.datetime(),
          })
          .strict(),
        body,
      );
    const expiry = new Date(v.expiresAt);
    if (expiry <= new Date() || expiry.getTime() > Date.now() + 366 * 86400000)
      throw new ConflictException('Credential expiry must be within one year.');
    const secret = `roam_partner_${randomBytes(32).toString('base64url')}`;
    const data = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Agency" WHERE id=${id}::uuid FOR UPDATE`;
      const a = await tx.agency.findUnique({ where: { id } });
      if (!a || a.status !== 'APPROVED' || !a.apiEnabled)
        throw new ConflictException('Approve the agency and enable API access first.');
      const c = await tx.agencyClient.create({
        data: {
          agencyId: id,
          name: v.name,
          scopes: v.scopes,
          expiresAt: expiry,
          secretHash: hash(secret),
        },
        select: { id: true, name: true, expiresAt: true, scopes: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'AGENCY_CREDENTIAL_ISSUED',
          resourceId: c.id,
          detail: { agencyId: id, scopes: v.scopes },
        },
      });
      return c;
    });
    return { data: { ...data, secret } };
  }
  @Post('api-clients/:id/revoke') async revoke(@Req() req: AuthRequest, @Param('id') raw: string) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw);
    await this.db.$transaction(async (tx) => {
      await tx.agencyClient.update({ where: { id }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({
        data: { actorId: req.user.id, action: 'AGENCY_CREDENTIAL_REVOKED', resourceId: id },
      });
    });
    return { data: { ok: true } };
  }
}
