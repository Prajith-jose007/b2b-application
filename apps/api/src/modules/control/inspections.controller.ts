import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  NotFoundException,
  ConflictException,
  BadRequestException,
  UploadedFile,
  UseInterceptors,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { randomUUID, randomInt, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { privateDocumentDirectory } from './documents.controller';
import { z } from 'zod';
import { Database } from '../../common/db';
import { localDate } from '../../common/domain';
import { AuthRequest, parse, requireRole, SessionGuard } from '../../common/http';

const uuid = z.uuid();
const privateMedia = resolve(privateDocumentDirectory, '../private-inspection-evidence');
function privateStorage() {
  return new S3Client({ region: process.env.S3_REGION || 'us-east-1', endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: !!process.env.S3_ENDPOINT, credentials: process.env.S3_ACCESS_KEY_ID ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! } : undefined });
}
async function scanEvidence(path: string) {
  if (process.env.DOCUMENT_SCANNER !== 'clamdscan') {
    if (process.env.NODE_ENV === 'production') throw new ServiceUnavailableException('Configure the document malware scanner before accepting evidence.');
    return;
  }
  try { await promisify(execFile)('clamdscan', ['--no-summary', path], { timeout: 30000, maxBuffer: 10000 }); }
  catch (error) {
    if ((error as { code?: number }).code === 1) throw new BadRequestException('The evidence failed the malware scan.');
    throw new ServiceUnavailableException('Document scanner unavailable.');
  }
}
const statuses = ['GOOD', 'NEEDS_CLEANING', 'DAMAGED', 'MISSING', 'NOT_WORKING', 'NOT_APPLICABLE'] as const;
const templateInput = z.object({
  name: z.string().trim().min(2).max(120),
  propertyId: uuid.optional(),
  propertyCategory: z.string().max(80).optional(),
  bedrooms: z.number().int().min(0).max(20).optional(),
  categories: z.array(z.object({
    name: z.string().trim().min(1).max(80),
    items: z.array(z.object({
      name: z.string().trim().min(1).max(120),
      description: z.string().max(1000).optional(),
      instructions: z.string().max(1000).optional(),
      expectedQuantity: z.number().int().min(0).max(1000).default(1),
      mandatory: z.boolean().default(true),
      enabled: z.boolean().default(true),
      bedroomCounts: z.array(z.number().int().min(0).max(20)).default([]),
    })).max(300),
  })).max(30),
}).strict();

@Controller('admin')
@UseGuards(SessionGuard)
export class InspectionsController {
  constructor(@Inject(Database) private db: Database) {}

  private admin(req: AuthRequest) { requireRole(req, 'ADMIN'); }
  private async audit(req: AuthRequest, action: string, resourceId: string, detail?: unknown) {
    await this.db.auditLog.create({ data: { actorId: req.user.id, action, resourceId, detail: detail as never } });
  }

  @Get('inspections/dashboard') async dashboard(@Req() req: AuthRequest) {
    this.admin(req);
    const [properties, pending, submitted, checkoutPending, damage, maintenance, underMaintenance, cleaning, inspections] = await Promise.all([
      this.db.property.count(),
      this.db.propertyInspection.count({ where: { status: { in: ['DRAFT', 'IN_PROGRESS'] } } }),
      this.db.propertyInspection.count({ where: { kind: 'PRE_CHECK_IN', status: 'SUBMITTED' } }),
      this.db.propertyInspection.count({ where: { kind: 'CHECK_OUT', status: { in: ['DRAFT', 'IN_PROGRESS', 'SUBMITTED'] } } }),
      this.db.damageReport.count({ where: { status: { in: ['REPORTED', 'UNDER_REVIEW', 'EVIDENCE_REQUIRED'] } } }),
      this.db.maintenanceRequest.count({ where: { status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
      this.db.maintenanceRequest.count({ where: { status: { in: ['ASSIGNED', 'IN_PROGRESS'] } } }),
      this.db.housekeepingTask.count({ where: { taskType: 'CLEANING', status: { notIn: ['COMPLETED', 'SUPERVISOR_APPROVED'] } } }),
      this.db.propertyInspection.findMany({
        take: 12, orderBy: { createdAt: 'desc' },
        include: { property: { select: { id: true, title: true, bedrooms: true, currency: true } }, inspector: { select: { name: true } }, booking: { select: { id: true, checkIn: true, checkOut: true } } },
      }),
    ]);
    const latest = await this.db.propertyInspection.findMany({ orderBy: { createdAt: 'desc' }, distinct: ['propertyId'], take: 1000, select: { propertyId: true, result: true, status: true } });
    const readyCandidates = latest.filter((inspection) => inspection.status === 'APPROVED' && inspection.result === 'READY').map((inspection) => inspection.propertyId);
    const [blockedCleaning, blockedMaintenance, blockedDamage, blockedInspection] = readyCandidates.length ? await Promise.all([
      this.db.housekeepingTask.findMany({ where: { propertyId: { in: readyCandidates }, taskType: 'CLEANING', status: { notIn: ['COMPLETED', 'SUPERVISOR_APPROVED'] } }, distinct: ['propertyId'], select: { propertyId: true } }),
      this.db.maintenanceRequest.findMany({ where: { propertyId: { in: readyCandidates }, status: { notIn: ['RESOLVED', 'CLOSED'] } }, distinct: ['propertyId'], select: { propertyId: true } }),
      this.db.damageReport.findMany({ where: { propertyId: { in: readyCandidates }, status: { notIn: ['REJECTED', 'CLOSED', 'RESOLVED'] } }, distinct: ['propertyId'], select: { propertyId: true } }),
      this.db.housekeepingTask.findMany({ where: { propertyId: { in: readyCandidates }, taskType: { in: ['PRE_CHECK_IN_INSPECTION', 'CHECK_OUT_INSPECTION'] }, status: { notIn: ['COMPLETED', 'SUPERVISOR_APPROVED'] } }, distinct: ['propertyId'], select: { propertyId: true } }),
    ]) : [[], [], [], []];
    const blocked = new Set([...blockedCleaning, ...blockedMaintenance, ...blockedDamage, ...blockedInspection].map((r) => r.propertyId));
    const ready = readyCandidates.filter((id) => !blocked.has(id)).length;
    const unlinkedTasks = await this.db.housekeepingTask.count({ where: { taskType: { in: ['PRE_CHECK_IN_INSPECTION', 'CHECK_OUT_INSPECTION'] }, inspectionId: null, status: { notIn: ['COMPLETED', 'SUPERVISOR_APPROVED'] } } });
    const overdueRows = await this.db.propertyInspection.findMany({ where: { status: { in: ['DRAFT', 'IN_PROGRESS', 'SUBMITTED'] }, bookingId: { not: null } }, include: { property: { select: { timezone: true } }, booking: { select: { checkIn: true, checkOut: true } } }, take: 1000 });
    const overdueInspectionRecords = overdueRows.filter((row) => row.booking && ((row.kind === 'PRE_CHECK_IN' && row.booking.checkIn.toISOString().slice(0, 10) < localDate(row.property.timezone)) || (row.kind === 'CHECK_OUT' && row.booking.checkOut.toISOString().slice(0, 10) < localDate(row.property.timezone)))).length;
    const overdueTasks = await this.db.housekeepingTask.count({ where: { inspectionId: null, taskType: { in: ['PRE_CHECK_IN_INSPECTION', 'CHECK_OUT_INSPECTION'] }, dueAt: { lt: new Date() }, status: { notIn: ['COMPLETED', 'SUPERVISOR_APPROVED'] } } });
    const overdue = overdueInspectionRecords + overdueTasks;
    return { data: { properties, pending: pending + unlinkedTasks, submitted, checkoutPending, damage, maintenance, underMaintenance, cleaning, ready, overdue, inspections } };
  }

  @Get('inspection-reports') async report(@Req() req: AuthRequest, @Res() res: Response, @Query('propertyId') propertyId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    this.admin(req);
    const date = (raw?: string) => raw ? parse(z.iso.date(), raw) : undefined;
    const start = date(from), end = date(to);
    if (start && end && end < start) throw new ConflictException('Report end date must follow its start date.');
    const inspections = await this.db.propertyInspection.findMany({
      where: { ...(propertyId ? { propertyId: parse(uuid, propertyId) } : {}), ...(start || end ? { createdAt: { ...(start ? { gte: new Date(start) } : {}), ...(end ? { lt: new Date(new Date(end).getTime() + 86400000) } : {}) } } : {}) },
      take: 10000, orderBy: { createdAt: 'desc' }, include: { property: { select: { title: true } }, booking: { select: { id: true } }, inspector: { select: { name: true } }, items: true },
    });
    const cell = (value: unknown) => '"' + String(value ?? '').replace(/^(?:\s*[=+@-]|[\t\r])/, "'$&").replaceAll('"', '""') + '"';
    const csv = [['inspection_id', 'property', 'booking_id', 'kind', 'status', 'result', 'inspector', 'created_at', 'item_count', 'issues'], ...inspections.map((i) => [i.id, i.property.title, i.booking?.id, i.kind, i.status, i.result, i.inspector?.name, i.createdAt.toISOString(), i.items.length, i.items.filter((item) => ['DAMAGED', 'MISSING', 'NOT_WORKING'].includes(item.status)).length])].map((row) => row.map(cell).join(',')).join('\r\n');
    await this.audit(req, 'INSPECTION_REPORT_EXPORTED', 'inspection-reports', { count: inspections.length, propertyId, from, to });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="inspection-report.csv"');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(csv);
  }

  @Get('inspections') async list(
    @Req() req: AuthRequest,
    @Query('propertyId') propertyId?: string,
    @Query('bookingId') bookingId?: string,
    @Query('status') status?: string,
    @Query('kind') kind?: string,
    @Query('inspectorId') inspectorId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    this.admin(req);
    const start = from ? new Date(parse(z.iso.date(), from)) : undefined;
    const end = to ? new Date(new Date(parse(z.iso.date(), to)).getTime() + 86400000) : undefined;
    if (start && end && end <= start) throw new ConflictException('Inspection date range is invalid.');
    const rows = await this.db.propertyInspection.findMany({
      where: { ...(propertyId ? { propertyId: parse(uuid, propertyId) } : {}), ...(bookingId ? { bookingId: parse(uuid, bookingId) } : {}), ...(inspectorId ? { inspectorId: parse(uuid, inspectorId) } : {}), ...(status ? { status } : {}), ...(kind ? { kind } : {}), ...(start || end ? { createdAt: { ...(start ? { gte: start } : {}), ...(end ? { lt: end } : {}) } } : {}) },
      take: 100, orderBy: { createdAt: 'desc' },
      include: { property: { select: { id: true, title: true, bedrooms: true, currency: true } }, inspector: { select: { id: true, name: true } }, booking: { select: { id: true, checkIn: true, checkOut: true } }, items: true },
    });
    const bookingIds = rows.filter((r) => r.kind === 'CHECK_OUT' && r.bookingId).map((r) => r.bookingId!);
    const previous = bookingIds.length ? await this.db.propertyInspection.findMany({ where: { bookingId: { in: bookingIds }, kind: 'PRE_CHECK_IN' }, orderBy: { createdAt: 'desc' }, include: { items: true } }) : [];
    const previousByBooking = new Map<string, typeof previous[number]>();
    for (const row of previous) if (row.bookingId && !previousByBooking.has(row.bookingId)) previousByBooking.set(row.bookingId, row);
    return { data: rows.map((r) => ({ ...r, previousCondition: r.bookingId ? previousByBooking.get(r.bookingId)?.items || [] : [] })) };
  }

  @Post('inspections') async createInspection(@Req() req: AuthRequest, @Body() body: unknown) {
    this.admin(req);
    const v = parse(z.object({ propertyId: uuid, bookingId: uuid.optional(), externalEventUid: z.string().trim().min(1).max(500).optional(), kind: z.enum(['PRE_CHECK_IN', 'CHECK_OUT', 'ROUTINE']), templateId: uuid.optional() }).strict(), body);
    if (v.bookingId && v.externalEventUid) throw new BadRequestException('Choose either a local booking or an external reservation.');
    const property = await this.db.property.findUnique({ where: { id: v.propertyId } });
    if (!property) throw new NotFoundException('Property not found.');
    if (v.bookingId && !(await this.db.booking.findFirst({ where: { id: v.bookingId, propertyId: property.id } }))) throw new NotFoundException('Booking does not belong to this property.');
    if (v.externalEventUid && !(await this.db.inventoryClaim.findFirst({ where: { propertyId: property.id, source: 'AIRBNB', kind: 'EXTERNAL_BOOKING', active: true, externalEventUid: v.externalEventUid }, select: { id: true } }))) throw new NotFoundException('Active Airbnb reservation was not found for this property.');
    const priorInspection = v.kind === 'CHECK_OUT' && v.bookingId
      ? await this.db.propertyInspection.findUnique({ where: { bookingId_kind: { bookingId: v.bookingId, kind: 'PRE_CHECK_IN' } }, include: { items: true } })
      : null;
    const template = priorInspection ? null : v.templateId
      ? await this.db.inspectionTemplate.findFirst({ where: { id: v.templateId, active: true }, include: { categories: { orderBy: { sortOrder: 'asc' }, include: { items: { where: { enabled: true }, orderBy: { sortOrder: 'asc' } } } } } })
      : await this.db.inspectionTemplate.findFirst({ where: { active: true, OR: [{ propertyId: property.id }, { propertyId: null, propertyCategory: property.category, bedrooms: property.bedrooms }, { propertyId: null, propertyCategory: property.category, bedrooms: null }, { propertyId: null, propertyCategory: null, bedrooms: null }] }, orderBy: [{ propertyId: 'desc' }, { bedrooms: 'desc' }], include: { categories: { orderBy: { sortOrder: 'asc' }, include: { items: { where: { enabled: true }, orderBy: { sortOrder: 'asc' } } } } } });
    if (!template && !priorInspection) throw new ConflictException('Create an active checklist template before starting an inspection.');
    const categories = template?.categories.map((c) => ({ ...c, items: c.items.filter((i) => !i.bedroomCounts.length || i.bedroomCounts.includes(property.bedrooms)) })) || [];
    const snapshot = priorInspection?.templateSnapshot || { id: template!.id, name: template!.name, version: template!.version, categories: categories.map((c) => ({ name: c.name, items: c.items.map((i) => ({ id: i.id, name: i.name, description: i.description, expectedQuantity: i.expectedQuantity, mandatory: i.mandatory })) })) };
    const checklistItems = priorInspection?.items.map((i) => ({ templateItemId: i.templateItemId, nameSnapshot: i.nameSnapshot, categorySnapshot: i.categorySnapshot, descriptionSnapshot: i.descriptionSnapshot, mandatory: i.mandatory, expectedQuantity: i.expectedQuantity, currency: i.currency })) || categories.flatMap((c) => c.items.map((i) => ({ templateItemId: i.id, nameSnapshot: i.name, categorySnapshot: c.name, descriptionSnapshot: i.description, mandatory: i.mandatory, expectedQuantity: i.expectedQuantity, currency: property.currency })));
    const inspection = await this.db.$transaction(async (tx) => {
      const existing = v.bookingId
        ? await tx.propertyInspection.findUnique({ where: { bookingId_kind: { bookingId: v.bookingId, kind: v.kind } } })
        : v.externalEventUid
          ? await tx.propertyInspection.findUnique({ where: { externalEventUid_kind: { externalEventUid: v.externalEventUid, kind: v.kind } } })
          : null;
      const row = existing
        ? await tx.propertyInspection.update({ where: { id: existing.id }, data: { inspectorId: req.user.id, status: 'IN_PROGRESS' }, include: { items: true } })
        : await tx.propertyInspection.create({ data: { propertyId: property.id, bookingId: v.bookingId, externalEventUid: v.externalEventUid, inspectorId: req.user.id, kind: v.kind, templateVersion: priorInspection?.templateVersion ?? template?.version, templateSnapshot: snapshot, status: 'IN_PROGRESS', items: { create: checklistItems } }, include: { items: true } });
      if (v.bookingId) await tx.housekeepingTask.updateMany({ where: { bookingId: v.bookingId, taskType: v.kind === 'PRE_CHECK_IN' ? 'PRE_CHECK_IN_INSPECTION' : v.kind === 'CHECK_OUT' ? 'CHECK_OUT_INSPECTION' : 'CLEANING' }, data: { inspectionId: row.id, status: 'IN_PROGRESS' } });
      if (v.externalEventUid) await tx.housekeepingTask.updateMany({ where: { externalEventUid: `airbnb-cleaning:${v.externalEventUid}`, taskType: 'CLEANING' }, data: { inspectionId: row.id, status: 'IN_PROGRESS' } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'PROPERTY_INSPECTION_CREATED', resourceId: row.id, detail: { propertyId: property.id, bookingId: v.bookingId, externalEventUid: v.externalEventUid, kind: v.kind } } });
      return row;
    });
    return { data: inspection };
  }

  @Patch('inspections/:id/items/:itemId') async updateInspectionItem(@Req() req: AuthRequest, @Param('id') rawId: string, @Param('itemId') rawItem: string, @Body() body: unknown) {
    this.admin(req);
    const id = parse(uuid, rawId), itemId = parse(uuid, rawItem);
    const v = parse(z.object({ status: z.enum(statuses), actualQuantity: z.number().int().min(0).max(1000).optional(), comments: z.string().max(2000).optional(), damageSeverity: z.enum(['MINOR', 'MODERATE', 'MAJOR', 'CRITICAL']).optional(), repairCost: z.number().int().min(0).optional(), maintenanceRequired: z.boolean().optional(), cleaningPriority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(), cleaningInstructions: z.string().max(1000).optional() }).strict(), body);
    const item = await this.db.inspectionItem.findFirst({ where: { id: itemId, inspectionId: id }, include: { inspection: true } });
    if (!item) throw new NotFoundException('Inspection item not found.');
    if (item.inspection.status === 'SUBMITTED' || item.inspection.status === 'APPROVED') throw new ConflictException('Submitted inspections are read-only.');
    const updated = await this.db.inspectionItem.update({ where: { id: itemId }, data: v });
    await this.audit(req, 'INSPECTION_ITEM_UPDATED', id, { itemId, status: v.status });
    return { data: updated };
  }

  @Post('inspections/:id/items/:itemId/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 0 } }))
  async uploadEvidence(@Req() req: AuthRequest, @Param('id') rawId: string, @Param('itemId') rawItem: string, @UploadedFile() file?: { buffer: Buffer; mimetype: string; originalname: string }) {
    this.admin(req);
    const id = parse(uuid, rawId), itemId = parse(uuid, rawItem);
    const item = await this.db.inspectionItem.findFirst({ where: { id: itemId, inspectionId: id }, include: { inspection: true } });
    if (!item) throw new NotFoundException('Inspection item not found.');
    if (item.inspection.status === 'SUBMITTED' || item.inspection.status === 'APPROVED') throw new ConflictException('Submitted inspections are read-only.');
    if (!file) throw new BadRequestException('Choose an image or MP4 video as evidence.');
    let ext: string;
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      try {
        const decoder = sharp(file.buffer, { limitInputPixels: 25000000, failOn: 'warning' });
        const metadata = await decoder.metadata();
        if (metadata.format !== ({ 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[file.mimetype] || (metadata.pages || 1) > 1) throw Error();
        ext = file.mimetype === 'image/jpeg' ? 'jpg' : file.mimetype.slice(6);
      } catch { throw new BadRequestException('The image is invalid or animated.'); }
    } else if (file.mimetype === 'video/mp4' && file.buffer.subarray(4, 8).toString() === 'ftyp') ext = 'mp4';
    else throw new BadRequestException('Only JPEG, PNG, WebP and MP4 evidence is supported.');
    const key = randomUUID() + '.' + ext, path = resolve(privateMedia, key);
    await mkdir(privateMedia, { recursive: true, mode: 0o700 });
    await writeFile(path, file.buffer, { mode: 0o600 });
    try {
      await scanEvidence(path);
      let storageKey = 'local:' + key;
      if (process.env.S3_PRIVATE_BUCKET) {
        storageKey = 's3:inspections/' + id + '/' + key;
        await privateStorage().send(new PutObjectCommand({ Bucket: process.env.S3_PRIVATE_BUCKET, Key: storageKey.slice(3), Body: file.buffer, ContentType: file.mimetype, ServerSideEncryption: 'AES256' }));
      } else if (process.env.NODE_ENV === 'production') throw new ConflictException('Configure private object storage for inspection evidence.');
      const attachment = await this.db.$transaction(async (tx) => {
        const record = await tx.inspectionAttachment.create({ data: { inspectionId: id, itemId, storageKey, originalName: basename(file.originalname).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'evidence.' + ext, mimeType: file.mimetype, checksum: createHash('sha256').update(file.buffer).digest('hex'), uploadedById: req.user.id } });
        await tx.inspectionItem.update({ where: { id: itemId }, data: { evidenceKeys: { push: record.id } } });
        await tx.auditLog.create({ data: { actorId: req.user.id, action: 'INSPECTION_EVIDENCE_UPLOADED', resourceId: id, detail: { attachmentId: record.id, itemId } } });
        return { id: record.id, originalName: record.originalName, mimeType: record.mimeType, createdAt: record.createdAt };
      });
      if (storageKey.startsWith('s3:')) await unlink(path).catch(() => {});
      return { data: attachment };
    } catch (e) { await unlink(path).catch(() => {}); throw e; }
  }

  @Post('housekeeping/:id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 0 } }))
  async uploadCleaningEvidence(@Req() req: AuthRequest, @Param('id') rawId: string, @UploadedFile() file?: { buffer: Buffer; mimetype: string; originalname: string }) {
    this.admin(req);
    const taskId = parse(uuid, rawId), task = await this.db.housekeepingTask.findUnique({ where: { id: taskId } });
    if (!task) throw new NotFoundException('Housekeeping task not found.');
    if (!file) throw new BadRequestException('Choose a completion photo or MP4 video.');
    let ext: string;
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      try {
        const metadata = await sharp(file.buffer, { limitInputPixels: 25000000, failOn: 'warning' }).metadata();
        if (metadata.format !== ({ 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[file.mimetype] || (metadata.pages || 1) > 1) throw Error();
        ext = file.mimetype === 'image/jpeg' ? 'jpg' : file.mimetype.slice(6);
      } catch { throw new BadRequestException('The image is invalid or animated.'); }
    } else if (file.mimetype === 'video/mp4' && file.buffer.subarray(4, 8).toString() === 'ftyp') ext = 'mp4';
    else throw new BadRequestException('Only JPEG, PNG, WebP and MP4 evidence is supported.');
    const key = randomUUID() + '.' + ext, path = resolve(privateMedia, key);
    await mkdir(privateMedia, { recursive: true, mode: 0o700 });
    await writeFile(path, file.buffer, { mode: 0o600 });
    try {
      await scanEvidence(path);
      let storageKey = 'local:' + key;
      if (process.env.S3_PRIVATE_BUCKET) {
        storageKey = `s3:inspections/housekeeping/${taskId}/${key}`;
        await privateStorage().send(new PutObjectCommand({ Bucket: process.env.S3_PRIVATE_BUCKET, Key: storageKey.slice(3), Body: file.buffer, ContentType: file.mimetype, ServerSideEncryption: 'AES256' }));
      } else if (process.env.NODE_ENV === 'production') throw new ConflictException('Configure private object storage for inspection evidence.');
      const attachment = await this.db.$transaction(async (tx) => {
        const record = await tx.inspectionAttachment.create({ data: { inspectionId: task.inspectionId, taskId, storageKey, originalName: basename(file.originalname).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'completion.' + ext, mimeType: file.mimetype, checksum: createHash('sha256').update(file.buffer).digest('hex'), uploadedById: req.user.id } });
        await tx.housekeepingTask.update({ where: { id: taskId }, data: { completionEvidenceKeys: { push: record.id } } });
        await tx.auditLog.create({ data: { actorId: req.user.id, action: 'HOUSEKEEPING_EVIDENCE_UPLOADED', resourceId: taskId, detail: { attachmentId: record.id } } });
        return { id: record.id, originalName: record.originalName, mimeType: record.mimeType };
      });
      if (storageKey.startsWith('s3:')) await unlink(path).catch(() => {});
      return { data: attachment };
    } catch (e) { await unlink(path).catch(() => {}); throw e; }
  }

  @Get('inspection-attachments/:id/download') async downloadEvidence(@Req() req: AuthRequest, @Param('id') rawId: string, @Res() res: Response) {
    this.admin(req);
    const id = parse(uuid, rawId), attachment = await this.db.inspectionAttachment.findUnique({ where: { id } });
    if (!attachment) throw new NotFoundException('Inspection evidence not found.');
    const data = attachment.storageKey.startsWith('local:')
      ? await readFile(resolve(privateMedia, basename(attachment.storageKey.slice(6))))
      : Buffer.from(await (await privateStorage().send(new GetObjectCommand({ Bucket: process.env.S3_PRIVATE_BUCKET, Key: attachment.storageKey.slice(3) }))).Body!.transformToByteArray());
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${attachment.originalName.replace(/[\"\r\n]/g, '_')}"`);
    await this.audit(req, 'INSPECTION_EVIDENCE_DOWNLOADED', id);
    res.send(data);
  }

  @Post('inspections/:id/submit') async submit(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    this.admin(req);
    const id = parse(uuid, rawId), v = parse(z.object({ notes: z.string().max(3000).optional(), markRemainingGood: z.boolean().default(false) }).strict(), body);
    let inspection = await this.db.propertyInspection.findUnique({ where: { id }, include: { items: true } });
    if (!inspection) throw new NotFoundException('Inspection not found.');
    if (inspection.status !== 'DRAFT' && inspection.status !== 'IN_PROGRESS') throw new ConflictException('This inspection has already been submitted.');
    const unsupported = await Promise.all(inspection.items.filter((i) => ['DAMAGED', 'MISSING', 'NOT_WORKING'].includes(i.status)).map(async (i) => ({ item: i, evidence: await this.db.inspectionAttachment.count({ where: { itemId: i.id } }) }))).then((rows) => rows.find(({ item, evidence }) => !item.comments || !evidence)?.item);
    if (unsupported) throw new ConflictException(`Add a description and evidence for ${unsupported.nameSnapshot}.`);
    if (v.markRemainingGood) {
      await this.db.inspectionItem.updateMany({ where: { inspectionId: id, status: 'PENDING' }, data: { status: 'GOOD' } });
      inspection = await this.db.propertyInspection.findUnique({ where: { id }, include: { items: true } });
      if (!inspection) throw new NotFoundException('Inspection not found.');
    }
    const incomplete = inspection.items.find((i) => i.mandatory && i.status === 'PENDING');
    if (incomplete) throw new ConflictException(`Complete mandatory item: ${incomplete.nameSnapshot}.`);
    const result = inspection.items.some((i) => ['DAMAGED', 'MISSING', 'NOT_WORKING'].includes(i.status)) ? 'ISSUES_FOUND' : inspection.items.some((i) => i.status === 'NEEDS_CLEANING') ? 'CLEANING_REQUIRED' : 'READY';
    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.propertyInspection.update({ where: { id }, data: { status: 'SUBMITTED', result, notes: v.notes, submittedAt: new Date() } });
      for (const i of inspection.items.filter((x) => ['DAMAGED', 'MISSING', 'NOT_WORKING'].includes(x.status))) {
        const evidence = await tx.inspectionAttachment.findMany({ where: { itemId: i.id }, select: { id: true } });
        await tx.damageReport.create({ data: { propertyId: inspection.propertyId, inspectionId: id, bookingId: inspection.bookingId, reportedById: req.user.id, itemName: i.nameSnapshot, description: i.comments!, severity: i.damageSeverity || 'MODERATE', estimatedRepairCost: i.repairCost, currency: i.currency, evidenceKeys: evidence.map((a) => a.id) } });
      }
      if (inspection.items.some((x) => x.status === 'NEEDS_CLEANING')) await tx.housekeepingTask.create({ data: { propertyId: inspection.propertyId, inspectionId: id, bookingId: inspection.bookingId, status: 'PENDING', priority: 'NORMAL', instructions: 'Complete cleaning items recorded in inspection.' } });
      await tx.housekeepingTask.updateMany({ where: { inspectionId: id, taskType: { in: ['PRE_CHECK_IN_INSPECTION', 'CHECK_OUT_INSPECTION'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'PROPERTY_INSPECTION_SUBMITTED', resourceId: id, detail: { result } } });
      return row;
    });
    return { data: updated };
  }

  @Post('inspections/:id/approve') async approve(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    this.admin(req);
    const id = parse(uuid, rawId), v = parse(z.object({ authorizeIssues: z.boolean().default(false), notes: z.string().max(2000).optional() }).strict(), body);
    const i = await this.db.propertyInspection.findUnique({ where: { id }, include: { tasks: true, items: true } });
    if (!i) throw new NotFoundException('Inspection not found.');
    if (i.status !== 'SUBMITTED') throw new ConflictException('Only submitted inspections can be approved.');
    if (i.result !== 'READY' && !v.authorizeIssues) throw new ConflictException('Resolve inspection issues or explicitly authorize readiness.');
    if (i.tasks.some((t) => t.taskType === 'CLEANING' && !['COMPLETED', 'SUPERVISOR_APPROVED'].includes(t.status))) throw new ConflictException('Complete housekeeping before approving readiness.');
    const row = await this.db.$transaction(async (tx) => {
      const result = await tx.propertyInspection.update({ where: { id }, data: { status: 'APPROVED', ...(v.authorizeIssues ? { result: 'READY' } : {}), approvedAt: new Date(), approvedById: req.user.id, ...(v.notes ? { notes: v.notes } : {}) } });
      await tx.housekeepingTask.updateMany({ where: { inspectionId: id, taskType: { in: ['PRE_CHECK_IN_INSPECTION', 'CHECK_OUT_INSPECTION'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'PROPERTY_INSPECTION_APPROVED', resourceId: id, detail: { authorizeIssues: v.authorizeIssues, notes: v.notes } } });
      return result;
    });
    return { data: row };
  }

  @Get('inspection-templates') async templates(@Req() req: AuthRequest) {
    this.admin(req);
    return { data: await this.db.inspectionTemplate.findMany({ orderBy: { updatedAt: 'desc' }, include: { categories: { orderBy: { sortOrder: 'asc' }, include: { items: { orderBy: { sortOrder: 'asc' } } } }, property: { select: { id: true, title: true } } } }) };
  }

  @Get('inspection-properties') async inspectionProperties(@Req() req: AuthRequest) {
    this.admin(req);
    const properties = await this.db.property.findMany({ select: { id: true, title: true, bedrooms: true, category: true, currency: true }, orderBy: { title: 'asc' }, take: 500 });
    const claims = await this.db.inventoryClaim.findMany({
      where: { propertyId: { in: properties.map((property) => property.id) }, source: 'AIRBNB', kind: 'EXTERNAL_BOOKING', active: true, externalEventUid: { not: null }, checkOut: { gte: new Date() } },
      select: { propertyId: true, externalEventUid: true, checkIn: true, checkOut: true }, orderBy: { checkIn: 'asc' }, take: 2000,
    });
    const reservationsByProperty = new Map<string, typeof claims>();
    for (const claim of claims) reservationsByProperty.set(claim.propertyId, [...(reservationsByProperty.get(claim.propertyId) || []), claim]);
    return { data: properties.map((property) => ({ ...property, externalReservations: reservationsByProperty.get(property.id) || [] })) };
  }

  @Get('inventory-properties') async inventoryProperties(@Req() req: AuthRequest) {
    this.admin(req);
    return { data: await this.db.property.findMany({ select: { id: true, title: true, bedrooms: true, currency: true }, orderBy: { title: 'asc' }, take: 500 }) };
  }

  @Get('housekeeping-properties') async housekeepingProperties(@Req() req: AuthRequest) {
    this.admin(req);
    return { data: await this.db.property.findMany({ select: { id: true, title: true, bedrooms: true, currency: true }, orderBy: { title: 'asc' }, take: 500 }) };
  }

  @Get('housekeeping-staff') async housekeepingStaff(@Req() req: AuthRequest) {
    this.admin(req);
    return { data: await this.db.user.findMany({ where: { active: true, role: { in: ['HOST', 'ADMIN'] } }, select: { id: true, name: true, role: true, whatsappNumber: true }, orderBy: { name: 'asc' }, take: 500 }) };
  }

  @Get('maintenance-properties') async maintenanceProperties(@Req() req: AuthRequest) {
    this.admin(req);
    return { data: await this.db.property.findMany({ select: { id: true, title: true, bedrooms: true, currency: true }, orderBy: { title: 'asc' }, take: 500 }) };
  }

  @Post('inspection-templates') async createTemplate(@Req() req: AuthRequest, @Body() body: unknown) {
    this.admin(req);
    const v = parse(templateInput, body);
    const row = await this.db.$transaction(async (tx) => {
      const template = await tx.inspectionTemplate.create({ data: { name: v.name, propertyId: v.propertyId, propertyCategory: v.propertyCategory, bedrooms: v.bedrooms, createdById: req.user.id, categories: { create: v.categories.map((c, ci) => ({ name: c.name, sortOrder: ci, items: { create: c.items.map((i, ii) => ({ ...i, sortOrder: ii })) } })) } }, include: { categories: { include: { items: true } } } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'INSPECTION_TEMPLATE_CREATED', resourceId: template.id } });
      return template;
    });
    return { data: row };
  }

  @Patch('inspection-templates/:id') async updateTemplate(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    this.admin(req);
    const id = parse(uuid, rawId), v = parse(templateInput.extend({ active: z.boolean().optional() }), body);
    const current = await this.db.inspectionTemplate.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Inspection template not found.');
    const row = await this.db.$transaction(async (tx) => {
      await tx.inspectionTemplateCategory.deleteMany({ where: { templateId: id } });
      const template = await tx.inspectionTemplate.update({ where: { id }, data: { name: v.name, propertyId: v.propertyId, propertyCategory: v.propertyCategory, bedrooms: v.bedrooms, active: v.active, version: { increment: 1 }, categories: { create: v.categories.map((c, ci) => ({ name: c.name, sortOrder: ci, items: { create: c.items.map((i, ii) => ({ ...i, sortOrder: ii })) } })) } }, include: { categories: { include: { items: true } } } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'INSPECTION_TEMPLATE_UPDATED', resourceId: id, detail: { fromVersion: current.version, toVersion: template.version } } });
      return template;
    });
    return { data: row };
  }

  @Post('inspection-templates/seed-default') async seedDefaultTemplate(@Req() req: AuthRequest) {
    this.admin(req);
    const defaults: Record<string, string[]> = {
      Bedroom: ['Bed frame', 'Mattress', 'Bedsheets', 'Pillows', 'Blankets', 'Wardrobe', 'Hangers', 'Bedside tables', 'Lamps', 'Curtains', 'Windows', 'Mirrors', 'Flooring', 'Walls and paint', 'Furniture condition'],
      Bathroom: ['Toilet', 'Washbasin', 'Taps', 'Shower', 'Hot water', 'Drainage', 'Bathroom tiles', 'Shower glass', 'Towels', 'Toilet paper', 'Soap and shampoo', 'Exhaust fan', 'Water leakage', 'Bathroom cleanliness', 'Odour'],
      'Living Room': ['Sofa', 'Cushions', 'Dining table', 'Chairs', 'Coffee table', 'Television', 'Remote control', 'Air conditioning', 'Curtains', 'Lighting', 'Flooring', 'Walls'],
      Kitchen: ['Refrigerator', 'Microwave', 'Stove', 'Kettle', 'Kitchen cabinets', 'Plates', 'Bowls', 'Glasses', 'Cups', 'Spoons', 'Forks', 'Knives', 'Cooking utensils', 'Dustbin', 'Sink', 'Kitchen surfaces', 'Drainage'],
      'Electrical and Appliances': ['Air conditioning', 'Lights', 'Switches', 'Electrical sockets', 'Wi-Fi', 'Television', 'Refrigerator', 'Microwave', 'Washing machine', 'Water heater'],
      'Safety and Security': ['Smoke detector', 'Fire extinguisher', 'First-aid kit', 'Main door lock', 'Window locks', 'Balcony safety', 'Emergency information'],
      'General Cleanliness': ['Dust-free surfaces', 'Clean floors', 'Clean carpets', 'Clean windows', 'Empty garbage bins', 'Fresh bedsheets', 'Clean towels', 'Sanitised bathroom', 'Clean kitchen', 'Fresh room smell', 'No visible pests', 'All amenities replenished'],
      'Furniture and Fixtures': ['Furniture condition', 'Lighting', 'Curtains', 'Mirrors'],
      'Guest Amenities': ['Towels', 'Toilet paper', 'Soap and shampoo', 'All amenities replenished'],
      'Other / Custom Items': ['Property-specific items'],
    };
    const existing = await this.db.inspectionTemplate.findFirst({ where: { name: 'Standard Property Inspection', propertyId: null, active: true } });
    if (existing) return { data: existing };
    const row = await this.db.$transaction(async (tx) => {
      const template = await tx.inspectionTemplate.create({
        data: {
          name: 'Standard Property Inspection',
          createdById: req.user.id,
          categories: {
            create: Object.entries(defaults).map(([name, items], sortOrder) => ({
              name,
              sortOrder,
              items: { create: items.map((itemName, index) => ({ name: itemName, expectedQuantity: 1, mandatory: true, sortOrder: index })) },
            })),
          },
        },
      });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'DEFAULT_INSPECTION_TEMPLATE_CREATED', resourceId: template.id } });
      return template;
    });
    return { data: row };
  }

  @Get('property-inventory') async inventory(@Req() req: AuthRequest, @Query('propertyId') propertyId?: string) {
    this.admin(req);
    return { data: await this.db.propertyInventory.findMany({ where: propertyId ? { propertyId: parse(uuid, propertyId) } : {}, take: 500, orderBy: [{ propertyId: 'asc' }, { category: 'asc' }, { itemName: 'asc' }] }) };
  }

  @Post('property-inventory') async addInventory(@Req() req: AuthRequest, @Body() body: unknown) {
    this.admin(req);
    const v = parse(z.object({ propertyId: uuid, itemName: z.string().trim().min(1).max(120), category: z.string().trim().min(1).max(80), quantity: z.number().int().min(0).max(10000), condition: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'NOT_WORKING', 'MISSING']).default('GOOD'), serialNumber: z.string().max(200).optional(), replacementCost: z.number().int().min(0).optional() }).strict(), body);
    const property = await this.db.property.findUnique({ where: { id: v.propertyId }, select: { currency: true } });
    if (!property) throw new NotFoundException('Property not found.');
    const row = await this.db.propertyInventory.create({ data: { ...v, currency: property.currency } });
    await this.audit(req, 'PROPERTY_INVENTORY_CREATED', row.id, { propertyId: v.propertyId });
    return { data: row };
  }

  @Patch('property-inventory/:id') async updateInventory(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    this.admin(req);
    const id = parse(uuid, rawId), v = parse(z.object({ itemName: z.string().trim().min(1).max(120).optional(), category: z.string().trim().min(1).max(80).optional(), quantity: z.number().int().min(0).max(10000).optional(), condition: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'NOT_WORKING', 'MISSING']).optional(), replacementCost: z.number().int().min(0).nullable().optional(), serialNumber: z.string().max(200).nullable().optional(), active: z.boolean().optional() }).strict().refine((x) => Object.keys(x).length > 0), body);
    const row = await this.db.propertyInventory.update({ where: { id }, data: v });
    await this.audit(req, 'PROPERTY_INVENTORY_UPDATED', id, v);
    return { data: row };
  }

  @Get('housekeeping') async housekeeping(@Req() req: AuthRequest, @Query('status') status?: string) {
    this.admin(req);
    return { data: await this.db.housekeepingTask.findMany({ where: { taskType: 'CLEANING', ...(status ? { status } : {}) }, take: 200, orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }], include: { property: { select: { title: true } }, assignedTo: { select: { id: true, name: true } }, booking: { select: { contactName: true, checkOut: true } } } }) };
  }

  @Get('housekeeping/summary') async housekeepingSummary(@Req() req: AuthRequest) {
    this.admin(req);
    const groups = await this.db.housekeepingTask.groupBy({
      by: ['status'],
      where: { taskType: 'CLEANING' },
      _count: { _all: true },
    });
    const count = (statuses: string[]) => groups.filter((row) => statuses.includes(row.status)).reduce((total, row) => total + row._count._all, 0);
    return {
      data: {
        needsCleaning: count(['PENDING', 'ASSIGNED', 'RE_CLEAN_REQUIRED']),
        inProgress: count(['IN_PROGRESS']),
        readyForReview: count(['SUPERVISOR_REVIEW']),
        cleaned: count(['COMPLETED', 'SUPERVISOR_APPROVED']),
      },
    };
  }

  @Post('housekeeping') async createHousekeeping(@Req() req: AuthRequest, @Body() body: unknown) {
    this.admin(req);
    const v = parse(z.object({ propertyId: uuid, bookingId: uuid.optional(), assignedToId: uuid.optional(), priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'), dueAt: z.iso.datetime().optional(), instructions: z.string().max(2000).optional() }).strict(), body);
    const row = await this.db.housekeepingTask.create({ data: { ...v, dueAt: v.dueAt ? new Date(v.dueAt) : undefined } });
    await this.audit(req, 'HOUSEKEEPING_TASK_CREATED', row.id, { propertyId: v.propertyId });
    return { data: row };
  }

  @Patch('housekeeping/:id') async updateHousekeeping(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    this.admin(req);
    const id = parse(uuid, rawId), v = parse(z.object({ status: z.enum(['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'SUPERVISOR_REVIEW', 'SUPERVISOR_APPROVED', 'RE_CLEAN_REQUIRED']), assignedToId: uuid.nullable().optional(), supervisorNotes: z.string().max(2000).optional() }).strict(), body);
    const current = await this.db.housekeepingTask.findUnique({ where: { id }, include: { property: { select: { lockboxCode: true } }, booking: { select: { checkOut: true } } } });
    if (!current) throw new NotFoundException('Housekeeping task not found.');
    if (v.assignedToId && !(await this.db.user.findFirst({ where: { id: v.assignedToId, active: true, role: { in: ['HOST', 'ADMIN'] } } }))) throw new ConflictException('Choose an active host or administrator.');
    if (['COMPLETED', 'SUPERVISOR_APPROVED'].includes(v.status) && !current.completionEvidenceKeys.length) throw new ConflictException('Upload completion evidence before marking this task complete.');
    const completesCleaning = current.taskType === 'CLEANING' && ['COMPLETED', 'SUPERVISOR_APPROVED'].includes(v.status) && !['COMPLETED', 'SUPERVISOR_APPROVED'].includes(current.status);
    const row = await this.db.$transaction(async (tx) => {
      await tx.housekeepingTask.update({ where: { id }, data: { ...v, ...(v.status === 'COMPLETED' || v.status === 'SUPERVISOR_APPROVED' ? { completedAt: new Date() } : {}) } });
      if (completesCleaning) {
        let lockboxCode = current.nextLockboxCode;
        if (!lockboxCode) {
          do { lockboxCode = String(randomInt(1000, 10000)); } while (lockboxCode === current.property.lockboxCode);
        }
        await tx.property.update({ where: { id: current.propertyId }, data: { lockboxCode } });
        const checkoutDate = current.booking?.checkOut ?? current.dueAt;
        const nextBooking = checkoutDate ? await tx.booking.findFirst({
          where: { propertyId: current.propertyId, state: { in: ['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED'] }, checkIn: { gte: checkoutDate }, checkedInAt: null },
          orderBy: { checkIn: 'asc' },
          select: { id: true },
        }) : null;
        if (nextBooking) await tx.booking.update({ where: { id: nextBooking.id }, data: { lockboxCode } });
      }
      return tx.housekeepingTask.findUniqueOrThrow({ where: { id }, include: { property: { select: { title: true, lockboxCode: true } } } });
    });
    await this.audit(req, 'HOUSEKEEPING_TASK_UPDATED', id, { status: v.status });
    return { data: row };
  }

  @Get('damage-reports') async damageReports(@Req() req: AuthRequest) {
    this.admin(req);
    return { data: await this.db.damageReport.findMany({ take: 200, orderBy: { createdAt: 'desc' }, include: { property: { select: { title: true, currency: true } }, booking: { select: { id: true } } } }) };
  }

  @Patch('damage-reports/:id') async reviewDamage(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    this.admin(req);
    const id = parse(uuid, rawId), v = parse(z.object({ status: z.enum(['UNDER_REVIEW', 'EVIDENCE_REQUIRED', 'APPROVED', 'REJECTED', 'REPAIR_PENDING', 'REPAIR_IN_PROGRESS', 'RESOLVED', 'CLOSED']), resolutionNotes: z.string().max(2000).optional(), actualRepairCost: z.number().int().min(0).optional() }).strict(), body);
    const row = await this.db.damageReport.update({ where: { id }, data: { ...v, reviewedById: req.user.id, reviewedAt: new Date() } });
    await this.audit(req, 'DAMAGE_REPORT_REVIEWED', id, { status: v.status });
    return { data: row };
  }

  @Get('maintenance-requests') async maintenance(@Req() req: AuthRequest) {
    this.admin(req);
    return { data: await this.db.maintenanceRequest.findMany({ take: 200, orderBy: { createdAt: 'desc' }, include: { property: { select: { title: true, currency: true } } } }) };
  }

  @Post('maintenance-requests') async createMaintenance(@Req() req: AuthRequest, @Body() body: unknown) {
    this.admin(req);
    const v = parse(z.object({ propertyId: uuid, bookingId: uuid.optional(), category: z.enum(['PLUMBING', 'ELECTRICAL', 'AIR_CONDITIONING', 'FURNITURE', 'APPLIANCES', 'PAINTING', 'CLEANING', 'GENERAL']), title: z.string().trim().min(2).max(150), description: z.string().trim().min(3).max(3000), priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'), estimatedCost: z.number().int().min(0).optional() }).strict(), body);
    const property = await this.db.property.findUnique({ where: { id: v.propertyId }, select: { currency: true } });
    if (!property) throw new NotFoundException('Property not found.');
    const row = await this.db.maintenanceRequest.create({ data: { ...v, currency: property.currency, createdById: req.user.id } });
    await this.audit(req, 'MAINTENANCE_REQUEST_CREATED', row.id, { propertyId: v.propertyId });
    return { data: row };
  }

  @Patch('maintenance-requests/:id') async updateMaintenance(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    this.admin(req);
    const id = parse(uuid, rawId), v = parse(z.object({ status: z.enum(['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']), assignedTo: z.string().max(150).optional(), resolutionNotes: z.string().max(2000).optional(), actualCost: z.number().int().min(0).optional() }).strict(), body);
    const row = await this.db.maintenanceRequest.update({ where: { id }, data: { ...v, ...(v.status === 'RESOLVED' || v.status === 'CLOSED' ? { resolvedAt: new Date() } : {}) } });
    await this.audit(req, 'MAINTENANCE_REQUEST_UPDATED', id, { status: v.status });
    return { data: row };
  }
}
