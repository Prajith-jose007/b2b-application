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
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import Stripe from 'stripe';
import { S3Client, HeadBucketCommand } from '@aws-sdk/client-s3';
import { Database } from '../../common/db';
import { AuthRequest, SessionGuard, requireRole, parse } from '../../common/http';
export const PROVIDERS = [
  {
    code: 'STRIPE',
    name: 'Stripe',
    category: 'Payments',
    endpoint: 'https://api.stripe.com',
    variables: ['PAYMENT_SECRET_KEY', 'PAYMENT_WEBHOOK_SECRET'],
    capabilities: 'Payment intents, signed webhooks, refunds and Connect transfers',
  },
  {
    code: 'RESEND',
    name: 'Resend',
    category: 'Email',
    endpoint: 'https://api.resend.com',
    variables: ['EMAIL_PROVIDER_API_KEY', 'EMAIL_FROM'],
    capabilities: 'Transactional email delivery',
  },
  {
    code: 'S3_PRIVATE',
    name: 'Private S3 storage',
    category: 'Documents',
    endpoint: 'Server-configured S3 endpoint',
    variables: ['S3_PRIVATE_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'],
    capabilities: 'Private verification document storage',
  },
];
const input = z
  .object({
    name: z.string().trim().min(3).max(100),
    provider: z.enum(['STRIPE', 'RESEND', 'S3_PRIVATE']),
    environment: z.enum(['SANDBOX', 'PRODUCTION']),
  })
  .strict();
@Controller('admin')
@UseGuards(SessionGuard)
export class IntegrationsController {
  constructor(@Inject(Database) private db: Database) {}
  @Get('providers') catalog(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: PROVIDERS.map((p) => ({
        ...p,
        configured: p.variables.every((k) => !!process.env[k]),
        references: p.variables.map((name) => ({ name, configured: !!process.env[name] })),
      })),
    };
  }
  @Get('integrations') async list(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return { data: await this.db.integrationInstance.findMany({ orderBy: { createdAt: 'desc' } }) };
  }
  @Post('integrations') async create(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const v = parse(input, body);
    return {
      data: await this.db.$transaction(async (tx) => {
        const i = await tx.integrationInstance.create({ data: { ...v, createdBy: req.user.id } });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'INTEGRATION_REGISTERED',
            resourceId: i.id,
            detail: v,
          },
        });
        return i;
      }),
    };
  }
  @Patch('integrations/:id') async edit(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      { version, ...v } = parse(input.extend({ version: z.number().int().positive() }), body);
    return {
      data: await this.db.$transaction(async (tx) => {
        const result = await tx.integrationInstance.updateMany({
          where: { id, version },
          data: {
            ...v,
            enabled: false,
            health: 'UNTESTED',
            lastSuccessAt: null,
            lastError: null,
            version: { increment: 1 },
          },
        });
        if (!result.count)
          throw new ConflictException('Integration changed. Reload before saving.');
        await tx.auditLog.create({
          data: { actorId: req.user.id, action: 'INTEGRATION_UPDATED', resourceId: id, detail: v },
        });
        return tx.integrationInstance.findUnique({ where: { id } });
      }),
    };
  }
  @Post('integrations/:id/test') async test(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      { version } = parse(z.object({ version: z.number().int().positive() }).strict(), body),
      i = await this.db.integrationInstance.findUnique({ where: { id } });
    if (!i) throw new NotFoundException();
    if (i.version !== version)
      throw new ConflictException('Integration changed. Reload before testing.');
    let error: string | null = null;
    try {
      const p = PROVIDERS.find((p) => p.code === i.provider)!;
      if (!p.variables.every((k) => !!process.env[k])) throw Error('MISSING_CONFIGURATION');
      if (i.provider === 'STRIPE') {
        const key = process.env.PAYMENT_SECRET_KEY!;
        if ((i.environment === 'SANDBOX') !== key.startsWith('sk_test_'))
          throw Error('ENVIRONMENT_MISMATCH');
        await new Stripe(key, { timeout: 8000, maxNetworkRetries: 0 }).balance.retrieve();
      }
      if (i.provider === 'RESEND') {
        const r = await fetch('https://api.resend.com/domains', {
          headers: { Authorization: `Bearer ${process.env.EMAIL_PROVIDER_API_KEY}` },
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) throw Error('PROVIDER_AUTH_OR_PERMISSION_ERROR');
      }
      if (i.provider === 'S3_PRIVATE') {
        await new S3Client({
          region: process.env.S3_REGION || 'us-east-1',
          endpoint: process.env.S3_ENDPOINT || undefined,
          forcePathStyle: !!process.env.S3_ENDPOINT,
          credentials: {
            accessKeyId: process.env.S3_ACCESS_KEY_ID!,
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
          },
          requestHandler: { requestTimeout: 8000 },
        }).send(new HeadBucketCommand({ Bucket: process.env.S3_PRIVATE_BUCKET }));
      }
    } catch (e) {
      const code = (e as Error).message;
      error = [
        'MISSING_CONFIGURATION',
        'ENVIRONMENT_MISMATCH',
        'PROVIDER_AUTH_OR_PERMISSION_ERROR',
      ].includes(code)
        ? code
        : 'CONNECTION_TEST_FAILED';
    }
    return {
      data: await this.db.$transaction(async (tx) => {
        const result = await tx.integrationInstance.updateMany({
          where: { id, version },
          data: {
            health: error ? 'FAILED' : 'HEALTHY',
            lastError: error,
            lastSuccessAt: error ? null : new Date(),
            enabled: false,
            version: { increment: 1 },
          },
        });
        if (!result.count)
          throw new ConflictException('Integration changed during testing. Reload and test again.');
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'INTEGRATION_TESTED',
            resourceId: id,
            detail: { success: !error, error },
          },
        });
        return tx.integrationInstance.findUnique({ where: { id } });
      }),
    };
  }
  @Post('integrations/:id/activate') async activate(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      v = parse(
        z.object({ version: z.number().int().positive(), enabled: z.boolean() }).strict(),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "IntegrationInstance" WHERE id=${id}::uuid FOR UPDATE`;
        const i = await tx.integrationInstance.findUnique({ where: { id } });
        if (!i) throw new NotFoundException();
        if (i.version !== v.version)
          throw new ConflictException('Integration changed. Reload first.');
        if (
          v.enabled &&
          (i.health !== 'HEALTHY' ||
            !i.lastSuccessAt ||
            i.lastSuccessAt.getTime() < Date.now() - 3600000)
        )
          throw new ConflictException(
            'Run a successful connection test within the last hour first.',
          );
        const updated = await tx.integrationInstance.update({
          where: { id },
          data: { enabled: v.enabled, version: { increment: 1 } },
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: v.enabled ? 'INTEGRATION_VALIDATED' : 'INTEGRATION_DISABLED',
            resourceId: id,
          },
        });
        return updated;
      }),
    };
  }
}
