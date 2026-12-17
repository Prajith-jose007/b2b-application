import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Inject,
  UseGuards,
  UnauthorizedException,
  ConflictException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { Database } from '../../common/db';
import { AuthRequest, SessionGuard, requireRole, parse, hash } from '../../common/http';
import { base32, encryptMfa, decryptMfa, authenticatorCounter } from '../../common/mfa';
@Controller('auth/mfa')
@UseGuards(SessionGuard)
export class MfaController {
  constructor(@Inject(Database) private db: Database) {}
  @Get() status(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: {
        enabled: !!req.user.mfaSecret,
        recoveryCodesRemaining: req.user.mfaRecoveryHashes.length,
      },
    };
  }
  @Post('setup') async setup(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const v = parse(z.object({ password: z.string().min(1).max(128) }).strict(), body);
    if (!(await argon2.verify(req.user.passwordHash, v.password)))
      throw new UnauthorizedException('Password is incorrect.');
    if (req.user.mfaSecret) throw new ConflictException('MFA is already enabled.');
    const secret = base32(randomBytes(20));
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${req.user.id}::uuid FOR UPDATE`;
      const current = await tx.user.findUniqueOrThrow({ where: { id: req.user.id } });
      if (current.mfaSecret) throw new ConflictException('MFA is already enabled.');
      await tx.user.update({
        where: { id: req.user.id },
        data: { mfaPending: encryptMfa(secret), mfaPendingExpires: new Date(Date.now() + 600000) },
      });
      await tx.auditLog.create({
        data: { actorId: req.user.id, action: 'MFA_ENROLLMENT_STARTED', resourceId: req.user.id },
      });
    });
    return {
      data: {
        secret,
        uri: `otpauth://totp/${encodeURIComponent('Roam:' + req.user.email)}?secret=${secret}&issuer=Roam&digits=6&period=30`,
      },
    };
  }
  @Post('confirm') async confirm(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const { code } = parse(z.object({ code: z.string().regex(/^\d{6}$/) }).strict(), body);
    const codes = Array.from({ length: 10 }, () => randomBytes(12).toString('hex'));
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${req.user.id}::uuid FOR UPDATE`;
      const u = await tx.user.findUniqueOrThrow({ where: { id: req.user.id } });
      if (u.mfaSecret || !u.mfaPending || !u.mfaPendingExpires || u.mfaPendingExpires < new Date())
        throw new ConflictException('Restart authenticator enrollment.');
      const counter = authenticatorCounter(decryptMfa(u.mfaPending), code);
      if (counter === null) throw new UnauthorizedException('Authenticator code is incorrect.');
      await tx.user.update({
        where: { id: u.id },
        data: {
          mfaSecret: u.mfaPending,
          mfaPending: null,
          mfaPendingExpires: null,
          mfaLastCounter: counter,
          mfaRecoveryHashes: codes.map(hash),
        },
      });
      await tx.session.deleteMany({ where: { userId: u.id, id: { not: req.sessionId } } });
      await tx.session.update({ where: { id: req.sessionId }, data: { mfaVerified: true } });
      await tx.auditLog.create({
        data: { actorId: u.id, action: 'MFA_ENABLED', resourceId: u.id },
      });
    });
    return { data: { recoveryCodes: codes } };
  }
}
