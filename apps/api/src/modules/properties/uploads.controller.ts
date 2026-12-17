import {
  Body,
  Controller,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
  NotFoundException,
  ServiceUnavailableException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { MAX_PROPERTY_IMAGES } from '@rental/validation';
import { Database } from '../../common/db';
import { AuthRequest, SessionGuard, parse, requireRole } from '../../common/http';
const types = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' } as const;
export function validImageSignature(mime: string, b: Uint8Array) {
  const bytes = Buffer.from(b);
  return mime === 'image/jpeg'
    ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : mime === 'image/png'
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : mime === 'image/webp'
        ? bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
        : mime === 'image/avif'
          ? bytes.toString('ascii', 4, 8) === 'ftyp' && [
              bytes.toString('ascii', 8, 12),
              ...Array.from({ length: Math.floor(Math.max(0, bytes.length - 16) / 4) }, (_, index) => bytes.toString('ascii', 16 + index * 4, 20 + index * 4)),
            ].some((brand) => brand === 'avif' || brand === 'avis')
        : false;
}
@Controller('host/properties/:id')
@UseGuards(SessionGuard)
export class UploadsController {
  constructor(@Inject(Database) private db: Database) {}
  private storage() {
    if (
      !process.env.S3_BUCKET ||
      !process.env.S3_ACCESS_KEY_ID ||
      !process.env.S3_SECRET_ACCESS_KEY ||
      !process.env.S3_PUBLIC_BASE_URL?.startsWith('https://')
    )
      throw new ServiceUnavailableException(
        'Photo storage is not configured. Configure an S3 bucket and HTTPS delivery URL.',
      );
    return new S3Client({
      region: process.env.S3_REGION || 'us-east-1',
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: !!process.env.S3_ENDPOINT,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
      },
    });
  }
  private async owner(req: AuthRequest, id: string) {
    requireRole(req, 'HOST');
    const p = await this.db.property.findFirst({ where: { id, hostId: req.user.id } });
    if (!p) throw new NotFoundException();
    return p;
  }
  @Post('uploads') async grant(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    const id = parse(z.uuid(), rawId);
    const p = await this.owner(req, id),
      v = parse(
        z
          .object({
            contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/avif']),
            size: z
              .number()
              .int()
              .min(12)
              .max(10 * 1024 * 1024),
          })
          .strict(),
        body,
      );
    if (p.images.length >= MAX_PROPERTY_IMAGES) throw new ConflictException(`A listing can have up to ${MAX_PROPERTY_IMAGES} photos.`);
    const client = this.storage(),
      key = `properties/${id}/${randomUUID()}.${types[v.contentType]}`;
    const url = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        ContentType: v.contentType,
        ContentLength: v.size,
      }),
      { expiresIn: 300 },
    );
    return { data: { key, url } };
  }
  @Post('images') async complete(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    const id = parse(z.uuid(), rawId);
    await this.owner(req, id);
    const { key } = parse(z.object({ key: z.string().max(200) }).strict(), body);
    if (!new RegExp(`^properties/${id}/[a-f0-9-]{36}\\.(jpg|png|webp|avif)$`).test(key))
      throw new BadRequestException('Invalid photo key.');
    const client = this.storage(),
      head = await client.send(new HeadObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
    const contentType = head.ContentType || '';
    let valid =
      !!head.ContentLength &&
      head.ContentLength <= 10 * 1024 * 1024 &&
      Object.hasOwn(types, contentType);
    if (valid) {
      const object = await client.send(
        new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Range: 'bytes=0-31' }),
      );
      valid = validImageSignature(contentType, await object.Body!.transformToByteArray());
    }
    if (!valid) {
      await client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
      throw new BadRequestException('This file is not a supported image or exceeds 10 MB.');
    }
    const url = `${process.env.S3_PUBLIC_BASE_URL!.replace(/\/$/, '')}/${key}`;
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Property" WHERE id=${id}::uuid FOR UPDATE`;
      const p = await tx.property.findUniqueOrThrow({ where: { id } });
      if (p.images.includes(url)) return;
      if (p.images.length >= MAX_PROPERTY_IMAGES) throw new ConflictException(`A listing can have up to ${MAX_PROPERTY_IMAGES} photos.`);
      await tx.property.update({
        where: { id },
        data: { images: { push: url }, status: 'SUBMITTED' },
      });
    });
    return { data: { url } };
  }
}
