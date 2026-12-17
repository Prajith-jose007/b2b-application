import {
  createHmac,
  randomBytes,
  createCipheriv,
  createDecipheriv,
  timingSafeEqual,
} from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
import type { User } from '@prisma/client';
import { Database } from './db';
import { hash } from './http';
import { localMediaDirectory } from '../modules/properties/media.controller';
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes: Buffer) {
  let bits = 0,
    value = 0,
    result = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) result += alphabet[(value << (5 - bits)) & 31];
  return result;
}
function decode(secret: string) {
  let bits = 0,
    value = 0;
  const out: number[] = [];
  for (const c of secret) {
    const n = alphabet.indexOf(c);
    if (n < 0) throw Error('Invalid authenticator secret');
    value = (value << 5) | n;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
export function authenticatorCode(secret: string, counter: number) {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', decode(secret)).update(bytes).digest(),
    offset = digest[digest.length - 1] & 15;
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}
export function authenticatorCounter(secret: string, code: string, last = -1, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 30000);
  for (const step of [current, current - 1, current + 1]) {
    if (
      step > last &&
      timingSafeEqual(Buffer.from(authenticatorCode(secret, step)), Buffer.from(code))
    )
      return step;
  }
  return null;
}
function key() {
  if (process.env.ADMIN_MFA_ENCRYPTION_KEY) {
    const value = Buffer.from(process.env.ADMIN_MFA_ENCRYPTION_KEY, 'base64');
    if (value.length !== 32)
      throw new ServiceUnavailableException(
        'MFA encryption key must contain 32 base64-encoded bytes.',
      );
    return value;
  }
  if (process.env.NODE_ENV === 'production')
    throw new ServiceUnavailableException('Configure the MFA encryption key before enrollment.');
  const dir = resolve(localMediaDirectory, '..');
  mkdirSync(dir, { recursive: true });
  const path = resolve(dir, 'admin-mfa.key');
  try {
    return readFileSync(path);
  } catch {
    try {
      writeFileSync(path, randomBytes(32), { mode: 0o600, flag: 'wx' });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    return readFileSync(path);
  }
}
export function encryptMfa(secret: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}
export function decryptMfa(encrypted: string) {
  const bytes = Buffer.from(encrypted, 'base64'),
    cipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
}
export async function verifyLoginMfa(db: Database, user: User, code?: string) {
  if (!user.mfaSecret) return;
  if (!code) throw new UnauthorizedException('Enter your authenticator code or recovery code.');
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${user.id}::uuid FOR UPDATE`;
    const u = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!u.mfaSecret) throw new UnauthorizedException('Sign in again.');
    const recovery = hash(code.trim()),
      index = u.mfaRecoveryHashes.indexOf(recovery);
    if (index >= 0) {
      await tx.user.update({
        where: { id: u.id },
        data: { mfaRecoveryHashes: u.mfaRecoveryHashes.filter((_, i) => i !== index) },
      });
      await tx.auditLog.create({
        data: { actorId: u.id, action: 'MFA_RECOVERY_USED', resourceId: u.id },
      });
      return;
    }
    const counter = authenticatorCounter(decryptMfa(u.mfaSecret), code, u.mfaLastCounter);
    if (counter === null)
      throw new UnauthorizedException('Authenticator code is invalid or already used.');
    await tx.user.update({ where: { id: u.id }, data: { mfaLastCounter: counter } });
  });
}
