import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Injectable,
  Inject,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import type { User } from '@prisma/client';
import { ZodError, ZodType } from 'zod';
import { Database } from './db';
import { adminDomain } from './admin-access';
export type AuthRequest = Request & { user: User; sessionId: string };
export type OptionalAuthRequest = Request & { user?: User; sessionId?: string };
export const hash = (v: string) => createHash('sha256').update(v).digest('hex');
export function parse<T>(schema: ZodType<T>, value: unknown): T {
  return schema.parse(value);
}
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(Database) private db: Database) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7)
      : undefined;
    const token = bearer || req.cookies?.roam_session;
    if (!token) throw new UnauthorizedException('Sign in to continue.');
    const session = await this.db.session.findUnique({
      where: { tokenHash: hash(token) },
      include: { user: true },
    });
    if (!session || session.expiresAt < new Date() || !session.user.active)
      throw new UnauthorizedException('Your session has expired.');
    if (session.user.mfaSecret && !session.mfaVerified)
      throw new UnauthorizedException('Sign in again with your authenticator code.');
    const delegatedAlias =
      /^\/api\/v1\/bookings(?:\/|$)/.test(req.path) ||
      (req.path === '/api/v1/media/images' && req.method === 'POST');
    if (
      (req.path.includes('/admin/') || delegatedAlias) &&
      session.user.role === 'ADMIN' &&
      session.user.adminRoleId
    ) {
      const domain = req.path.includes('/admin/')
        ? adminDomain(req.path)
        : req.path.includes('/media/images')
          ? 'properties'
          : /\/(cancel|payment-intent)$/.test(req.path)
            ? 'finance'
            : 'bookings';
      if (
        ['access', 'integrations'].includes(domain) &&
        !(req.path.endsWith('/admin/access') && req.method === 'GET')
      )
        throw new ForbiddenException('Super Admin access required.');
      const role = await this.db.adminRole.findUnique({ where: { id: session.user.adminRoleId } });
      if (
        req.path.endsWith('/admin/reports/bookings') &&
        !role?.permissions.includes('finance:read')
      )
        throw new ForbiddenException('Financial report access requires finance read permission.');
      const specialPermission = req.path.endsWith('/approve') && domain === 'inspection'
        ? 'inspection:approve'
        : req.path.endsWith('/admin/inspection-reports') && req.method === 'GET'
          ? 'inspection:export'
        : req.path.startsWith('/api/v1/admin/housekeeping/') && req.method === 'PATCH' && req.body && Object.prototype.hasOwnProperty.call(req.body, 'assignedToId')
          ? 'housekeeping:assign'
          : req.path.startsWith('/api/v1/admin/housekeeping/') && req.method === 'PATCH' && ['COMPLETED', 'SUPERVISOR_APPROVED'].includes(req.body?.status)
            ? 'housekeeping:complete'
          : req.path.startsWith('/api/v1/admin/damage-reports/') && req.method === 'PATCH'
            ? 'damage:review'
            : req.path.startsWith('/api/v1/admin/maintenance-requests/') && req.method === 'PATCH' && ['RESOLVED', 'CLOSED'].includes(req.body?.status)
              ? 'maintenance:resolve'
              : null;
      const action = ['GET', 'HEAD'].includes(req.method) ? 'read' : 'write';
      if (
        !(req.path.endsWith('/admin/access') && req.method === 'GET') &&
        !(specialPermission ? role?.permissions.includes(specialPermission) : role?.permissions.includes(`${domain}:${action}`))
      )
        throw new ForbiddenException('Your administrator role does not allow this action.');
    }
    req.user = session.user;
    req.sessionId = session.id;
    return true;
  }
}
@Injectable()
export class OptionalSessionGuard implements CanActivate {
  constructor(@Inject(Database) private db: Database) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<OptionalAuthRequest>();
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7)
      : undefined;
    const token = bearer || req.cookies?.roam_session;
    if (!token) return true;
    const session = await this.db.session.findUnique({
      where: { tokenHash: hash(token) },
      include: { user: true },
    });
    if (
      session &&
      session.expiresAt >= new Date() &&
      session.user.active &&
      (!session.user.mfaSecret || session.mfaVerified)
    ) {
      req.user = session.user;
      req.sessionId = session.id;
    }
    return true;
  }
}
export function requireRole(req: AuthRequest, ...roles: string[]) {
  if (!roles.includes(req.user.role))
    throw new ForbiddenException('You do not have access to this resource.');
}
@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const requestId = randomUUID();
    const prismaCode = (error as { code?: string })?.code;
    const inventoryConflict =
      error instanceof Error &&
      error.name === 'PrismaClientUnknownRequestError' &&
      error.message.includes('23P01') &&
      error.message.includes('no_overlapping_inventory');
    let status =
      error instanceof ZodError
        ? 400
        : error instanceof HttpException
          ? error.getStatus()
          : inventoryConflict || prismaCode === 'P2002' || prismaCode === 'P2004'
            ? 409
            : 500;
    const detail =
      error instanceof ZodError
        ? error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        : error instanceof HttpException
          ? error.message
          : status === 409
            ? 'This action conflicts with an existing reservation or resource.'
            : 'An unexpected error occurred. Please try again.';
    if (status === 500) console.error({ requestId, error });
    res
      .status(status)
      .type('application/problem+json')
      .json({
        type: 'about:blank',
        title: status === 500 ? 'Server error' : detail,
        status,
        code:
          status === 409
            ? 'CONFLICT'
            : status === 401
              ? 'UNAUTHENTICATED'
              : status === 400
                ? 'VALIDATION_ERROR'
                : 'REQUEST_FAILED',
        detail,
        requestId,
      });
  }
}
