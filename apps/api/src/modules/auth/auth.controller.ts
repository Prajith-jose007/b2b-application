import {
  Body,
  Controller,
  Get,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  ServiceUnavailableException,
  UploadedFiles,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import type { Request } from 'express';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import * as argon2 from 'argon2';
import { loginSchema, registerSchema } from '@rental/validation';
import { Database } from '../../common/db';
import { AuthRequest, hash, parse, requireRole, SessionGuard } from '../../common/http';
import { verifyLoginMfa } from '../../common/mfa';
import { publicUser } from '../../common/domain';
import { localMediaDirectory } from '../properties/media.controller';
import { privateDocumentDirectory } from '../control/documents.controller';

type RegistrationFiles = { profilePhoto?: { buffer: Buffer; mimetype: string; originalname: string }[]; idProof?: { buffer: Buffer; mimetype: string; originalname: string }[] };
function privateStorage() {
  return new S3Client({ region: process.env.S3_REGION || 'us-east-1', endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: !!process.env.S3_ENDPOINT, credentials: process.env.S3_ACCESS_KEY_ID ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! } : undefined });
}
function publicStorage() {
  return new S3Client({ region: process.env.S3_REGION || 'us-east-1', endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: !!process.env.S3_ENDPOINT, credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! } });
}
async function profilePhoto(file: NonNullable<RegistrationFiles['profilePhoto']>[number], userId: string) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.mimetype)) throw new BadRequestException('Profile photo must be JPEG, PNG, WebP or AVIF.');
  let image: Buffer;
  try {
    const decoder = sharp(file.buffer, { limitInputPixels: 25000000, failOn: 'warning' });
    const meta = await decoder.metadata();
    if (!['jpeg', 'png', 'webp', 'heif'].includes(meta.format || '') || (meta.pages || 1) > 1) throw Error();
    image = await decoder.rotate().resize({ width: 1200, height: 1200, fit: 'cover' }).webp({ quality: 85 }).toBuffer();
  } catch { throw new BadRequestException('Choose a valid, non-animated profile photo.'); }
  const filename = `${randomUUID()}.webp`;
  const configured = !!(process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY && process.env.S3_PUBLIC_BASE_URL?.startsWith('https://'));
  if (configured && process.env.MEDIA_STORAGE !== 'local') {
    const key = `guest-profiles/${userId}/${filename}`;
    await publicStorage().send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: key, Body: image, ContentType: 'image/webp', CacheControl: 'public, max-age=31536000, immutable' }));
    return `${process.env.S3_PUBLIC_BASE_URL!.replace(/\/$/, '')}/${key}`;
  }
  if (process.env.MEDIA_STORAGE === 's3' || (process.env.NODE_ENV === 'production' && process.env.MEDIA_STORAGE !== 'local')) throw new ServiceUnavailableException('Configure public photo storage before account registration. Set MEDIA_STORAGE=local only when using persistent VPS disk storage.');
  try {
    await mkdir(localMediaDirectory, { recursive: true });
    await writeFile(resolve(localMediaDirectory, filename), image, { flag: 'wx' });
  } catch (error) {
    console.error('Local profile photo storage write failed', error);
    throw new ServiceUnavailableException('Photo storage is not writable. Check the API user permissions.');
  }
  return `/api/v1/media/images/${filename}`;
}
async function identityProof(file: NonNullable<RegistrationFiles['idProof']>[number], userId: string) {
  let data = file.buffer, ext: string, mimeType: string;
  if (file.mimetype === 'application/pdf' && data.subarray(0, 5).toString() === '%PDF-') { ext = 'pdf'; mimeType = 'application/pdf'; }
  else if (['image/jpeg', 'image/png'].includes(file.mimetype)) {
    try {
      const decoder = sharp(data, { limitInputPixels: 25000000, failOn: 'warning' });
      const meta = await decoder.metadata();
      if (meta.format !== (file.mimetype === 'image/jpeg' ? 'jpeg' : 'png') || (meta.pages || 1) > 1) throw Error();
      data = await decoder.rotate().jpeg({ quality: 90 }).toBuffer(); ext = 'jpg'; mimeType = 'image/jpeg';
    } catch { throw new BadRequestException('Choose a valid, non-animated JPEG or PNG ID image.'); }
  } else throw new BadRequestException('ID proof must be a PDF, JPEG or PNG.');
  await mkdir(privateDocumentDirectory, { recursive: true, mode: 0o700 });
  const filename = `${randomUUID()}.${ext}`, path = resolve(privateDocumentDirectory, filename);
  await writeFile(path, data, { mode: 0o600 });
  try {
    let scanStatus = 'UNSCANNED';
    if (process.env.DOCUMENT_SCANNER === 'clamdscan') {
      try { await promisify(execFile)('clamdscan', ['--no-summary', path], { timeout: 30000, maxBuffer: 10000 }); scanStatus = 'CLEAN'; }
      catch (error) { if ((error as { code?: number }).code === 1) throw new BadRequestException('The ID proof failed the malware scan.'); throw new ServiceUnavailableException('ID proof malware scanner unavailable.'); }
    } else if (process.env.NODE_ENV === 'production') throw new ServiceUnavailableException('Configure the document malware scanner before accepting ID proof.');
    let storageKey = `local:${filename}`;
    if (process.env.S3_PRIVATE_BUCKET) {
      storageKey = `s3:guest-identity/${userId}/${filename}`;
      await privateStorage().send(new PutObjectCommand({ Bucket: process.env.S3_PRIVATE_BUCKET, Key: storageKey.slice(3), Body: data, ContentType: mimeType, ServerSideEncryption: 'AES256' }));
      await unlink(path);
    } else if (process.env.NODE_ENV === 'production') throw new ServiceUnavailableException('Configure private object storage before accepting ID proof.');
    return { storageKey, mimeType, scanStatus, checksum: createHash('sha256').update(data).digest('hex'), originalName: basename(file.originalname).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || `identity.${ext}`, localPath: storageKey.startsWith('local:') ? path : null };
  } catch (error) { await unlink(path).catch(() => {}); throw error; }
}
@Controller('auth')
export class AuthController {
  constructor(@Inject(Database) private db: Database) {}
  private async attachGuestCheckout(req: Request, account: { id: string; name: string; email: string }) {
    const token = req.cookies?.roam_session;
    if (typeof token !== 'string') return;
    const prior = await this.db.session.findUnique({
      where: { tokenHash: hash(token) },
      include: { user: { select: { id: true, role: true, email: true } } },
    });
    if (
      !prior || prior.userId === account.id || prior.user.role !== 'GUEST' ||
      !prior.user.email.endsWith('@accounts.roam.invalid')
    ) return;
    await this.db.$transaction(async (tx) => {
      const held = await tx.booking.findMany({
        where: { guestId: prior.userId, state: 'PENDING_PAYMENT', expiresAt: { gt: new Date() } },
        select: { id: true, quoteId: true },
      });
      if (held.length) {
        const ids = held.map((booking) => booking.id);
        await tx.booking.updateMany({
          where: { id: { in: ids }, guestId: prior.userId },
          data: { guestId: account.id, contactName: account.name, contactEmail: account.email },
        });
        await tx.quote.updateMany({
          where: { id: { in: held.map((booking) => booking.quoteId) } },
          data: { userId: account.id, contactName: account.name, contactEmail: account.email },
        });
        await tx.auditLog.create({
          data: {
            actorId: account.id,
            action: 'GUEST_CHECKOUT_ATTACHED_TO_ACCOUNT',
            resourceId: held[0].id,
            detail: { bookingIds: ids },
          },
        });
      }
      await tx.session.deleteMany({ where: { id: prior.id } });
    });
  }
  private async session(userId: string, res: Response, mfaVerified = false) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 7 * 86400000);
    await this.db.session.create({
      data: { userId, tokenHash: hash(token), expiresAt, mfaVerified },
    });
    res.cookie('roam_session', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });
    return token;
  }
  private async createUser(body: unknown, files?: RegistrationFiles) {
    const input = parse(registerSchema, body);
    if (await this.db.user.findUnique({ where: { email: input.email } }))
      throw new ConflictException('An account with that email already exists.');
    const photo = files?.profilePhoto?.[0], proof = files?.idProof?.[0];
    if (!photo || !proof) throw new BadRequestException('Profile photo and government ID proof are required to create an account.');
    const id = randomUUID();
    const profilePhotoUrl = await profilePhoto(photo, id);
    const savedProof = await identityProof(proof, id);
    try {
      return await this.db.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { id, name: input.name, email: input.email, profilePhotoUrl, passwordHash: await argon2.hash(input.password) } });
        let type = await tx.documentType.findFirst({ where: { name: 'Government ID proof', ownerType: 'GUEST' } });
        if (!type) type = await tx.documentType.create({ data: { name: 'Government ID proof', ownerType: 'GUEST', required: true, country: '', requiresExpiry: false } });
        const document = await tx.verificationDocument.create({ data: { typeId: type.id, ownerType: 'GUEST', ownerId: user.id, originalName: savedProof.originalName, mimeType: savedProof.mimeType, storageKey: savedProof.storageKey, checksum: savedProof.checksum, scanStatus: savedProof.scanStatus, uploadedBy: user.id } });
        await tx.auditLog.create({ data: { actorId: user.id, action: 'GUEST_ID_PROOF_SUBMITTED', resourceId: document.id, detail: { status: document.status, scanStatus: document.scanStatus } } });
        return user;
      });
    } catch (error) {
      if (savedProof.localPath) await unlink(savedProof.localPath).catch(() => {});
      throw error;
    }
  }
  @Post('register') @UseInterceptors(FileFieldsInterceptor([{ name: 'profilePhoto', maxCount: 1 }, { name: 'idProof', maxCount: 1 }], { limits: { fileSize: 10 * 1024 * 1024, files: 2, fields: 5 } })) async register(
    @Body() body: unknown,
    @UploadedFiles() files: RegistrationFiles,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.createUser(body, files);
    await this.session(user.id, res);
    return { data: publicUser(user) };
  }
  @Post('guest/register') @UseInterceptors(FileFieldsInterceptor([{ name: 'profilePhoto', maxCount: 1 }, { name: 'idProof', maxCount: 1 }], { limits: { fileSize: 10 * 1024 * 1024, files: 2, fields: 5 } })) async guestRegister(
    @Body() body: unknown,
    @UploadedFiles() files: RegistrationFiles,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.createUser(body, files);
    await this.attachGuestCheckout(req, user);
    await this.session(user.id, res);
    return { data: publicUser(user) };
  }
  @Post('mobile/register') @UseInterceptors(FileFieldsInterceptor([{ name: 'profilePhoto', maxCount: 1 }, { name: 'idProof', maxCount: 1 }], { limits: { fileSize: 10 * 1024 * 1024, files: 2, fields: 5 } })) async mobileRegister(
    @Body() body: unknown,
    @UploadedFiles() files: RegistrationFiles,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.createUser(body, files);
    const token = await this.session(user.id, res);
    return { data: { user: publicUser(user), token } };
  }
  @Post('login') async login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const input = parse(loginSchema, body);
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    // Verify a fixed dummy hash for unknown accounts to reduce timing differences.
    const valid = user
      ? await argon2.verify(user.passwordHash, input.password)
      : await argon2
          .verify(
            '$argon2id$v=19$m=65536,t=3,p=4$YWJjZGVmZ2hpamtsbW5vcA$ljQoL+4ExiAagPjwP5AXhIk4g9MZse12ZDGk9vqB6jQ',
            input.password,
          )
          .catch(() => false);
    if (!user || !valid || !user.active)
      throw new UnauthorizedException('Email or password is incorrect.');
    await verifyLoginMfa(this.db, user, input.code);
    await this.session(user.id, res, !!user.mfaSecret);
    return { data: publicUser(user) };
  }
  @Post('guest/login') async guestLogin(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = parse(loginSchema, body);
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    if (!user || user.role !== 'GUEST' || !user.active || !(await argon2.verify(user.passwordHash, input.password)))
      throw new UnauthorizedException('Guest email or password is incorrect.');
    await verifyLoginMfa(this.db, user, input.code);
    await this.attachGuestCheckout(req, user);
    await this.session(user.id, res, !!user.mfaSecret);
    return { data: publicUser(user) };
  }
  @Post('admin/login') async adminLogin(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = parse(loginSchema, body);
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    const valid = user
      ? await argon2.verify(user.passwordHash, input.password)
      : await argon2
          .verify(
            '$argon2id$v=19$m=65536,t=3,p=4$YWJjZGVmZ2hpamtsbW5vcA$ljQoL+4ExiAagPjwP5AXhIk4g9MZse12ZDGk9vqB6jQ',
            input.password,
          )
          .catch(() => false);
    if (!user || user.role !== 'ADMIN' || !valid || !user.active)
      throw new UnauthorizedException('Administrator email or password is incorrect.');
    await verifyLoginMfa(this.db, user, input.code);
    await this.session(user.id, res, !!user.mfaSecret);
    return { data: publicUser(user) };
  }
  @Post('mobile/login') async mobileLogin(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = parse(loginSchema, body);
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    if (!user || !user.active || !(await argon2.verify(user.passwordHash, input.password)))
      throw new UnauthorizedException('Email or password is incorrect.');
    await verifyLoginMfa(this.db, user, input.code);
    const token = await this.session(user.id, res, !!user.mfaSecret);
    return { data: { user: publicUser(user), token } };
  }
  @Get('me') @UseGuards(SessionGuard) me(@Req() req: AuthRequest) {
    return { data: publicUser(req.user) };
  }
  @Get('me/identity') @UseGuards(SessionGuard) async identity(@Req() req: AuthRequest) {
    requireRole(req, 'GUEST');
    const documents = await this.db.verificationDocument.findMany({
      where: { ownerType: 'GUEST', ownerId: req.user.id, type: { name: 'Government ID proof' } },
      select: { id: true, status: true, scanStatus: true, createdAt: true, originalName: true },
      orderBy: { createdAt: 'desc' }, take: 1,
    });
    return { data: { profilePhotoUrl: req.user.profilePhotoUrl, latestIdProof: documents[0] || null } };
  }
  @Post('me/id-proof') @UseGuards(SessionGuard) @UseInterceptors(FileInterceptor('idProof', { limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 } })) async updateIdProof(
    @Req() req: AuthRequest,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string; originalname: string },
  ) {
    requireRole(req, 'GUEST');
    if (!file) throw new BadRequestException('Choose a PDF, JPEG or PNG ID proof.');
    const saved = await identityProof(file, req.user.id);
    try {
      const document = await this.db.$transaction(async (tx) => {
        let type = await tx.documentType.findFirst({ where: { name: 'Government ID proof', ownerType: 'GUEST' } });
        if (!type) type = await tx.documentType.create({ data: { name: 'Government ID proof', ownerType: 'GUEST', required: true, country: '', requiresExpiry: false } });
        const row = await tx.verificationDocument.create({ data: { typeId: type.id, ownerType: 'GUEST', ownerId: req.user.id, originalName: saved.originalName, mimeType: saved.mimeType, storageKey: saved.storageKey, checksum: saved.checksum, scanStatus: saved.scanStatus, uploadedBy: req.user.id } });
        await tx.auditLog.create({ data: { actorId: req.user.id, action: 'GUEST_ID_PROOF_RESUBMITTED', resourceId: row.id, detail: { scanStatus: row.scanStatus } } });
        return { id: row.id, status: row.status, scanStatus: row.scanStatus, createdAt: row.createdAt, originalName: row.originalName };
      });
      return { data: document };
    } catch (error) {
      if (saved.localPath) await unlink(saved.localPath).catch(() => {});
      throw error;
    }
  }
  @Post('logout') @UseGuards(SessionGuard) async logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.db.session.deleteMany({ where: { id: req.sessionId } });
    res.clearCookie('roam_session', { path: '/' });
    return { data: { ok: true } };
  }
}
