import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Database } from '../../common/db';
import { decryptIntegrationSecret, encryptIntegrationSecret } from './airbnb-calendar.service';

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const STATE_TTL = 10 * 60 * 1000;

function oauthConfig() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) throw new Error('GOOGLE_OAUTH_NOT_CONFIGURED');
  const callback = new URL(redirectUri);
  if (callback.protocol !== 'https:' && callback.hostname !== 'localhost' && callback.hostname !== '127.0.0.1')
    throw new Error('GOOGLE_OAUTH_REDIRECT_URI must use HTTPS.');
  return { clientId, clientSecret, redirectUri };
}
function stateKey() {
  const key = process.env.GOOGLE_OAUTH_STATE_SECRET || process.env.AIRBNB_CALENDAR_ENCRYPTION_KEY;
  if (!key || key.length < 32) throw new Error('Set GOOGLE_OAUTH_STATE_SECRET to a secret of at least 32 characters.');
  return key;
}
function signedState(adminId: string) {
  const payload = Buffer.from(JSON.stringify({ createdAt: Date.now(), nonce: randomBytes(16).toString('base64url'), adminId })).toString('base64url');
  const mac = createHmac('sha256', stateKey()).update(payload).digest('base64url');
  return `${payload}.${mac}`;
}
function verifyState(value: string, adminId: string) {
  const [payload, encodedMac] = value.split('.');
  if (!payload || !encodedMac) throw new BadRequestException('Invalid Google OAuth state.');
  const expected = createHmac('sha256', stateKey()).update(payload).digest();
  let actual: Buffer;
  try { actual = Buffer.from(encodedMac, 'base64url'); } catch { throw new BadRequestException('Invalid Google OAuth state.'); }
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new BadRequestException('Invalid Google OAuth state.');
  const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { createdAt: number; nonce: string; adminId: string };
  if (Date.now() - decoded.createdAt > STATE_TTL || decoded.createdAt > Date.now() + 30_000 || decoded.adminId !== adminId) throw new BadRequestException('Google OAuth state expired or belongs to another admin. Start the connection again.');
}
function decodeBody(data?: string) {
  if (!data) return '';
  return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}
function messageText(payload: any): string {
  const parts = [payload?.mimeType?.startsWith('text/') ? decodeBody(payload.body?.data) : ''];
  for (const part of payload?.parts || []) parts.push(messageText(part));
  return parts.join('\n');
}
function htmlToText(value: string) {
  return value.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"').replace(/[\t\r ]+/g, ' ').replace(/\n\s+/g, '\n').trim();
}
function parseDate(value: string | undefined) {
  if (!value) return null;
  const iso = value.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  let year: number, month: number, day: number;
  if (iso) [year, month, day] = iso.slice(1).map(Number);
  else {
    const monthFirst = value.match(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2}),?\s+(20\d{2})\b/i);
    const dayFirst = value.match(/\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(20\d{2})\b/i);
    const m = monthFirst || dayFirst;
    if (!m) return null;
    const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
    const mon = (monthFirst ? m[1] : m[2]).slice(0, 3).toLowerCase();
    month = months.indexOf(mon) + 1;
    day = Number(monthFirst ? m[2] : m[1]);
    year = Number(monthFirst ? m[3] : m[3]);
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}
export function parseAirbnbReservationEmail(subject: string, rawBody: string) {
  const text = htmlToText(rawBody);
  const source = `${subject}\n${text}`;
  const reference = source.match(/\b(HM[A-Z0-9]{6,}|reservation\s*(?:code|ID|number)\s*[:#]?\s*([A-Z0-9-]{6,}))\b/i);
  const dateLabels = [...text.matchAll(/(?:check[ -]?in|arriv(?:al|e))[^\n\d]{0,35}?((?:20\d{2}-\d{2}-\d{2})|(?:[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+20\d{2})|(?:\d{1,2}\s+[A-Za-z]{3,9}\.?\s+20\d{2}))/gi)];
  const checkIn = parseDate(dateLabels[0]?.[1]);
  const checkoutLabel = text.match(/(?:check[ -]?out|depart(?:ure|s?))[^\n\d]{0,35}?((?:20\d{2}-\d{2}-\d{2})|(?:[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+20\d{2})|(?:\d{1,2}\s+[A-Za-z]{3,9}\.?\s+20\d{2}))/i);
  const checkOut = parseDate(checkoutLabel?.[1]) || parseDate(dateLabels[1]?.[1]);
  const eventType = /cancel(?:led|ed|lation)/i.test(subject) ? 'CANCELLATION' : /chang(?:ed|e to|e request|e confirmation)|(?:updated|modified) reservation|reservation (?:updated|modified)/i.test(subject) ? 'MODIFICATION' : 'RESERVATION';
  const guestName = text.match(/(?:guest|travell?er|reservation for)\s*:?\s*([A-Z][\p{L}' -]{1,60}?)(?:\s+(?:has|booked|is arriving|·|\|)|\n)/iu)?.[1]?.trim() || null;
  const propertyName = text.match(/(?:listing|property|your place)\s*:?\s*([^\n]{3,140})/i)?.[1]?.trim() || null;
  const guestCount = Number(text.match(/\b(\d{1,2})\s+(?:adult|guest|travell?er)s?\b/i)?.[1] || 0) || null;
  const amountMatch = text.match(/(?:total|reservation amount|guest paid|payout|earnings)[^\n£$€]{0,40}([£$€])\s?([\d,.]+)/i);
  const currency = amountMatch?.[1] === '£' ? 'GBP' : amountMatch?.[1] === '€' ? 'EUR' : amountMatch?.[1] === '$' ? 'USD' : null;
  const amount = amountMatch ? Number(amountMatch[2].replace(/,/g, '')) : null;
  return { reservationReference: reference?.[1]?.startsWith('HM') ? reference[1] : reference?.[2] || null, eventType, guestName, propertyName, checkIn, checkOut, guestCount, amount: Number.isFinite(amount) ? amount : null, currency };
}

@Injectable()
export class BookingEmailService {
  constructor(@Inject(Database) private db: Database) {}

  private async cancelReservationClaim(propertyId: string, reservationReference: string, externalEventUid: string, knownDates?: { checkIn: Date | null; checkOut: Date | null }, excludeImportId?: string) {
    const previousImport = await this.db.reservationEmailImport.findFirst({
      where: { propertyId, reservationReference, eventType: { not: 'CANCELLATION' }, ...(excludeImportId ? { id: { not: excludeImportId } } : {}) },
      orderBy: { receivedAt: 'desc' },
      select: { checkIn: true, checkOut: true },
    });
    const checkIn = previousImport?.checkIn || knownDates?.checkIn;
    const checkOut = previousImport?.checkOut || knownDates?.checkOut;
    await this.db.inventoryClaim.updateMany({
      where: {
        propertyId, source: 'AIRBNB', active: true,
        OR: [
          { externalEventUid },
          ...(checkIn && checkOut ? [{ kind: 'EXTERNAL_BOOKING', checkIn, checkOut }] : []),
        ],
      },
      data: { active: false },
    });
  }

  async authorizationUrl(adminId: string) {
    const { clientId, redirectUri } = oauthConfig();
    const url = new URL(GOOGLE_AUTH);
    url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'https://www.googleapis.com/auth/gmail.readonly', access_type: 'offline', prompt: 'consent', state: signedState(adminId) }).toString();
    return url.toString();
  }

  async completeOAuth(code: string, state: string, adminId: string) {
    verifyState(state, adminId);
    const config = oauthConfig();
    const response = await fetch(GOOGLE_TOKEN, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, grant_type: 'authorization_code' }), signal: AbortSignal.timeout(12000) });
    const tokens = await response.json() as { access_token?: string; refresh_token?: string; error?: string };
    if (!response.ok || !tokens.access_token || !tokens.refresh_token) throw new BadRequestException('Google did not grant a refresh token. Reconnect the account and approve Gmail read access.');
    const profileResponse = await fetch(`${GMAIL_API}/profile`, { headers: { authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(10000) });
    const profile = await profileResponse.json() as { emailAddress?: string };
    if (!profileResponse.ok || !profile.emailAddress) throw new BadRequestException('Unable to verify the connected Gmail account.');
    await this.db.bookingEmailAccount.upsert({ where: { email: profile.emailAddress }, create: { email: profile.emailAddress, refreshTokenEncrypted: encryptIntegrationSecret(tokens.refresh_token) }, update: { refreshTokenEncrypted: encryptIntegrationSecret(tokens.refresh_token), lastError: null } });
  }

  async status() {
    const account = await this.db.bookingEmailAccount.findFirst({ orderBy: { connectedAt: 'desc' }, select: { email: true, connectedAt: true, lastSyncAt: true, lastError: true } });
    const counts = await this.db.reservationEmailImport.groupBy({ by: ['status'], _count: true });
    return { account, counts: Object.fromEntries(counts.map((row) => [row.status, row._count])) };
  }

  async imports() {
    return this.db.reservationEmailImport.findMany({ orderBy: { receivedAt: 'desc' }, take: 100, include: { property: { select: { id: true, title: true } } } });
  }

  async disconnect() {
    await this.db.bookingEmailAccount.deleteMany();
    return this.status();
  }

  private async accessToken(refreshToken: string) {
    const config = oauthConfig();
    const response = await fetch(GOOGLE_TOKEN, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }), signal: AbortSignal.timeout(12000) });
    const data = await response.json() as { access_token?: string };
    if (!response.ok || !data.access_token) throw new Error('GMAIL_ACCESS_REFRESH_FAILED');
    return data.access_token;
  }

  async sync(days = 30) {
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw new BadRequestException('Historical import days must be between 1 and 3650.');
    const accounts = await this.db.bookingEmailAccount.findMany();
    const results = [];
    for (const account of accounts) {
      let processed = 0, retrieved = 0, parsedCount = 0, imported = 0, updated = 0, needsReview = 0, failed = 0;
      try {
        const accessToken = await this.accessToken(decryptIntegrationSecret(account.refreshTokenEncrypted));
        const after = Math.floor((Date.now() - days * 86400000) / 1000);
        let pageToken: string | undefined, pages = 0;
        const propertyList = await this.db.property.findMany({ select: { id: true, title: true } });
        do {
          const listUrl = new URL(`${GMAIL_API}/messages`);
          listUrl.search = new URLSearchParams({ q: `after:${after} {from:(airbnb.com) from:(airbnb.ae) from:(airbnb.co.uk)}`, maxResults: '100', ...(pageToken ? { pageToken } : {}) }).toString();
          const listResponse = await fetch(listUrl, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(12000) });
          const list = await listResponse.json() as { messages?: { id: string; threadId: string }[]; nextPageToken?: string };
          if (!listResponse.ok) throw new Error('GMAIL_MESSAGE_LIST_FAILED');
          retrieved += list.messages?.length || 0;
          for (const ref of list.messages || []) {
            if (await this.db.reservationEmailImport.findUnique({ where: { gmailMessageId: ref.id }, select: { id: true } })) continue;
            const messageResponse = await fetch(`${GMAIL_API}/messages/${encodeURIComponent(ref.id)}?format=full`, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(12000) });
            const message = await messageResponse.json() as any;
            if (!messageResponse.ok) { failed++; continue; }
            const headers = new Map<string, string>((message.payload?.headers || []).map((h: any) => [String(h.name).toLowerCase(), String(h.value)]));
            const from = headers.get('from') || '';
            const auth = `${headers.get('authentication-results') || ''} ${headers.get('received-spf') || ''}`.toLowerCase();
            const originVerified = /@[^> ]*airbnb\.(com|ae|co\.uk)\b/i.test(from) && /dkim=pass/.test(auth) && /header\.from=airbnb\.(com|ae|co\.uk)/.test(auth);
            const subject = (headers.get('subject') || 'Airbnb reservation email').slice(0, 300);
            const receivedAt = new Date(Number(message.internalDate || Date.now()));
            const rawBody = messageText(message.payload);
            const parsed = parseAirbnbReservationEmail(subject, rawBody);
            parsedCount++;
            const bodyText = htmlToText(rawBody);
            const previousReservation = parsed.reservationReference
              ? await this.db.reservationEmailImport.findFirst({
                  where: { reservationReference: parsed.reservationReference, originVerified: true, status: 'IMPORTED' },
                  orderBy: { receivedAt: 'desc' },
                  select: { propertyId: true, receivedAt: true, eventType: true },
                })
              : null;
            const property = propertyList.find((item) => bodyText.toLowerCase().includes(item.title.toLowerCase()))
              || propertyList.find((item) => item.id === previousReservation?.propertyId)
              || null;
            const cancellation = parsed.eventType === 'CANCELLATION';
            const complete = !!(originVerified && parsed.reservationReference && property && (cancellation || (parsed.checkIn && parsed.checkOut && parsed.checkOut > parsed.checkIn)));
            const stale = !!previousReservation && previousReservation.receivedAt > receivedAt;
            const row = await this.db.reservationEmailImport.create({ data: {
              accountId: account.id, gmailMessageId: ref.id, threadId: ref.threadId, subject, receivedAt,
              status: stale ? 'IGNORED' : complete ? 'IMPORTED' : 'NEEDS_REVIEW', eventType: parsed.eventType, originVerified,
              reservationReference: parsed.reservationReference, propertyName: parsed.propertyName || property?.title || null,
              propertyId: property?.id || null, guestName: parsed.guestName, checkIn: parsed.checkIn, checkOut: parsed.checkOut,
              guestCount: parsed.guestCount, amount: parsed.amount, currency: parsed.currency,
              error: stale ? 'An older email was retained for history and did not overwrite a newer reservation update.' : !originVerified ? 'Sender authentication could not be verified.' : !property ? 'Property mapping needs review.' : !parsed.reservationReference || (!cancellation && (!parsed.checkIn || !parsed.checkOut)) ? 'Reservation details need review.' : null,
            } });
            if (stale) {
              processed++;
              continue;
            }
            if (complete && property && parsed.reservationReference) {
              const externalEventUid = `${property.id}:airbnb-email:${parsed.reservationReference}`;
              if (cancellation) {
                await this.cancelReservationClaim(property.id, parsed.reservationReference, externalEventUid, { checkIn: parsed.checkIn, checkOut: parsed.checkOut }, row.id);
              } else {
                const matchingClaim = await this.db.inventoryClaim.findFirst({ where: { propertyId: property.id, source: 'AIRBNB', kind: 'EXTERNAL_BOOKING', active: true, externalEventUid: { not: externalEventUid }, checkIn: { lt: parsed.checkOut! }, checkOut: { gt: parsed.checkIn! } }, select: { id: true } });
                if (matchingClaim) {
                  await this.db.inventoryClaim.updateMany({ where: { externalEventUid, propertyId: property.id, source: 'AIRBNB' }, data: { active: false } });
                  processed++;
                  continue;
                }
                await this.db.inventoryClaim.upsert({
                  where: { externalEventUid },
                  create: { propertyId: property.id, checkIn: parsed.checkIn!, checkOut: parsed.checkOut!, kind: 'EXTERNAL_BOOKING', reason: 'Airbnb reservation', source: 'AIRBNB', externalEventUid },
                  update: { checkIn: parsed.checkIn!, checkOut: parsed.checkOut!, kind: 'EXTERNAL_BOOKING', reason: 'Airbnb reservation', source: 'AIRBNB', active: true },
                });
              }
              if (previousReservation) updated++;
              else imported++;
            } else {
              needsReview++;
            }
            processed++;
            void row;
          }
          pageToken = list.nextPageToken;
          pages++;
        } while (pageToken && pages < 20);
        await this.db.bookingEmailAccount.update({ where: { id: account.id }, data: { lastSyncAt: new Date(), lastError: null } });
        results.push({ email: account.email, retrieved, parsed: parsedCount, inserted: imported, updated, needsReview, failed, processed });
      } catch (error) {
        const safe = error instanceof Error && error.message.startsWith('GMAIL_') ? error.message : 'GMAIL_SYNC_FAILED';
        await this.db.bookingEmailAccount.update({ where: { id: account.id }, data: { lastError: safe } });
        results.push({ email: account.email, retrieved, parsed: parsedCount, inserted: imported, updated, needsReview, failed, processed, error: safe });
      }
    }
    return results;
  }

  async reviewImport(id: string, propertyId: string | null, action: 'IMPORT' | 'IGNORE') {
    const item = await this.db.reservationEmailImport.findUnique({ where: { id } });
    if (!item) throw new NotFoundException();
    if (action === 'IGNORE') return this.db.reservationEmailImport.update({ where: { id }, data: { status: 'IGNORED' } });
    const isCancellation = item.eventType === 'CANCELLATION';
    if (!item.originVerified) throw new BadRequestException('This email sender could not be authenticated and must not be imported.');
    if (!item.reservationReference || (!isCancellation && (!item.checkIn || !item.checkOut || item.checkOut <= item.checkIn))) throw new BadRequestException('This email does not contain enough verified reservation dates/reference to import.');
    const property = await this.db.property.findUnique({ where: { id: propertyId || item.propertyId || '' }, select: { id: true } });
    if (!property) throw new BadRequestException('Map the email to an existing property before importing it.');
    const externalEventUid = `${property.id}:airbnb-email:${item.reservationReference}`;
    if (isCancellation) await this.cancelReservationClaim(property.id, item.reservationReference, externalEventUid, { checkIn: item.checkIn, checkOut: item.checkOut }, item.id);
    else {
      const matchingClaim = await this.db.inventoryClaim.findFirst({ where: { propertyId: property.id, source: 'AIRBNB', kind: 'EXTERNAL_BOOKING', active: true, externalEventUid: { not: externalEventUid }, checkIn: { lt: item.checkOut! }, checkOut: { gt: item.checkIn! } }, select: { id: true } });
      if (matchingClaim) await this.db.inventoryClaim.updateMany({ where: { externalEventUid, propertyId: property.id, source: 'AIRBNB' }, data: { active: false } });
      else await this.db.inventoryClaim.upsert({ where: { externalEventUid }, create: { propertyId: property.id, checkIn: item.checkIn!, checkOut: item.checkOut!, kind: 'EXTERNAL_BOOKING', reason: 'Airbnb reservation', source: 'AIRBNB', externalEventUid }, update: { checkIn: item.checkIn!, checkOut: item.checkOut!, kind: 'EXTERNAL_BOOKING', reason: 'Airbnb reservation', source: 'AIRBNB', active: true } });
    }
    return this.db.reservationEmailImport.update({ where: { id }, data: { propertyId: property.id, status: 'IMPORTED', error: null } });
  }
}
