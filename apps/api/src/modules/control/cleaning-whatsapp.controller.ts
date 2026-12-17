import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { z } from 'zod';
import { Database } from '../../common/db';
import { AuthRequest, parse, requireRole, SessionGuard } from '../../common/http';
import { privateDocumentDirectory } from './documents.controller';
import { metaWhatsAppConfigured, sendMetaWhatsAppTemplate, sendMetaWhatsAppText } from '../../common/whatsapp';

const uuid = z.uuid();
const privateMedia = resolve(privateDocumentDirectory, '../private-cleaning-whatsapp');
const supportedMedia = new Map([
  ['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'],
  ['video/mp4', 'mp4'], ['audio/ogg', 'ogg'], ['audio/mpeg', 'mp3'],
  ['audio/mp4', 'm4a'], ['application/pdf', 'pdf'],
]);
function privateStorage() {
  return new S3Client({ region: process.env.S3_REGION || 'us-east-1', endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: !!process.env.S3_ENDPOINT, credentials: process.env.S3_ACCESS_KEY_ID ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! } : undefined });
}
function normalizeWhatsapp(value: string) {
  const phone = value.replace(/^whatsapp:/i, '').trim();
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}
function verifyTwilioSignature(url: string, params: Record<string, unknown>, signature: string, token: string) {
  const canonical = url + Object.keys(params).sort().map((key) => {
    const value = params[key];
    return key + (Array.isArray(value) ? value.map(String).sort().join('') : String(value ?? ''));
  }).join('');
  const expected = createHmac('sha1', token).update(canonical).digest('base64');
  const actualBuffer = Buffer.from(signature || '');
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}
async function scanFile(path: string) {
  if (process.env.DOCUMENT_SCANNER !== 'clamdscan') {
    if (process.env.NODE_ENV === 'production') throw new ServiceUnavailableException('Configure the document malware scanner before accepting WhatsApp attachments.');
    return;
  }
  try { await promisify(execFile)('clamdscan', ['--no-summary', path], { timeout: 30000, maxBuffer: 10000 }); }
  catch (error) {
    if ((error as { code?: number }).code === 1) throw new BadRequestException('The WhatsApp attachment failed the malware scan.');
    throw new ServiceUnavailableException('Document scanner unavailable.');
  }
}
async function validateMedia(buffer: Buffer, mimeType: string) {
  if (mimeType.startsWith('image/')) {
    try {
      const metadata = await sharp(buffer, { limitInputPixels: 25000000, failOn: 'warning' }).metadata();
      const expected = ({ 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[mimeType];
      if (metadata.format !== expected || (metadata.pages || 1) > 1) throw Error();
    } catch { throw new BadRequestException('The WhatsApp image is invalid or animated.'); }
  } else if (mimeType === 'video/mp4' && buffer.subarray(4, 8).toString() !== 'ftyp') {
    throw new BadRequestException('The WhatsApp video is invalid.');
  } else if (mimeType === 'audio/mp4' && buffer.subarray(4, 8).toString() !== 'ftyp') {
    throw new BadRequestException('The WhatsApp audio is invalid.');
  } else if (mimeType === 'application/pdf' && buffer.subarray(0, 5).toString() !== '%PDF-') {
    throw new BadRequestException('The WhatsApp PDF is invalid.');
  } else if (mimeType === 'audio/ogg' && buffer.subarray(0, 4).toString() !== 'OggS') {
    throw new BadRequestException('The WhatsApp audio is invalid.');
  } else if (mimeType === 'audio/mpeg' && buffer.subarray(0, 3).toString() !== 'ID3' && !(buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) {
    throw new BadRequestException('The WhatsApp audio is invalid.');
  }
}

@Controller('admin')
export class CleaningWhatsAppController {
  constructor(@Inject(Database) private db: Database) {}

  private admin(req: AuthRequest) { requireRole(req, 'ADMIN'); }

  private async sendProviderMessage(to: string, body: string) {
    if (metaWhatsAppConfigured()) {
      const template = process.env.META_WHATSAPP_CLEANING_TEMPLATE;
      return template
        ? sendMetaWhatsAppTemplate(to, template, [body])
        : sendMetaWhatsAppText(to, body);
    }
    const accountSid = process.env.TWILIO_ACCOUNT_SID, authToken = process.env.TWILIO_AUTH_TOKEN, fromRaw = process.env.TWILIO_WHATSAPP_FROM;
    if (!accountSid || !authToken || !fromRaw) throw new ServiceUnavailableException('Configure Twilio WhatsApp credentials before sending messages.');
    const from = fromRaw.startsWith('whatsapp:') ? fromRaw : `whatsapp:${fromRaw}`;
    const form = new URLSearchParams({ To: `whatsapp:${to}`, From: from });
    if (process.env.TWILIO_CLEANING_CONTENT_SID) {
      form.set('ContentSid', process.env.TWILIO_CLEANING_CONTENT_SID);
      form.set('ContentVariables', JSON.stringify({ '1': body }));
    } else form.set('Body', body);
    const credentials = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: 'POST', headers: { Authorization: `Basic ${credentials}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form, signal: AbortSignal.timeout(15000),
    });
    const result = await response.json() as { sid?: string; message?: string };
    if (!response.ok || !result.sid) throw new Error(result.message || `Twilio returned ${response.status}`);
    return result.sid;
  }

  @Post('webhooks/whatsapp/cleaning')
  async inboundWebhook(@Req() req: Request, @Headers('x-twilio-signature') signature = '', @Res() res: Response) {
    const token = process.env.TWILIO_AUTH_TOKEN;
    const webhookUrl = process.env.TWILIO_CLEANING_WEBHOOK_URL;
    if (!token || !webhookUrl) throw new ServiceUnavailableException('Configure the Twilio auth token and cleaning webhook URL.');
    const params = req.body as Record<string, unknown> | undefined;
    if (!params || !verifyTwilioSignature(webhookUrl, params, signature, token)) throw new BadRequestException('Invalid WhatsApp webhook signature.');
    const sid = typeof params.MessageSid === 'string' ? params.MessageSid : '';
    const sender = typeof params.From === 'string' ? normalizeWhatsapp(params.From) : null;
    if (!sid || !sender) throw new BadRequestException('WhatsApp message identity is invalid.');
    const prior = await this.db.cleaningMessage.findUnique({ where: { providerMessageSid: sid }, select: { id: true } });
    if (prior) return res.type('text/xml').send('<Response></Response>');

    const staff = await this.db.user.findFirst({ where: { whatsappNumber: sender, active: true, role: { in: ['HOST', 'ADMIN'] } }, select: { id: true } });
    let taskId: string | null = null;
    if (staff) {
      const recentThread = await this.db.cleaningMessage.findFirst({
        where: { staffId: staff.id, direction: 'OUTBOUND', taskId: { not: null }, createdAt: { gte: new Date(Date.now() - 14 * 86400000) } },
        orderBy: { createdAt: 'desc' }, select: { taskId: true },
      });
      if (recentThread?.taskId) taskId = recentThread.taskId;
      else {
        const task = await this.db.housekeepingTask.findFirst({ where: { assignedToId: staff.id, taskType: 'CLEANING', status: { notIn: ['COMPLETED', 'SUPERVISOR_APPROVED'] } }, orderBy: { dueAt: 'asc' }, select: { id: true } });
        taskId = task?.id || null;
      }
    }

    const body = typeof params.Body === 'string' ? params.Body.slice(0, 4000) : '';
    const mediaCount = Number(params.NumMedia || 0);
    if (!Number.isInteger(mediaCount) || mediaCount < 0 || mediaCount > 5) throw new BadRequestException('WhatsApp messages can include up to 5 attachments.');
    const media: { storageKey: string; originalName: string; mimeType: string; checksum: string }[] = [];
    let totalBytes = 0;
    for (let index = 0; index < mediaCount; index++) {
      const url = typeof params[`MediaUrl${index}`] === 'string' ? String(params[`MediaUrl${index}`]) : '';
      const suppliedType = typeof params[`MediaContentType${index}`] === 'string' ? String(params[`MediaContentType${index}`]).split(';')[0].toLowerCase() : '';
      const parsedUrl = new URL(url);
      const accountSid = process.env.TWILIO_ACCOUNT_SID || '';
      if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'api.twilio.com' || !accountSid || !parsedUrl.pathname.startsWith(`/2010-04-01/Accounts/${accountSid}/`)) throw new BadRequestException('WhatsApp media URL is not trusted.');
      const credentials = Buffer.from(`${accountSid}:${token}`).toString('base64');
      const response = await fetch(parsedUrl, { headers: { Authorization: `Basic ${credentials}` }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new ServiceUnavailableException('Could not download a WhatsApp attachment from Twilio.');
      const returnedType = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
      const mimeType = supportedMedia.has(returnedType) ? returnedType : suppliedType;
      const ext = supportedMedia.get(mimeType);
      if (!ext) throw new BadRequestException(`WhatsApp attachment type ${mimeType || 'unknown'} is not supported.`);
      const declaredLength = Number(response.headers.get('content-length') || 0);
      if (declaredLength > 25 * 1024 * 1024) throw new BadRequestException('WhatsApp attachments must be 25 MB or smaller.');
      const bytes = Buffer.from(await response.arrayBuffer());
      totalBytes += bytes.length;
      if (bytes.length > 25 * 1024 * 1024 || totalBytes > 40 * 1024 * 1024) throw new BadRequestException('WhatsApp attachments exceed the supported size.');
      await validateMedia(bytes, mimeType);
      const key = `${randomUUID()}.${ext}`;
      const path = resolve(privateMedia, key);
      await mkdir(privateMedia, { recursive: true, mode: 0o700 });
      await writeFile(path, bytes, { mode: 0o600 });
      try {
        await scanFile(path);
        let storageKey = `local:${key}`;
        if (process.env.S3_PRIVATE_BUCKET) {
          storageKey = `s3:cleaning-whatsapp/${taskId || 'inbox'}/${key}`;
          await privateStorage().send(new PutObjectCommand({ Bucket: process.env.S3_PRIVATE_BUCKET, Key: storageKey.slice(3), Body: bytes, ContentType: mimeType, ServerSideEncryption: 'AES256' }));
        } else if (process.env.NODE_ENV === 'production') throw new ServiceUnavailableException('Configure private storage before receiving WhatsApp attachments.');
        media.push({ storageKey, originalName: `whatsapp-${index + 1}.${ext}`, mimeType, checksum: createHash('sha256').update(bytes).digest('hex') });
        if (storageKey.startsWith('s3:')) await unlink(path).catch(() => {});
      } catch (error) { await unlink(path).catch(() => {}); throw error; }
    }

    await this.db.cleaningMessage.create({
      data: {
        taskId, staffId: staff?.id, senderId: staff?.id, direction: 'INBOUND', senderPhone: sender, body,
        status: 'RECEIVED', providerMessageSid: sid,
        attachments: { create: media },
      },
    });
    return res.type('text/xml').send('<Response></Response>');
  }

  @Get('housekeeping/:taskId/messages') @UseGuards(SessionGuard)
  async messages(@Req() req: AuthRequest, @Param('taskId') rawTaskId: string) {
    this.admin(req);
    const taskId = parse(uuid, rawTaskId);
    if (!(await this.db.housekeepingTask.findUnique({ where: { id: taskId }, select: { id: true } }))) throw new NotFoundException('Cleaning task not found.');
    return { data: await this.db.cleaningMessage.findMany({ where: { taskId }, orderBy: { createdAt: 'asc' }, take: 200, include: { sender: { select: { id: true, name: true } }, attachments: { select: { id: true, originalName: true, mimeType: true, createdAt: true } } } }) };
  }

  @Get('housekeeping-whatsapp/inbox') @UseGuards(SessionGuard)
  async inbox(@Req() req: AuthRequest) {
    this.admin(req);
    return { data: await this.db.cleaningMessage.findMany({ where: { taskId: null }, orderBy: { createdAt: 'desc' }, take: 100, include: { staff: { select: { id: true, name: true, whatsappNumber: true } }, attachments: { select: { id: true, originalName: true, mimeType: true, createdAt: true } } } }) };
  }

  @Post('housekeeping-whatsapp/inbox/:messageId/reply') @UseGuards(SessionGuard)
  async replyToInbox(@Req() req: AuthRequest, @Param('messageId') rawMessageId: string, @Body() body: unknown) {
    this.admin(req);
    const messageId = parse(uuid, rawMessageId);
    const input = parse(z.object({ body: z.string().trim().min(1).max(1600) }).strict(), body);
    const received = await this.db.cleaningMessage.findUnique({ where: { id: messageId }, select: { id: true, taskId: true, staffId: true, senderPhone: true, direction: true } });
    if (!received || received.taskId || received.direction !== 'INBOUND') throw new NotFoundException('Unmatched incoming WhatsApp message not found.');
    const reply = await this.db.cleaningMessage.create({ data: { taskId: null, staffId: received.staffId, senderId: req.user.id, senderPhone: received.senderPhone, direction: 'OUTBOUND', body: input.body, status: 'PENDING' } });
    try {
      const providerMessageSid = await this.sendProviderMessage(received.senderPhone, input.body);
      const sent = await this.db.cleaningMessage.update({ where: { id: reply.id }, data: { status: 'SENT', providerMessageSid, providerError: null } });
      await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'CLEANING_WHATSAPP_SENT', resourceId: messageId, detail: { messageId: reply.id, inboxReply: true } } }).catch((error) => console.warn('Cleaning WhatsApp audit record failed.', error instanceof Error ? error.message : 'Unknown error'));
      return { data: sent };
    } catch (error) {
      const detail = error instanceof Error ? error.message.slice(0, 300) : 'Unknown WhatsApp delivery error';
      await this.db.cleaningMessage.update({ where: { id: reply.id }, data: { status: 'FAILED', providerError: detail } });
      throw new ServiceUnavailableException(`WhatsApp message was not sent: ${detail}`);
    }
  }

  @Post('housekeeping/:taskId/messages') @UseGuards(SessionGuard)
  async send(@Req() req: AuthRequest, @Param('taskId') rawTaskId: string, @Body() body: unknown) {
    this.admin(req);
    const taskId = parse(uuid, rawTaskId);
    const input = parse(z.object({ body: z.string().trim().min(1).max(1600) }).strict(), body);
    const task = await this.db.housekeepingTask.findUnique({ where: { id: taskId }, include: { assignedTo: { select: { id: true, name: true, whatsappNumber: true } }, property: { select: { title: true } } } });
    if (!task) throw new NotFoundException('Cleaning task not found.');
    const to = task.assignedTo?.whatsappNumber;
    if (!task.assignedTo || !to) throw new ConflictException('Assign a cleaner and add their WhatsApp number first.');
    const message = await this.db.cleaningMessage.create({ data: { taskId, staffId: task.assignedTo.id, senderId: req.user.id, senderPhone: to, direction: 'OUTBOUND', body: input.body, status: 'PENDING' } });
    try {
      const providerMessageSid = await this.sendProviderMessage(to, input.body);
      const sent = await this.db.cleaningMessage.update({ where: { id: message.id }, data: { status: 'SENT', providerMessageSid, providerError: null }, include: { sender: { select: { id: true, name: true } }, attachments: true } });
      await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'CLEANING_WHATSAPP_SENT', resourceId: taskId, detail: { messageId: message.id, staffId: task.assignedTo.id } } }).catch((error) => console.warn('Cleaning WhatsApp audit record failed.', error instanceof Error ? error.message : 'Unknown error'));
      return { data: sent };
    } catch (error) {
      const detail = error instanceof Error ? error.message.slice(0, 300) : 'Unknown WhatsApp delivery error';
      await this.db.cleaningMessage.update({ where: { id: message.id }, data: { status: 'FAILED', providerError: detail } });
      throw new ServiceUnavailableException(`WhatsApp message was not sent: ${detail}`);
    }
  }

  @Patch('housekeeping-staff/:id/whatsapp') @UseGuards(SessionGuard)
  async updateStaffWhatsapp(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    this.admin(req);
    const id = parse(uuid, rawId);
    const input = parse(z.object({ whatsappNumber: z.union([z.string().regex(/^\+[1-9]\d{7,14}$/), z.literal('')]) }).strict(), body);
    const user = await this.db.user.findFirst({ where: { id, active: true, role: { in: ['HOST', 'ADMIN'] } } });
    if (!user) throw new NotFoundException('Cleaning staff account not found.');
    try {
      const updated = await this.db.user.update({ where: { id }, data: { whatsappNumber: input.whatsappNumber || null }, select: { id: true, name: true, whatsappNumber: true } });
      await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'CLEANING_STAFF_WHATSAPP_UPDATED', resourceId: id, detail: { configured: !!input.whatsappNumber } } });
      return { data: updated };
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('That WhatsApp number is already assigned to another user.');
      throw error;
    }
  }

  @Get('housekeeping-whatsapp/attachments/:id/download') @UseGuards(SessionGuard)
  async download(@Req() req: AuthRequest, @Param('id') rawId: string, @Res() res: Response) {
    this.admin(req);
    const id = parse(uuid, rawId);
    const attachment = await this.db.cleaningMessageAttachment.findUnique({ where: { id } });
    if (!attachment) throw new NotFoundException('WhatsApp attachment not found.');
    const data = attachment.storageKey.startsWith('local:')
      ? await readFile(resolve(privateMedia, basename(attachment.storageKey.slice(6))))
      : Buffer.from(await (await privateStorage().send(new GetObjectCommand({ Bucket: process.env.S3_PRIVATE_BUCKET, Key: attachment.storageKey.slice(3) }))).Body!.transformToByteArray());
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${attachment.originalName.replace(/[\"\r\n]/g, '_')}"`);
    res.send(data);
  }
}
