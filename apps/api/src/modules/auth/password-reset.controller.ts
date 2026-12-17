import {
  Body,
  Controller,
  Inject,
  Post,
  ServiceUnavailableException,
  BadRequestException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { Database } from '../../common/db';
import { hash, parse } from '../../common/http';
@Controller('auth/password-reset')
export class PasswordResetController {
  constructor(@Inject(Database) private db: Database) {}
  @Post('request') async request(@Body() body: unknown) {
    const { email } = parse(z.object({ email: z.email().toLowerCase() }).strict(), body);
    if (!process.env.EMAIL_PROVIDER_API_KEY || !process.env.EMAIL_FROM)
      throw new ServiceUnavailableException(
        'Password reset email is not configured. Contact the marketplace operator.',
      );
    // Return before account lookup and delivery so timing does not reveal account existence.
    void this.deliver(email).catch(() => console.error('Password reset delivery failed.'));
    return {
      data: { message: 'If an active account exists, a password reset email will be sent.' },
    };
  }
  private async deliver(email: string) {
    const user = await this.db.user.findUnique({ where: { email } });
    if (user && user.active) {
      const token = randomBytes(32).toString('base64url');
      const row = await this.db.passwordReset.create({
        data: {
          userId: user.id,
          tokenHash: hash(token),
          expiresAt: new Date(Date.now() + 30 * 60000),
        },
      });
      const link = `${(process.env.WEB_ORIGIN || 'http://localhost:3000').split(',')[0]}/reset-password?token=${encodeURIComponent(token)}`;
      try {
        const result = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.EMAIL_PROVIDER_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: process.env.EMAIL_FROM,
            to: [email],
            subject: 'Reset your Roam password',
            text: `Reset your password using this link within 30 minutes:\n${link}\n\nIf you did not request this, you can ignore this email.`,
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (!result.ok) throw new Error('Email provider rejected delivery');
      } catch {
        await this.db.passwordReset.delete({ where: { id: row.id } });
        console.error('Password-reset delivery failed; no token logged.');
      }
    }
  }
  @Post('confirm') async confirm(@Body() body: unknown) {
    const input = parse(
      z
        .object({ token: z.string().min(32).max(100), password: z.string().min(12).max(128) })
        .strict(),
      body,
    );
    const passwordHash = await argon2.hash(input.password);
    await this.db.$transaction(async (tx) => {
      const row = await tx.passwordReset.findUnique({ where: { tokenHash: hash(input.token) } });
      if (!row) throw new BadRequestException('This reset link is invalid or expired.');
      const claimed = await tx.passwordReset.updateMany({
        where: { id: row.id, consumedAt: null, expiresAt: { gt: new Date() } },
        data: { consumedAt: new Date() },
      });
      if (!claimed.count) throw new BadRequestException('This reset link is invalid or expired.');
      await tx.user.update({ where: { id: row.userId }, data: { passwordHash } });
      await tx.session.deleteMany({ where: { userId: row.userId } });
      await tx.passwordReset.updateMany({
        where: { userId: row.userId, consumedAt: null },
        data: { consumedAt: new Date() },
      });
    });
    return { data: { ok: true } };
  }
}
