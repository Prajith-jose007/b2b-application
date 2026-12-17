import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Req,
  Res,
  Inject,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { Database } from '../../common/db';
import { AuthRequest, SessionGuard, requireRole, parse } from '../../common/http';
import { localMediaDirectory } from '../properties/media.controller';
import { typeInput } from './schemas';
export const privateDocumentDirectory = resolve(localMediaDirectory, '../private-documents');
function storage() {
  return new S3Client({
    region: process.env.S3_REGION || 'us-east-1',
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.S3_ENDPOINT,
    credentials: process.env.S3_ACCESS_KEY_ID
      ? {
          accessKeyId: process.env.S3_ACCESS_KEY_ID,
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
        }
      : undefined,
  });
}
@Controller('admin')
@UseGuards(SessionGuard)
export class DocumentsController {
  constructor(@Inject(Database) private db: Database) {}
  @Get('document-types') async types(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return { data: await this.db.documentType.findMany({ orderBy: { createdAt: 'desc' } }) };
  }
  @Post('document-types') async createType(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const v = parse(typeInput, body);
    return {
      data: await this.db.$transaction(async (tx) => {
        const d = await tx.documentType.create({ data: v });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'DOCUMENT_TYPE_CREATED',
            resourceId: d.id,
            detail: v,
          },
        });
        return d;
      }),
    };
  }
  @Patch('document-types/:id') async updateType(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      { version, ...v } = parse(typeInput.extend({ version: z.number().int().positive() }), body);
    return {
      data: await this.db.$transaction(async (tx) => {
        const old = await tx.documentType.findUnique({ where: { id } });
        if (!old) throw new NotFoundException();
        if (old.ownerType !== v.ownerType)
          throw new ConflictException('Create a new type to change the document owner category.');
        const result = await tx.documentType.updateMany({
          where: { id, version },
          data: { ...v, version: { increment: 1 } },
        });
        if (!result.count)
          throw new ConflictException('Document policy changed. Reload before saving.');
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'DOCUMENT_TYPE_UPDATED',
            resourceId: id,
            detail: v,
          },
        });
        return tx.documentType.findUniqueOrThrow({ where: { id } });
      }),
    };
  }
  @Get('documents/owners') async owners(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    const [agencies, properties, users] = await Promise.all([
      this.db.agency.findMany({ select: { id: true, name: true }, take: 500 }),
      this.db.property.findMany({ select: { id: true, title: true }, take: 500 }),
      this.db.user.findMany({
        where: { role: { in: ['HOST', 'GUEST'] } },
        select: { id: true, name: true, role: true },
        take: 500,
      }),
    ]);
    return {
      data: [
        ...agencies.map((a) => ({ ...a, ownerType: 'AGENCY' })),
        ...properties.map((p) => ({ id: p.id, name: p.title, ownerType: 'PROPERTY' })),
        ...users.map((u) => ({ id: u.id, name: u.name, ownerType: u.role })),
      ],
    };
  }
  @Get('documents') async list(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    const docs = await this.db.verificationDocument.findMany({
      include: { type: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return { data: docs.map(({ storageKey, checksum, ...d }) => d) };
  }
  @Post('documents')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5 } }),
  )
  async upload(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string; originalname: string },
  ) {
    requireRole(req, 'ADMIN');
    const v = parse(
      z
        .object({
          typeId: z.uuid(),
          ownerId: z.uuid(),
          issuedDate: z.iso.date().optional(),
          expiryDate: z.iso.date().optional(),
        })
        .strict(),
      body,
    );
    if (!file) throw new BadRequestException('Choose a PDF, JPEG or PNG document.');
    const t = await this.db.documentType.findUnique({ where: { id: v.typeId } });
    if (!t?.active) throw new ConflictException('Choose an active document type.');
    if (t.requiresExpiry && !v.expiryDate)
      throw new BadRequestException('This document requires an expiry date.');
    if (v.issuedDate && v.expiryDate && v.expiryDate <= v.issuedDate)
      throw new BadRequestException('Expiry must follow issue date.');
    if (v.issuedDate && v.issuedDate > new Date().toISOString().slice(0, 10))
      throw new BadRequestException('Issue date cannot be in the future.');
    const owner =
      t.ownerType === 'AGENCY'
        ? await this.db.agency.findUnique({ where: { id: v.ownerId } })
        : t.ownerType === 'PROPERTY'
          ? await this.db.property.findUnique({ where: { id: v.ownerId } })
          : await this.db.user.findFirst({
              where: { id: v.ownerId, role: t.ownerType === 'HOST' ? 'HOST' : 'GUEST' },
            });
    if (!owner) throw new NotFoundException('Document owner not found.');
    let data = file.buffer;
    let ext = 'pdf';
    if (file.mimetype === 'application/pdf') {
      if (data.subarray(0, 5).toString() !== '%PDF-')
        throw new BadRequestException('Invalid PDF file.');
    } else if (['image/jpeg', 'image/png'].includes(file.mimetype)) {
      try {
        const decoder = sharp(data, { limitInputPixels: 25000000 });
        const m = await decoder.metadata();
        if (
          (file.mimetype === 'image/png' && m.format !== 'png') ||
          (file.mimetype === 'image/jpeg' && m.format !== 'jpeg') ||
          (m.pages || 1) > 1
        )
          throw Error();
        data = await decoder.rotate().jpeg({ quality: 90 }).toBuffer();
        ext = 'jpg';
      } catch {
        throw new BadRequestException('Invalid document image.');
      }
    } else throw new BadRequestException('Only PDF, JPEG and PNG documents are supported.');
    await mkdir(privateDocumentDirectory, { recursive: true, mode: 0o700 });
    const key = randomUUID() + '.' + ext,
      path = resolve(privateDocumentDirectory, key);
    await writeFile(path, data, { mode: 0o600 });
    let scanStatus = 'UNSCANNED';
    try {
      if (process.env.DOCUMENT_SCANNER === 'clamdscan') {
        try {
          await promisify(execFile)('clamdscan', ['--no-summary', path], {
            timeout: 30000,
            maxBuffer: 10000,
          });
          scanStatus = 'CLEAN';
        } catch (e) {
          if ((e as { code?: number }).code === 1)
            throw new BadRequestException('The document failed the malware scan.');
          throw new ServiceUnavailableException('Document scanner unavailable.');
        }
      } else if (process.env.NODE_ENV === 'production')
        throw new ServiceUnavailableException(
          'Configure the document malware scanner before accepting files.',
        );
      let storageKey = 'local:' + key;
      if (process.env.S3_PRIVATE_BUCKET) {
        storageKey = 's3:verification/' + key;
        await storage().send(
          new PutObjectCommand({
            Bucket: process.env.S3_PRIVATE_BUCKET,
            Key: 'verification/' + key,
            Body: data,
            ContentType: ext === 'pdf' ? 'application/pdf' : 'image/jpeg',
            ServerSideEncryption: 'AES256',
          }),
        );
      } else if (process.env.NODE_ENV === 'production')
        throw new ServiceUnavailableException(
          'Configure private object storage for verification documents.',
        );
      const result = await this.db.$transaction(async (tx) => {
        const d = await tx.verificationDocument.create({
          data: {
            typeId: t.id,
            ownerType: t.ownerType,
            ownerId: v.ownerId,
            originalName:
              basename(file.originalname)
                .replace(/[^a-zA-Z0-9._ -]/g, '_')
                .slice(0, 120) || 'document.' + ext,
            mimeType: ext === 'pdf' ? 'application/pdf' : 'image/jpeg',
            storageKey,
            checksum: createHash('sha256').update(data).digest('hex'),
            scanStatus,
            issuedDate: v.issuedDate ? new Date(v.issuedDate) : null,
            expiryDate: v.expiryDate ? new Date(v.expiryDate) : null,
            uploadedBy: req.user.id,
          },
          select: { id: true, status: true, scanStatus: true },
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'DOCUMENT_UPLOADED',
            resourceId: d.id,
            detail: { ownerId: v.ownerId, typeId: t.id, scanStatus },
          },
        });
        return d;
      });
      if (storageKey.startsWith('s3:')) await unlink(path);
      return { data: result };
    } catch (e) {
      await unlink(path).catch(() => {});
      throw e;
    }
  }
  @Get('documents/:id/download') async download(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Res() res: Response,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      d = await this.db.verificationDocument.findUnique({ where: { id } });
    if (!d) throw new NotFoundException();
    if (d.scanStatus === 'INFECTED')
      throw new ConflictException('This document is quarantined because its scan failed.');
    const data = d.storageKey.startsWith('local:')
      ? await readFile(resolve(privateDocumentDirectory, basename(d.storageKey.slice(6))))
      : Buffer.from(
          await (
            await storage().send(
              new GetObjectCommand({
                Bucket: process.env.S3_PRIVATE_BUCKET,
                Key: d.storageKey.slice(3),
              }),
            )
          ).Body!.transformToByteArray(),
        );
    await this.db.auditLog.create({
      data: { actorId: req.user.id, action: 'DOCUMENT_DOWNLOADED', resourceId: id },
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${d.originalName.replace(/["\r\n]/g, '_')}"`,
    );
    res.type('application/octet-stream').send(data);
  }
  @Post('documents/:id/scan') async scan(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      { version } = parse(z.object({ version: z.number().int().positive() }).strict(), body);
    if (process.env.DOCUMENT_SCANNER !== 'clamdscan')
      throw new ServiceUnavailableException(
        'Configure DOCUMENT_SCANNER=clamdscan and a healthy scanner service first.',
      );
    const d = await this.db.verificationDocument.findUnique({ where: { id } });
    if (!d) throw new NotFoundException();
    if (d.status !== 'PENDING' || d.version !== version)
      throw new ConflictException('Reload the pending document before scanning.');
    const data = d.storageKey.startsWith('local:')
      ? await readFile(resolve(privateDocumentDirectory, basename(d.storageKey.slice(6))))
      : Buffer.from(
          await (
            await storage().send(
              new GetObjectCommand({
                Bucket: process.env.S3_PRIVATE_BUCKET,
                Key: d.storageKey.slice(3),
              }),
            )
          ).Body!.transformToByteArray(),
        );
    await mkdir(privateDocumentDirectory, { recursive: true, mode: 0o700 });
    const path = resolve(privateDocumentDirectory, randomUUID() + '.scan');
    await writeFile(path, data, { mode: 0o600 });
    let infected = false;
    try {
      try {
        await promisify(execFile)('clamdscan', ['--no-summary', path], {
          timeout: 30000,
          maxBuffer: 10000,
        });
      } catch (e) {
        if ((e as { code?: number }).code === 1) infected = true;
        else throw new ServiceUnavailableException('Document scanner unavailable.');
      }
    } finally {
      await unlink(path).catch(() => {});
    }
    return {
      data: await this.db.$transaction(async (tx) => {
        const result = await tx.verificationDocument.updateMany({
          where: { id, version, status: 'PENDING' },
          data: {
            scanStatus: infected ? 'INFECTED' : 'CLEAN',
            ...(infected
              ? {
                  status: 'REJECTED',
                  rejectionReason: 'File failed the malware scan.',
                  verifiedBy: req.user.id,
                  verifiedAt: new Date(),
                }
              : {}),
            version: { increment: 1 },
          },
        });
        if (!result.count)
          throw new ConflictException('Document changed while scanning. Reload before continuing.');
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: infected ? 'DOCUMENT_SCAN_REJECTED' : 'DOCUMENT_SCAN_PASSED',
            resourceId: id,
          },
        });
        return { ok: true, scanStatus: infected ? 'INFECTED' : 'CLEAN' };
      }),
    };
  }
  @Post('documents/:id/approve') async approve(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.review(req, id, body, 'APPROVED');
  }
  @Post('documents/:id/reject') async reject(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.review(req, id, body, 'REJECTED');
  }
  private async review(req: AuthRequest, raw: string, body: unknown, status: string) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), raw),
      v = parse(
        z
          .object({
            version: z.number().int().positive(),
            reason: z.string().trim().min(3).max(500),
          })
          .strict(),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "VerificationDocument" WHERE id=${id}::uuid FOR UPDATE`;
        const d = await tx.verificationDocument.findUnique({ where: { id } });
        if (!d) throw new NotFoundException();
        if (d.version !== v.version || d.status !== 'PENDING')
          throw new ConflictException('Document was already reviewed. Reload the queue.');
        if (
          status === 'APPROVED' &&
          (d.scanStatus !== 'CLEAN' || (d.expiryDate && d.expiryDate <= new Date()))
        )
          throw new ConflictException(
            'Approval requires a clean malware scan and a current document.',
          );
        const result = await tx.verificationDocument.update({
          where: { id },
          data: {
            status,
            rejectionReason: status === 'REJECTED' ? v.reason : null,
            verifiedBy: req.user.id,
            verifiedAt: new Date(),
            version: { increment: 1 },
          },
          select: { id: true, status: true, version: true },
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: `DOCUMENT_${status}`,
            resourceId: id,
            detail: { reason: v.reason, version: v.version },
          },
        });
        return result;
      }),
    };
  }
}
