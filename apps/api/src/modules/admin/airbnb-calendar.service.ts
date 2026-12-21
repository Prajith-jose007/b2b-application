import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Injectable, Inject, BadRequestException, NotFoundException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { Database } from '../../common/db';
import { localMediaDirectory } from '../properties/media.controller';

const secretKey = () => {
  let secret = process.env.AIRBNB_CALENDAR_ENCRYPTION_KEY || process.env.ADMIN_MFA_ENCRYPTION_KEY;
  // In local development, reuse the stable key already created for admin MFA so
  // calendar setup works without another secret and survives API restarts.
  if (!secret && process.env.NODE_ENV !== 'production') {
    try {
      secret = readFileSync(resolve(localMediaDirectory, '../admin-mfa.key')).toString('base64');
    } catch {
      // Keep the actionable configuration error below when local MFA is not set up.
    }
  }
  if (!secret || secret.length < 32)
    throw new ServiceUnavailableException('Airbnb calendar settings are unavailable. Configure AIRBNB_CALENDAR_ENCRYPTION_KEY (at least 32 characters) in the API production environment and restart the API.');
  return scryptSync(secret, 'roam-airbnb-calendar-v1', 32);
};
function encryptWithKey(value: string, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}
function decryptWithKey(value: string, key: Buffer) {
  const [iv, tag, payload] = value.split('.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(payload, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
function encrypt(value: string) { return encryptWithKey(value, secretKey()); }
function decrypt(value: string) { return decryptWithKey(value, secretKey()); }
const integrationKey = () => scryptSync(secretKey(), 'roam-integration-secret-v1', 32);
export const encryptIntegrationSecret = (value: string) => encryptWithKey(value, integrationKey());
export const decryptIntegrationSecret = (value: string) => decryptWithKey(value, integrationKey());
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
function assertAirbnbHost(url: URL) {
  const host = url.hostname.toLowerCase();
  const allowed =
    host === 'airbnb.com' ||
    host.endsWith('.airbnb.com') ||
    host === 'airbnb.co.uk' ||
    host.endsWith('.airbnb.co.uk') ||
    host === 'airbnb.ae' ||
    host.endsWith('.airbnb.ae');
  if (url.protocol !== 'https:' || !allowed || url.username || url.password)
    throw new BadRequestException('Use an HTTPS Airbnb listing or calendar URL.');
}
function assertAirbnbFeed(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BadRequestException('Enter a valid Airbnb iCal URL.');
  }
  assertAirbnbHost(url);
  if (!isAirbnbCalendarPath(url.pathname))
    throw new BadRequestException('Use an HTTPS Airbnb calendar export URL ending in .ics.');
  return url;
}
function isAirbnbCalendarPath(pathname: string) {
  // Airbnb exports both listing-ID paths (/ical/123.ics?t=...) and opaque-token
  // paths (/ical/t/<token>.ics). The latter is a valid calendar feed too.
  return /^\/calendar\/ical\/(?:\d+\.ics|t\/[a-z0-9_-]{8,256}\.ics)$/i.test(pathname);
}
type AirbnbSources = { listingUrl: string | null; feedUrl: string | null; hideReviews?: boolean };
function sourceUrl(raw: string): Partial<AirbnbSources> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BadRequestException('Paste a valid Airbnb embed, listing URL, or iCal URL.');
  }
  assertAirbnbHost(url);
  if (isAirbnbCalendarPath(url.pathname)) return { feedUrl: url.href };
  if (/^\/rooms\/\d+\/?$/i.test(url.pathname)) return { listingUrl: url.href };
  throw new BadRequestException('Use an Airbnb room link or calendar export URL.');
}
function parseListingInput(raw: string): Partial<AirbnbSources> {
  const normalized = raw.replace(/&amp;/g, '&').trim();
  const embeddedId = normalized.match(/\bdata-id\s*=\s*["'](\d{5,25})["']/i)?.[1];
  if (embeddedId) {
    const href = normalized.match(/\bhref\s*=\s*["'](https:\/\/[^"']+)["']/i)?.[1];
    let validListing = false;
    try {
      if (href) {
        const url = new URL(href);
        assertAirbnbHost(url);
        validListing = new RegExp(`^/rooms/${embeddedId}/?$`).test(url.pathname);
      }
    } catch { validListing = false; }
    if (!validListing)
      throw new BadRequestException('The embed code must contain an Airbnb listing.');
    const hidden = normalized.match(/\bdata-hide-reviews\s*=\s*["'](true|false)["']/i)?.[1];
    return { listingUrl: `https://www.airbnb.ae/rooms/${embeddedId}`, hideReviews: hidden?.toLowerCase() === 'true' };
  }
  const direct = normalized.match(/https:\/\/[^\s"'<>]+/i)?.[0];
  if (!direct) throw new BadRequestException('Paste an Airbnb embed, listing URL, or iCal URL.');
  const source = sourceUrl(direct.replace(/[),;]+$/, ''));
  if (!source.listingUrl) throw new BadRequestException('Use an Airbnb room link or official listing embed code here.');
  return source;
}
function parseCalendarInput(raw: string) {
  const normalized = raw.replace(/&amp;/g, '&').trim();
  const direct = normalized.match(/https:\/\/[^\s"'<>]+/i)?.[0];
  if (!direct) throw new BadRequestException('Paste a valid Airbnb iCal export URL.');
  const parsed = sourceUrl(direct.replace(/[),;]+$/, ''));
  if (!parsed.feedUrl) throw new BadRequestException('Use an Airbnb calendar export URL ending in .ics.');
  return parsed.feedUrl;
}
function readSources(encrypted: string | null): AirbnbSources {
  if (!encrypted) return { listingUrl: null, feedUrl: null };
  try {
    const value = decrypt(encrypted);
    try {
      const parsed = JSON.parse(value) as Partial<AirbnbSources>;
      if ('listingUrl' in parsed || 'feedUrl' in parsed)
        return { listingUrl: parsed.listingUrl ?? null, feedUrl: parsed.feedUrl ?? null, hideReviews: parsed.hideReviews ?? false };
    } catch {
      // Existing installations encrypted a single iCal URL; keep it readable.
    }
    const source = sourceUrl(value);
    return source.feedUrl
      ? {
          listingUrl: source.feedUrl.match(/\/ical\/(\d+)\.ics/i)
            ? `https://www.airbnb.ae/rooms/${source.feedUrl.match(/\/ical\/(\d+)\.ics/i)?.[1]}`
            : null,
          feedUrl: source.feedUrl,
        }
      : { listingUrl: source.listingUrl ?? null, feedUrl: null };
  } catch {
    return { listingUrl: null, feedUrl: null };
  }
}
function listingIdFromSources(sources: AirbnbSources) {
  return (
    sources.listingUrl?.match(/\/rooms\/(\d+)/i)?.[1] ??
    sources.feedUrl?.match(/\/ical\/(\d+)\.ics/i)?.[1] ??
    null
  );
}
function unfoldIcs(text: string) {
  return text.replace(/\r?\n[ \t]/g, '');
}
function parseDate(value: string) {
  // Inventory is stored as a calendar DATE. Retaining the date portion avoids
  // shifting a reservation by a day when an ICS feed uses TZID/local times.
  const date = value.match(/^(\d{4})(\d{2})(\d{2})(?:T\d{6}Z?)?$/);
  if (!date) return null;
  const parsed = new Date(`${date[1]}-${date[2]}-${date[3]}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== `${date[1]}-${date[2]}-${date[3]}`
    ? null
    : parsed;
}
export function eventsFromIcs(body: string) {
  if (body.length > 2_000_000 || !/BEGIN:VCALENDAR/i.test(body) || !/END:VCALENDAR/i.test(body))
    throw new BadRequestException('Airbnb returned an invalid or oversized iCal feed.');
  const lines = unfoldIcs(body).split(/\r?\n/);
  const events: {
    uid: string;
    start: Date;
    end: Date;
    summary: string | null;
    kind: 'EXTERNAL_BOOKING' | 'BLOCK';
  }[] = [];
  let current: Record<string, string> | null = null;
  let eventCount = 0;
  for (const line of lines) {
    if (/^BEGIN:VEVENT$/i.test(line)) {
      current = {};
      continue;
    }
    if (/^END:VEVENT$/i.test(line)) {
      eventCount++;
      if (current) {
        const uid = current.UID,
          start = current.DTSTART,
          end = current.DTEND;
        if (!uid)
          throw new BadRequestException('Airbnb returned a calendar event without an ID; existing dates were preserved.');
        if (current.STATUS?.toUpperCase() === 'CANCELLED') {
          current = null;
          continue;
        }
        if (!start || !end)
          throw new BadRequestException('Airbnb returned an incomplete calendar event; existing dates were preserved.');
        {
          const startDate = parseDate(start), endDate = parseDate(end);
          if (!startDate || !endDate || endDate <= startDate)
            throw new BadRequestException('Airbnb returned an invalid calendar date; existing dates were preserved.');
          else
            events.push({
              uid,
              start: new Date(
                Date.UTC(
                  startDate.getUTCFullYear(),
                  startDate.getUTCMonth(),
                  startDate.getUTCDate(),
                ),
              ),
              end: new Date(
                Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate()),
              ),
              summary: current.SUMMARY?.trim().slice(0, 120) || null,
              kind: /^(not available|unavailable|blocked)$/i.test(current.SUMMARY?.trim() || '')
                ? 'BLOCK'
                : 'EXTERNAL_BOOKING',
            });
        }
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const match = line.match(/^([A-Z-]+)(?:;[^:]*)?:(.*)$/i);
    if (match) current[match[1].toUpperCase()] = match[2].replace(/\\([,;\\])/g, '$1');
  }
  if (eventCount !== (lines.filter((line) => /^BEGIN:VEVENT$/i.test(line)).length))
    throw new BadRequestException('Airbnb returned a truncated calendar; existing dates were preserved.');
  const byUid = new Map<string, (typeof events)[number]>();
  for (const event of events) {
    const previous = byUid.get(event.uid);
    if (previous && (previous.start.getTime() !== event.start.getTime() || previous.end.getTime() !== event.end.getTime()))
      throw new BadRequestException('Airbnb returned conflicting duplicate event IDs; existing dates were preserved.');
    byUid.set(event.uid, event);
  }
  return [...byUid.values()];
}

async function readLimited(response: Response) {
  const announced = Number(response.headers.get('content-length') || 0);
  if (announced > 2_000_000) throw new BadRequestException('Airbnb calendar feed is too large.');
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2_000_000) {
      await reader.cancel();
      throw new BadRequestException('Airbnb calendar feed is too large.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
function safeSyncError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Calendar sync failed.';
  return message.replace(/https?:\/\/[^\s"'<>]+/gi, '[Airbnb calendar URL]').slice(0, 500);
}
function stamp(date: Date) {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}
function escapeIcsText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}
function foldIcsLine(line: string) {
  const chunks: string[] = [];
  let current = '';
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char, 'utf8');
    if (bytes + size > 75) {
      chunks.push(current);
      current = ` ${char}`;
      bytes = 1 + size;
    } else {
      current += char;
      bytes += size;
    }
  }
  chunks.push(current);
  return chunks.join('\r\n');
}
@Injectable()
export class AirbnbCalendarService {
  constructor(@Inject(Database) private db: Database) {}

  async settings(propertyId: string) {
    const property = await this.db.property.findUnique({
      where: { id: propertyId },
      select: {
        id: true,
        airbnbCalendarUrlEncrypted: true,
        airbnbCalendarExportTokenEncrypted: true,
        airbnbCalendarLastSyncedAt: true,
        airbnbCalendarLastAttemptAt: true,
        airbnbCalendarLastError: true,
        airbnbCalendarSyncLeaseUntil: true,
        airbnbCalendarSyncEnabled: true,
      },
    });
    if (!property) throw new NotFoundException();
    const base = process.env.API_PUBLIC_URL || `http://127.0.0.1:${process.env.PORT || 4000}`;
    const sources = readSources(property.airbnbCalendarUrlEncrypted);
    const syncLogs = await this.db.airbnbCalendarSyncLog.findMany({
      where: { propertyId }, orderBy: { startedAt: 'desc' }, take: 10,
      select: { id: true, status: true, importedCount: true, error: true, startedAt: true, finishedAt: true },
    });
    return {
      connected: !!sources.feedUrl,
      listingId: listingIdFromSources(sources),
      listingUrl: sources.listingUrl,
      hideReviews: sources.hideReviews ?? false,
      importUrlConfigured: !!sources.feedUrl,
      lastSyncedAt: property.airbnbCalendarLastSyncedAt,
      lastAttemptAt: property.airbnbCalendarLastAttemptAt,
      lastError: property.airbnbCalendarLastError,
      autoSyncEnabled: property.airbnbCalendarSyncEnabled,
      syncInProgress: !!property.airbnbCalendarSyncLeaseUntil && property.airbnbCalendarSyncLeaseUntil > new Date(),
      syncIntervalMinutes: 30,
      syncLogs,
      exportUrl: property.airbnbCalendarExportTokenEncrypted
        ? `${base.replace(/\/$/, '')}/api/v1/calendar/airbnb/${decrypt(property.airbnbCalendarExportTokenEncrypted)}.ics`
        : null,
    };
  }

  async publicListingId(propertyId: string) {
    const property = await this.db.property.findUnique({
      where: { id: propertyId },
      select: { airbnbCalendarUrlEncrypted: true },
    });
    if (!property) return null;
    return listingIdFromSources(readSources(property.airbnbCalendarUrlEncrypted));
  }

  hasCalendarFeed(encryptedSources: string | null) {
    return !!readSources(encryptedSources).feedUrl;
  }

  async publicReviewOptions(propertyId: string) {
    const property = await this.db.property.findUnique({ where: { id: propertyId }, select: { airbnbCalendarUrlEncrypted: true } });
    if (!property) return null;
    const sources = readSources(property.airbnbCalendarUrlEncrypted);
    return sources.listingUrl ? { hideReviews: sources.hideReviews ?? false } : null;
  }

  async setAutoSync(propertyId: string, enabled: boolean) {
    const result = await this.db.property.updateMany({ where: { id: propertyId }, data: { airbnbCalendarSyncEnabled: enabled } });
    if (!result.count) throw new NotFoundException();
    return this.settings(propertyId);
  }

  async configure(propertyId: string, rawFeedUrl: string | null | undefined, rawListing: string | null | undefined, autoSyncEnabled?: boolean) {
    const property = await this.db.property.findUnique({
      where: { id: propertyId },
      select: {
        id: true,
        airbnbCalendarUrlEncrypted: true,
        airbnbCalendarExportTokenEncrypted: true,
      },
    });
    if (!property) throw new NotFoundException();
    const importUrl = rawFeedUrl?.trim() || null;
    const listingInput = rawListing?.trim() || null;
    const existing = readSources(property.airbnbCalendarUrlEncrypted);
    let sources: AirbnbSources = existing;
    if (rawFeedUrl !== undefined) sources.feedUrl = importUrl ? parseCalendarInput(importUrl) : null;
    if (rawListing !== undefined) {
      if (!listingInput) { sources.listingUrl = null; sources.hideReviews = false; }
      else Object.assign(sources, parseListingInput(listingInput));
    }
    if (!sources.listingUrl && sources.feedUrl) {
      const id = sources.feedUrl.match(/\/ical\/(\d+)\.ics/i)?.[1];
      if (id) sources.listingUrl = `https://www.airbnb.ae/rooms/${id}`;
    }
    if (importUrl) secretKey();
    const token = property.airbnbCalendarExportTokenEncrypted
      ? decrypt(property.airbnbCalendarExportTokenEncrypted)
      : randomBytes(32).toString('base64url');
    await this.db.property.update({
      where: { id: propertyId },
      data: {
        airbnbCalendarUrlEncrypted: sources.feedUrl || sources.listingUrl ? encrypt(JSON.stringify(sources)) : null,
        airbnbCalendarExportTokenEncrypted: encrypt(token),
        airbnbCalendarExportTokenHash: digest(token),
        ...(autoSyncEnabled === undefined ? {} : { airbnbCalendarSyncEnabled: autoSyncEnabled }),
      },
    });
    return this.settings(propertyId);
  }

  async syncProperty(propertyId: string) {
    const property = await this.db.property.findUnique({
      where: { id: propertyId },
      select: { id: true, airbnbCalendarUrlEncrypted: true },
    });
    if (!property) throw new NotFoundException();
    if (!property.airbnbCalendarUrlEncrypted)
      throw new BadRequestException('Add the Airbnb calendar export URL first.');
    const feedUrl = readSources(property.airbnbCalendarUrlEncrypted).feedUrl;
    if (!feedUrl) throw new BadRequestException('Add the Airbnb calendar export URL first.');
    const startedAt = new Date();
    const lease = await this.db.property.updateMany({
      where: {
        id: propertyId,
        OR: [{ airbnbCalendarSyncLeaseUntil: null }, { airbnbCalendarSyncLeaseUntil: { lt: startedAt } }],
      },
      data: {
        airbnbCalendarSyncLeaseUntil: new Date(startedAt.getTime() + 120_000),
        airbnbCalendarLastAttemptAt: startedAt,
      },
    });
    if (!lease.count) throw new ConflictException('A calendar sync is already running for this property.');
    try {
      const url = assertAirbnbFeed(feedUrl);
      let response: Response | undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          response = await fetch(url, {
            signal: AbortSignal.timeout(15000),
            redirect: 'manual',
            headers: { accept: 'text/calendar,text/plain' },
          });
          if (response.ok || (response.status < 500 && response.status !== 429)) break;
        } catch (error) {
          if (attempt === 2) throw error;
        }
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      }
      if (!response?.ok)
        throw new BadRequestException(`Airbnb calendar feed returned HTTP ${response?.status ?? 'no response'}. Check the exported URL.`);
      const events = eventsFromIcs(await readLimited(response));
      const validUids = events.map((event) => `${propertyId}:${event.uid}`);
      const syncedAt = new Date();
      await this.db.$transaction(async (tx) => {
        await tx.inventoryClaim.updateMany({
          where: {
            propertyId,
            source: 'AIRBNB',
          NOT: { externalEventUid: { contains: ':airbnb-email:' } },
            ...(validUids.length ? { externalEventUid: { notIn: validUids } } : {}),
          },
          data: { active: false },
        });
        for (const event of events) {
          const externalEventUid = `${propertyId}:${event.uid}`;
          if (event.kind === 'EXTERNAL_BOOKING') {
            // Email imports and iCal events can describe the same stay but use
            // different identifiers. Keep one active inventory claim per date range.
            await tx.inventoryClaim.updateMany({
              where: {
                propertyId, source: 'AIRBNB', kind: 'EXTERNAL_BOOKING', active: true,
                externalEventUid: { contains: ':airbnb-email:' },
                checkIn: { lt: event.end }, checkOut: { gt: event.start },
              },
              data: { active: false },
            });
          }
          // Airbnb iCal summaries may contain guest-identifying information.
          // Keep external reservation claims generic because availability data
          // is also returned to the public booking flow.
          const reason = event.kind === 'BLOCK' ? 'Airbnb blocked dates' : 'Airbnb reservation';
          await tx.inventoryClaim.upsert({
            where: { externalEventUid },
            create: {
              propertyId, checkIn: event.start, checkOut: event.end, kind: event.kind,
              reason, source: 'AIRBNB', externalEventUid,
            },
            update: {
              propertyId, bookingId: null, checkIn: event.start, checkOut: event.end,
              kind: event.kind, reason, source: 'AIRBNB', active: true,
            },
          });
        }
        await tx.property.update({
          where: { id: propertyId },
          data: { airbnbCalendarLastSyncedAt: syncedAt, airbnbCalendarLastError: null, airbnbCalendarSyncLeaseUntil: null },
        });
        await tx.airbnbCalendarSyncLog.create({
          data: { propertyId, status: 'SUCCESS', importedCount: events.length, startedAt, finishedAt: syncedAt },
        });
      });
      return { imported: events.length, syncedAt: syncedAt.toISOString() };
    } catch (error) {
      const message = safeSyncError(error);
      await this.db.$transaction([
        this.db.property.update({ where: { id: propertyId }, data: { airbnbCalendarLastError: message, airbnbCalendarSyncLeaseUntil: null } }),
        this.db.airbnbCalendarSyncLog.create({ data: { propertyId, status: 'FAILED', error: message, startedAt, finishedAt: new Date() } }),
      ]);
      throw error;
    }
  }

  async syncConfigured() {
    await this.syncAllConfigured(true);
  }

  async syncAllConfigured(automatic = false) {
    const properties = await this.db.property.findMany({
      where: { airbnbCalendarUrlEncrypted: { not: null }, ...(automatic ? { airbnbCalendarSyncEnabled: true } : {}) },
      select: { id: true, title: true, airbnbCalendarUrlEncrypted: true, airbnbCalendarLastSyncedAt: true },
    });
    return Promise.all(
      properties
        .filter((property) => readSources(property.airbnbCalendarUrlEncrypted).feedUrl)
        .filter((property) => !automatic || !property.airbnbCalendarLastSyncedAt || Date.now() - property.airbnbCalendarLastSyncedAt.getTime() >= 30 * 60 * 1000)
        .map(async (property) => {
          try {
            const result = await this.syncProperty(property.id);
            return { propertyId: property.id, propertyTitle: property.title, ...result };
          } catch (error) {
            console.warn(
              `Airbnb calendar sync failed for ${property.id}:`,
              safeSyncError(error),
            );
            return {
              propertyId: property.id,
              propertyTitle: property.title,
              imported: 0,
              error: safeSyncError(error),
            };
          }
        }),
    );
  }

  async export(token: string) {
    const property = await this.db.property.findFirst({
      where: { airbnbCalendarExportTokenHash: digest(token) },
      select: { id: true, title: true },
    });
    if (!property) throw new NotFoundException();
    const claims = await this.db.inventoryClaim.findMany({
      where: { propertyId: property.id, active: true, source: 'INTERNAL' },
      select: {
        id: true,
        checkIn: true,
        checkOut: true,
        kind: true,
        booking: { select: { state: true } },
      },
    });
    const stays = claims.filter(
      (claim) =>
        claim.kind === 'BLOCK' ||
        (claim.booking && ['CONFIRMED', 'COMPLETED'].includes(claim.booking.state)),
    );
    const events = stays.map((claim) =>
      [
        'BEGIN:VEVENT',
        `UID:roam-${claim.id}@roam`,
        `DTSTAMP:${stamp(new Date())}`,
        `DTSTART;VALUE=DATE:${claim.checkIn.toISOString().slice(0, 10).replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${claim.checkOut.toISOString().slice(0, 10).replace(/-/g, '')}`,
        'SUMMARY:Reserved',
        'END:VEVENT',
      ].join('\r\n'),
    );
    const title = escapeIcsText(property.title);
    return (
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Roam//Airbnb calendar sync//EN',
        'CALSCALE:GREGORIAN',
        `X-WR-CALNAME:${title}`,
        ...events,
        'END:VCALENDAR',
      ].map(foldIcsLine).join('\r\n') + '\r\n'
    );
  }
}
