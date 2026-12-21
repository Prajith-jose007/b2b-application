import { config } from 'dotenv';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { PrismaClient } from '@prisma/client';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  randomUUID,
} from 'node:crypto';
import { constants, existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd();
config({ path: resolve(root, '.env'), quiet: true });

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in the private environment before continuing.`);
  return value;
}

function integrationKey(secret) {
  if (secret.length < 32) throw new Error('Calendar encryption keys must be at least 32 characters.');
  return scryptSync(secret, 'roam-airbnb-calendar-v1', 32);
}

function decrypt(value, key) {
  const [iv, tag, payload] = value.split('.');
  if (!iv || !tag || !payload) throw new Error('Unsupported encrypted Airbnb calendar setting.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(payload, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

function encrypt(value, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const payload = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${payload.toString('base64url')}`;
}

function parseCalendarSources(encrypted, key) {
  const raw = decrypt(encrypted, key);
  try {
    const value = JSON.parse(raw);
    if ('listingUrl' in value || 'feedUrl' in value) {
      const sources = {
        listingUrl: value.listingUrl || null,
        feedUrl: value.feedUrl || null,
        hideReviews: value.hideReviews ?? false,
      };
      for (const [kind, candidate] of [['listing', sources.listingUrl], ['calendar', sources.feedUrl]]) {
        if (!candidate) continue;
        const url = new URL(candidate);
        if (url.protocol !== 'https:' || !/(^|\.)airbnb\.(ae|com|co\.uk)$/i.test(url.hostname))
          throw new Error(`A local ${kind} mapping is not an HTTPS Airbnb URL.`);
        if (kind === 'listing' && !/^\/rooms\/\d+\/?$/i.test(url.pathname))
          throw new Error('A local listing mapping has an unsupported Airbnb path.');
        if (kind === 'calendar' && !/^\/calendar\/ical\/\d+\.ics$/i.test(url.pathname))
          throw new Error('A local calendar mapping has an unsupported Airbnb path.');
      }
      return sources;
    }
  } catch {
    // Older local records encrypted a single URL rather than a JSON source object.
  }
  const url = new URL(raw);
  if (!/^https:$/.test(url.protocol) || !/(^|\.)airbnb\.(ae|com|co\.uk)$/i.test(url.hostname))
    throw new Error('A local calendar setting is not an HTTPS Airbnb URL.');
  if (/^\/calendar\/ical\/\d+\.ics$/i.test(url.pathname)) {
    const id = url.pathname.match(/\/ical\/(\d+)\.ics/i)?.[1];
    return { listingUrl: id ? `https://www.airbnb.ae/rooms/${id}` : null, feedUrl: url.href, hideReviews: false };
  }
  if (/^\/rooms\/\d+\/?$/i.test(url.pathname))
    return { listingUrl: url.href, feedUrl: null, hideReviews: false };
  throw new Error('A local calendar setting is not an Airbnb listing or iCal URL.');
}

function listingId(sources) {
  return sources.listingUrl?.match(/\/rooms\/(\d+)/i)?.[1]
    ?? sources.feedUrl?.match(/\/ical\/(\d+)\.ics/i)?.[1]
    ?? null;
}

const sourceSecret = process.env.AIRBNB_CALENDAR_ENCRYPTION_KEY
  || process.env.ADMIN_MFA_ENCRYPTION_KEY
  || (existsSync(resolve(root, '.local/admin-mfa.key'))
    ? readFileSync(resolve(root, '.local/admin-mfa.key')).toString('base64')
    : '');
const sourceKey = integrationKey(sourceSecret);
const targetKey = integrationKey(required('PRODUCTION_AIRBNB_CALENDAR_ENCRYPTION_KEY'));
const targetUrl = required('PRODUCTION_DATABASE_URL');
const apply = process.argv.includes('--apply');
const databaseUrl = new URL(targetUrl);
if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol))
  throw new Error('PRODUCTION_DATABASE_URL must use PostgreSQL.');
if (databaseUrl.port === '54329')
  throw new Error('Refusing to import into the local PGlite port 54329.');
const isLocalTunnel = ['localhost', '127.0.0.1', '::1'].includes(databaseUrl.hostname);
if (isLocalTunnel && process.env.PRODUCTION_DATABASE_ALLOW_LOCAL_TUNNEL !== 'true')
  throw new Error('The production database URL points to localhost. For an intentional SSH tunnel, set PRODUCTION_DATABASE_ALLOW_LOCAL_TUNNEL=true (port 54329 remains blocked).');
if (!isLocalTunnel && !['require', 'verify-ca', 'verify-full'].includes(databaseUrl.searchParams.get('sslmode')))
  throw new Error('The production PostgreSQL URL must set sslmode=require (or verify-ca/verify-full).');

const source = await PGlite.create(resolve(root, '.local/pglite'), { extensions: { btree_gist } });
const target = new PrismaClient({ datasources: { db: { url: targetUrl } } });
let s3;

try {
  const sourceRows = await source.query(`
    SELECT p.*, u.email AS "sourceHostEmail"
    FROM "Property" p
    JOIN "User" u ON u.id = p."hostId"
    WHERE p.status <> 'DELETED' AND p."airbnbCalendarUrlEncrypted" IS NOT NULL
    ORDER BY p.title
  `);
  const records = sourceRows.rows.map((row) => {
    const sources = parseCalendarSources(row.airbnbCalendarUrlEncrypted, sourceKey);
    const id = listingId(sources);
    if (!id || !sources.feedUrl) throw new Error(`A mapped local listing is missing an Airbnb iCal URL: ${row.title}`);
    return { row, sources, airbnbId: id };
  });
  if (!records.length) throw new Error('No Airbnb-mapped listings were found in the local database.');
  if (new Set(records.map(({ airbnbId }) => airbnbId)).size !== records.length)
    throw new Error('The local database has duplicate Airbnb listing mappings; resolve them before import.');

  const targetColumns = await target.property.findFirst({ select: { id: true, blockFloorDoor: true } });
  void targetColumns;
  const current = await target.property.findMany({
    select: { id: true, hostId: true, airbnbCalendarUrlEncrypted: true, airbnbCalendarExportTokenEncrypted: true, airbnbCalendarExportTokenHash: true },
  });
  const targetByAirbnbId = new Map();
  for (const property of current) {
    if (!property.airbnbCalendarUrlEncrypted) continue;
    try {
      const id = listingId(parseCalendarSources(property.airbnbCalendarUrlEncrypted, targetKey));
      if (!id) continue;
      if (targetByAirbnbId.has(id)) throw new Error(`Production has multiple listings mapped to Airbnb listing ${id}; resolve the duplicate before import.`);
      targetByAirbnbId.set(id, property);
    } catch (error) {
      if (error.message.includes('multiple listings mapped')) throw error;
      throw new Error('Could not read an existing production calendar mapping with the configured target key. Check PRODUCTION_AIRBNB_CALENDAR_ENCRYPTION_KEY; no listing changes were made.');
    }
  }

  const mappedHosts = new Map();
  for (const { row } of records) {
    if (mappedHosts.has(row.sourceHostEmail)) continue;
    const host = await target.user.findUnique({ where: { email: row.sourceHostEmail }, select: { id: true, role: true, active: true } });
    if (!host || host.role !== 'HOST' || !host.active)
      throw new Error('A source listing owner has no matching active HOST account in production. Create/map that host account first; no listing changes were made.');
    mappedHosts.set(row.sourceHostEmail, host.id);
  }

  const imagePlan = new Map();
  const localImagePattern = /^\/api\/v1\/media\/images\/([0-9a-f-]{36}\.webp)$/i;
  for (const { row } of records) {
    for (const url of row.images || []) {
      const match = url.match(localImagePattern);
      if (!match || imagePlan.has(match[1])) continue;
      const path = resolve(root, '.local/media', match[1]);
      if (!existsSync(path)) throw new Error(`A local listing image is missing: ${match[1]}. No listing changes were made.`);
      imagePlan.set(match[1], path);
    }
  }
  const publicBase = imagePlan.size ? process.env.PRODUCTION_S3_PUBLIC_BASE_URL?.trim().replace(/\/$/, '') : '';
  const targetMediaStorage = process.env.PRODUCTION_MEDIA_STORAGE || 's3';
  if (imagePlan.size && !['s3', 'local'].includes(targetMediaStorage))
    throw new Error('Set PRODUCTION_MEDIA_STORAGE to s3 or local when importing local photos.');
  if (targetMediaStorage === 's3' && publicBase && !publicBase.startsWith('https://')) throw new Error('PRODUCTION_S3_PUBLIC_BASE_URL must use HTTPS.');
  const targetLocalMedia = targetMediaStorage === 'local' && imagePlan.size
    ? resolve(required('PRODUCTION_LOCAL_MEDIA_DIRECTORY'))
    : null;
  if (apply && imagePlan.size && targetMediaStorage === 's3') {
    const region = required('PRODUCTION_S3_REGION');
    required('PRODUCTION_S3_BUCKET');
    required('PRODUCTION_S3_PUBLIC_BASE_URL');
    s3 = new S3Client({
      region,
      ...(process.env.PRODUCTION_S3_ENDPOINT ? { endpoint: process.env.PRODUCTION_S3_ENDPOINT, forcePathStyle: true } : {}),
      credentials: {
        accessKeyId: required('PRODUCTION_S3_ACCESS_KEY_ID'),
        secretAccessKey: required('PRODUCTION_S3_SECRET_ACCESS_KEY'),
      },
    });
  }

  const plan = records.map(({ row, airbnbId }) => ({
    airbnbListingId: airbnbId,
    title: row.title,
    action: targetByAirbnbId.has(airbnbId) ? 'update existing mapping' : 'create listing',
  }));
  console.log(JSON.stringify({
    mode: apply ? 'APPLY' : 'DRY RUN',
    sourceListings: records.length,
    localImagesToUpload: imagePlan.size,
    targetMediaStorage: imagePlan.size ? targetMediaStorage : undefined,
    imageStorageReady: !imagePlan.size || (targetMediaStorage === 'local' ? !!targetLocalMedia : !!publicBase),
    mappings: plan,
    message: apply ? undefined : 'No production data was changed. Add --apply to perform this idempotent import.',
  }, null, 2));
  if (!apply) process.exitCode = 0;
  else {
    const imageUrls = new Map();
    if (targetMediaStorage === 'local' && imagePlan.size) await mkdir(targetLocalMedia, { recursive: true });
    for (const [filename, path] of imagePlan) {
      if (targetMediaStorage === 'local') {
        const targetPath = resolve(targetLocalMedia, filename);
        if (existsSync(targetPath)) {
          const existingHash = createHash('sha256').update(readFileSync(targetPath)).digest('hex');
          const sourceHash = createHash('sha256').update(readFileSync(path)).digest('hex');
          if (existingHash !== sourceHash)
            throw new Error(`Production already has a different photo with ID ${filename}; no listing changes were committed.`);
        } else await copyFile(path, targetPath, constants.COPYFILE_EXCL);
        imageUrls.set(filename, `/api/v1/media/images/${filename}`);
        continue;
      }
      const bytes = readFileSync(path);
      const suffix = randomUUID();
      // The production listing owner is represented in the object key to match the app's media layout.
      const owner = records.find(({ row }) => (row.images || []).some((url) => url.endsWith(`/${filename}`)));
      if (!owner) throw new Error(`Could not map local image ${filename} to its listing.`);
      const hostId = mappedHosts.get(owner.row.sourceHostEmail);
      const key = `listing-photos/${hostId}/${suffix}.webp`;
      await s3.send(new PutObjectCommand({
        Bucket: process.env.PRODUCTION_S3_BUCKET,
        Key: key,
        Body: bytes,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      }));
      imageUrls.set(filename, `${publicBase}/${key}`);
    }
    const replaceLocalImages = (value) => {
      if (typeof value === 'string') {
        const match = value.match(localImagePattern);
        return match ? imageUrls.get(match[1]) : value;
      }
      if (Array.isArray(value)) return value.map(replaceLocalImages);
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceLocalImages(item)]));
      return value;
    };
    const writes = records.map(({ row, sources, airbnbId }) => {
      const existing = targetByAirbnbId.get(airbnbId);
      const id = existing?.id || randomUUID();
      const hostId = mappedHosts.get(row.sourceHostEmail);
      const exportToken = existing?.airbnbCalendarExportTokenEncrypted && existing?.airbnbCalendarExportTokenHash
        ? null
        : randomBytes(32).toString('base64url');
      const values = {
        id, hostId, title: row.title, description: row.description, city: row.city,
        area: row.area, roomNumber: row.roomNumber, blockFloorDoor: row.blockFloorDoor,
        country: row.country, buildingType: row.buildingType, category: row.category,
        images: replaceLocalImages(row.images), imageSections: replaceLocalImages(row.imageSections),
        checkInVideoUrl: row.checkInVideoUrl, equipmentGuide: row.equipmentGuide,
        wifiNetwork: row.wifiNetwork, wifiPassword: row.wifiPassword, lockboxCode: row.lockboxCode,
        guestRules: row.guestRules, amenities: row.amenities, nightlyPrice: row.nightlyPrice,
        cleaningFee: row.cleaningFee, currency: row.currency, guests: row.guests,
        bedrooms: row.bedrooms, beds: row.beds, bathrooms: row.bathrooms,
        latitude: row.latitude, longitude: row.longitude, timezone: row.timezone,
        bookingMode: row.bookingMode, minNights: row.minNights, maxNights: row.maxNights,
        shortTermCancellationPolicy: row.shortTermCancellationPolicy,
        longTermCancellationPolicy: row.longTermCancellationPolicy,
        nonRefundableOptionEnabled: row.nonRefundableOptionEnabled,
        nonRefundableDiscountBps: row.nonRefundableDiscountBps, status: row.status,
        moderationNote: row.moderationNote,
        airbnbCalendarUrlEncrypted: encrypt(JSON.stringify(sources), targetKey),
        airbnbCalendarSyncEnabled: row.airbnbCalendarSyncEnabled,
        airbnbCalendarLastSyncedAt: null, airbnbCalendarLastAttemptAt: null,
        airbnbCalendarLastError: null, airbnbCalendarSyncLeaseUntil: null,
        ...(exportToken ? {
          airbnbCalendarExportTokenEncrypted: encrypt(exportToken, targetKey),
          airbnbCalendarExportTokenHash: createHash('sha256').update(exportToken).digest('hex'),
        } : {}),
      };
      return { id, existing: !!existing, values };
    });
    await target.$transaction(async (tx) => {
      for (const { id, existing, values } of writes) {
        if (existing) {
          const { id: _id, ...data } = values;
          await tx.property.update({ where: { id }, data });
        } else await tx.property.create({ data: values });
      }
    });
    const created = writes.filter((write) => !write.existing).length;
    const updated = writes.length - created;
    console.log(JSON.stringify({ imported: records.length, created, updated, imagesUploaded: imagePlan.size, calendarsReadyForSync: records.length }));
  }
} finally {
  await s3?.destroy();
  await target.$disconnect();
  await source.close();
}
