import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  ServiceUnavailableException,
  NotFoundException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import type { Response } from 'express';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { validImageSignature } from './uploads.controller';
import { AuthRequest, SessionGuard, requireRole } from '../../common/http';
const root =
  basename(process.cwd()) === 'api' && basename(dirname(process.cwd())) === 'apps'
    ? resolve(process.cwd(), '../..')
    : process.cwd();
// Keep uploaded photos outside disposable release directories in production.
// Relative overrides are resolved from the process working directory; absolute
// paths are recommended for VPS deployments.
export const localMediaDirectory = resolve(
  process.env.LOCAL_MEDIA_DIRECTORY || resolve(root, '.local/media'),
);
const allowed = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'heif' } as const;
const localStorageEnabled = () =>
  process.env.MEDIA_STORAGE === 'local' || process.env.NODE_ENV !== 'production';
@Controller('media/images')
export class MediaController {
  @Post()
  @UseGuards(SessionGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 },
      fileFilter: (_req, file, callback) => {
        if (!Object.hasOwn(allowed, file.mimetype))
          return callback(new BadRequestException('Choose a JPEG, PNG, WebP, or AVIF image.'), false);
        callback(null, true);
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  async upload(
    @Req() req: AuthRequest,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string; size: number },
  ) {
    requireRole(req, 'HOST', 'ADMIN');
    if (!file) throw new BadRequestException('Choose an image to upload.');
    if (!validImageSignature(file.mimetype, file.buffer))
      throw new BadRequestException('The file contents do not match a supported image type.');
    let image: Buffer;
    try {
      const decoder = sharp(file.buffer, { limitInputPixels: 25000000, failOn: 'warning' });
      const metadata = await decoder.metadata();
      if (metadata.format !== allowed[file.mimetype as keyof typeof allowed])
        throw new Error('MIME mismatch');
      if ((metadata.pages || 1) > 1) throw new Error('Animated images are not supported');
      image = await decoder
        .rotate()
        .resize({ width: 2400, height: 1800, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
    } catch {
      throw new BadRequestException(
        'This image is invalid, animated, or exceeds 25 megapixels. Choose a JPEG, PNG, WebP, or AVIF photo.',
      );
    }
    const name = `${randomUUID()}.webp`;
    const configured = !!(
      process.env.S3_BUCKET &&
      process.env.S3_ACCESS_KEY_ID &&
      process.env.S3_SECRET_ACCESS_KEY &&
      process.env.S3_PUBLIC_BASE_URL?.startsWith('https://')
    );
    if (process.env.MEDIA_STORAGE !== 'local' && configured) {
      const client = new S3Client({
        region: process.env.S3_REGION || 'us-east-1',
        endpoint: process.env.S3_ENDPOINT || undefined,
        forcePathStyle: !!process.env.S3_ENDPOINT,
        credentials: {
          accessKeyId: process.env.S3_ACCESS_KEY_ID!,
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
        },
      });
      const key = `listing-photos/${req.user.id}/${name}`;
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: process.env.S3_BUCKET,
            Key: key,
            Body: image,
            ContentType: 'image/webp',
            CacheControl: 'public, max-age=31536000, immutable',
          }),
        );
      } catch (error) {
        console.error('Listing photo storage upload failed', error);
        throw new ServiceUnavailableException('Photo storage is unavailable. Check the S3 bucket and credentials.');
      }
      return { data: { url: `${process.env.S3_PUBLIC_BASE_URL!.replace(/\/$/, '')}/${key}` } };
    }
    if (process.env.MEDIA_STORAGE === 's3' || (process.env.NODE_ENV === 'production' && !localStorageEnabled()))
      throw new ServiceUnavailableException(
        'Photo storage is not configured. Set MEDIA_STORAGE=local for persistent VPS disk storage, or configure S3.',
      );
    try {
      await mkdir(localMediaDirectory, { recursive: true });
      await writeFile(resolve(localMediaDirectory, name), image, { flag: 'wx' });
    } catch (error) {
      console.error('Local listing photo storage write failed', error);
      throw new ServiceUnavailableException('Photo storage is not writable. Check the API user permissions.');
    }
    return { data: { url: `/api/v1/media/images/${name}` } };
  }
  @Get(':name') async image(@Param('name') name: string, @Res() res: Response) {
    if (
      !localStorageEnabled() ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.webp$/.test(name)
    )
      throw new NotFoundException('Photo not found.');
    let image: Buffer;
    try {
      image = await readFile(resolve(localMediaDirectory, name));
    } catch {
      throw new NotFoundException('Photo not found.');
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.type('image/webp').send(image);
  }
}
