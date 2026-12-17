import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { config } from 'dotenv';
import { resolve } from 'node:path';
import request from 'supertest';
import Stripe from 'stripe';
import sharp from 'sharp';
import { unlink } from 'node:fs/promises';
import { localMediaDirectory } from '../src/modules/properties/media.controller';
import { resolve as resolvePath } from 'node:path';
import { io } from 'socket.io-client';
import { PayoutsService } from '../src/modules/payouts/payouts.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import type { INestApplication } from '@nestjs/common';
import { Database } from '../src/common/db';
import { Worker } from '../src/common/worker';
import { localDate } from '../src/common/domain';
config({ path: resolve(process.cwd(), '../../.env'), quiet: true });
if (process.env.NODE_ENV === 'production')
  throw new Error('Integration tests refuse production mode.');
if (
  !['localhost', '127.0.0.1', '::1'].includes(
    new URL(process.env.DATABASE_URL || 'http://invalid').hostname,
  )
)
  throw new Error('Use a local disposable PostgreSQL database for integration tests.');
process.env.NODE_ENV = 'test';
process.env.DISABLE_WORKER = 'true';
let app: INestApplication,
  db: Database,
  propertyId: string,
  hostId: string,
  guestId: string,
  otherId: string,
  adminId: string;
const tokens: Record<string, string> = {};
const origin = 'http://localhost:3000';
before(async () => {
  const { createApp } = await import('../src/bootstrap');
  app = await createApp();
  db = app.get(Database);
  await app.listen(0, '127.0.0.1');
  for (const [key, role] of [
    ['host', 'HOST'],
    ['guest', 'GUEST'],
    ['other', 'GUEST'],
    ['admin', 'ADMIN'],
  ] as const) {
    const u = await db.user.create({
      data: {
        name: `Test ${key}`,
        email: `${randomUUID()}@test.local`,
        passwordHash: 'unused-in-session-tests',
        role,
      },
    });
    if (key === 'host') hostId = u.id;
    if (key === 'guest') guestId = u.id;
    if (key === 'other') otherId = u.id;
    if (key === 'admin') adminId = u.id;
    const token = randomUUID();
    const { hash } = await import('../src/common/http');
    await db.session.create({
      data: { userId: u.id, tokenHash: hash(token), expiresAt: new Date(Date.now() + 86400000) },
    });
    tokens[key] = token;
  }
  const p = await db.property.create({
    data: {
      hostId,
      title: 'Integration test cabin',
      description: 'An integration test property isolated from user records.',
      city: 'Testville',
      country: 'United States',
      category: 'Cabins',
      images: ['https://example.com/cabin.jpg'],
      amenities: ['Wifi'],
      nightlyPrice: 10000,
      cleaningFee: 2000,
      guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1,
      latitude: 34,
      longitude: -116,
      timezone: 'America/Los_Angeles',
      status: 'PUBLISHED',
    },
  });
  propertyId = p.id;
});
after(async () => {
  if (!db) return;
  await db.itinerary.deleteMany({ where: { createdById: adminId } });
  const bs = await db.booking.findMany({ where: { propertyId }, select: { id: true } }),
    ids = bs.map((b) => b.id);
  const cs = await db.conversation.findMany({
    where: { bookingId: { in: ids } },
    select: { id: true },
  });
  await db.supportTicket.deleteMany({
    where: { userId: { in: [hostId, guestId, otherId, adminId] } },
  });
  await db.passwordReset.deleteMany({
    where: { userId: { in: [hostId, guestId, otherId, adminId] } },
  });
  const ps = await db.payment.findMany({ where: { bookingId: { in: ids } }, select: { id: true } });
  const payoutRecords = await db.payout.findMany({ where: { bookingId: { in: ids } } });
  await db.ledgerEntry.deleteMany({
    where: { eventKey: { in: payoutRecords.map((p) => `payout:${p.id}`) } },
  });
  await db.payout.deleteMany({ where: { bookingId: { in: ids } } });
  await db.hostAccount.deleteMany({ where: { userId: hostId } });
  await db.nightlyPrice.deleteMany({ where: { propertyId } });
  await db.refund.deleteMany({ where: { paymentId: { in: ps.map((p) => p.id) } } });
  await db.job.deleteMany({
    where: {
      OR: [
        { key: { in: ps.flatMap((p) => [`capture:${p.id}`, `cancel:${p.id}`]) } },
        { key: { startsWith: 'event:evt_test_' } },
      ],
    },
  });
  await db.payment.deleteMany({ where: { bookingId: { in: ids } } });
  await db.providerEvent.deleteMany({ where: { id: { startsWith: 'evt_test_' } } });
  await db.ledgerEntry.deleteMany({ where: { eventKey: { contains: propertyId } } });
  await db.message.deleteMany({ where: { conversationId: { in: cs.map((c) => c.id) } } });
  await db.conversation.deleteMany({ where: { bookingId: { in: ids } } });
  await db.inventoryClaim.deleteMany({ where: { propertyId } });
  await db.idempotencyKey.deleteMany({ where: { resourceId: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: [hostId, guestId, otherId, adminId] } } });
  await db.booking.deleteMany({ where: { propertyId } });
  await db.quote.deleteMany({ where: { propertyId } });
  await db.savedProperty.deleteMany({ where: { propertyId } });
  await db.review.deleteMany({ where: { propertyId } });
  await db.property.deleteMany({ where: { id: propertyId } });
  await db.user.deleteMany({ where: { id: { in: [hostId, guestId, otherId, adminId] } } });
  await app.close();
});
const api = () => request(app.getHttpServer());
const auth = (key = 'guest') => `Bearer ${tokens[key]}`;
async function quote(checkIn: string, checkOut: string, who = 'guest') {
  return api()
    .post('/api/v1/quotes')
    .set('Authorization', auth(who))
    .send({ propertyId, checkIn, checkOut, guests: 2 });
}
async function hold(id: string, key = randomUUID(), who = 'guest') {
  return api()
    .post('/api/v1/booking-holds')
    .set('Authorization', auth(who))
    .set('Idempotency-Key', key)
    .send({ quoteId: id });
}
test('authentication and role boundaries reject anonymous and guest admin access', async () => {
  assert.equal((await api().get('/api/v1/bookings')).status, 401);
  assert.equal((await api().get('/api/v1/admin/users').set('Authorization', auth())).status, 403);
});
test('quotes ignore client prices and enforce capacity', async () => {
  const r = await quote('2027-07-01', '2027-07-03');
  assert.equal(r.status, 201);
  assert.equal(r.body.data.total, 24400);
  assert.equal(
    (
      await api()
        .post('/api/v1/quotes')
        .set('Authorization', auth())
        .send({ propertyId, checkIn: '2027-07-01', checkOut: '2027-07-03', guests: 99, total: 1 })
    ).status,
    400,
  );
});
test('overlapping simultaneous hold attempts yield one winner and replay safely', async () => {
  const [q1, q2] = await Promise.all([
    quote('2027-08-01', '2027-08-04'),
    quote('2027-08-01', '2027-08-04', 'other'),
  ]);
  assert.equal(q1.status, 201);
  assert.equal(q2.status, 201);
  const key1 = randomUUID(),
    key2 = randomUUID();
  const results = await Promise.all([
    hold(q1.body.data.id, key1),
    hold(q2.body.data.id, key2, 'other'),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const winner = results[0].status === 201 ? 0 : 1;
  const replay = await hold(
    winner === 0 ? q1.body.data.id : q2.body.data.id,
    winner === 0 ? key1 : key2,
    winner === 0 ? 'guest' : 'other',
  );
  assert.equal(replay.status, 201);
  assert.equal(replay.body.data.id, results[winner].body.data.id);
  assert.equal(
    await db.inventoryClaim.count({
      where: { propertyId, active: true, checkIn: new Date('2027-08-01') },
    }),
    1,
  );
  const adjacent = await quote('2027-08-04', '2027-08-06');
  assert.equal(adjacent.status, 201);
  assert.equal((await hold(adjacent.body.data.id)).status, 201);
});
test('host blocks use the same exclusion constraint and allow adjacent dates', async () => {
  const conflict = await api()
    .post(`/api/v1/host/properties/${propertyId}/blocks`)
    .set('Authorization', auth('host'))
    .send({ checkIn: '2027-08-02', checkOut: '2027-08-03' });
  assert.equal(conflict.status, 409);
  const ok = await api()
    .post(`/api/v1/host/properties/${propertyId}/blocks`)
    .set('Authorization', auth('host'))
    .send({ checkIn: '2027-08-06', checkOut: '2027-08-08' });
  assert.equal(ok.status, 201);
});
test('expired quotes fail; cancellation releases inventory without confirming payment', async () => {
  const q = await quote('2027-09-01', '2027-09-03');
  await db.quote.update({ where: { id: q.body.data.id }, data: { expiresAt: new Date(0) } });
  assert.equal((await hold(q.body.data.id)).status, 410);
  const fresh = await quote('2027-09-01', '2027-09-03');
  const b = await hold(fresh.body.data.id);
  assert.equal(b.body.data.state, 'PENDING_PAYMENT');
  assert.equal(
    (await api().get(`/api/v1/bookings/${b.body.data.id}`).set('Authorization', auth('other')))
      .status,
    404,
  );
  assert.equal(
    (await api().post(`/api/v1/bookings/${b.body.data.id}/cancel`).set('Authorization', auth()))
      .status,
    201,
  );
  assert.equal(
    await db.inventoryClaim.count({ where: { bookingId: b.body.data.id, active: true } }),
    0,
  );
});
test('conversation membership, message idempotency, and wishlist persistence', async () => {
  const q = await quote('2027-10-01', '2027-10-03'),
    b = await hold(q.body.data.id);
  const conversation = await db.conversation.findUniqueOrThrow({
    where: { bookingId: b.body.data.id },
  });
  const path = `/api/v1/conversations/${conversation.id}/messages`;
  assert.equal((await api().get(path).set('Authorization', auth('other'))).status, 404);
  const body = { body: 'Hello! Looking forward to the stay.', clientMessageId: randomUUID() };
  const a = await api().post(path).set('Authorization', auth()).send(body),
    again = await api().post(path).set('Authorization', auth()).send(body);
  assert.equal(a.status, 201);
  assert.equal(a.body.data.id, again.body.data.id);
  assert.equal(
    (await api().put(`/api/v1/wishlists/${propertyId}`).set('Authorization', auth())).status,
    200,
  );
  const saved = await api().get('/api/v1/wishlists').set('Authorization', auth());
  assert.ok(saved.body.data.some((p: { id: string }) => p.id === propertyId));
});
test('booking welcome, confirmation, private day-before check-in details, checkout review prompt, and cleaning alert work together', async () => {
  const originalProperty = await db.property.findUniqueOrThrow({ where: { id: propertyId } });
  const today = localDate(originalProperty.timezone);
  const tomorrowDate = new Date(`${today}T00:00:00.000Z`);
  tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
  const tomorrow = tomorrowDate.toISOString().slice(0, 10);
  const afterTomorrowDate = new Date(`${tomorrow}T00:00:00.000Z`);
  afterTomorrowDate.setUTCDate(afterTomorrowDate.getUTCDate() + 1);
  const afterTomorrow = afterTomorrowDate.toISOString().slice(0, 10);
  const cleanerAlertTime = new Date(`${tomorrow}T12:00:00.000Z`);
  const envKeys = [
    'EMAIL_PROVIDER_API_KEY',
    'EMAIL_FROM',
    'TWILIO_ACCOUNT_SID',
    'TWILIO_AUTH_TOKEN',
    'TWILIO_WHATSAPP_FROM',
    'TWILIO_WHATSAPP_CONTENT_SID',
    'TWILIO_WHATSAPP_CHECKIN_CONTENT_SID',
  ] as const;
  const savedEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const sent: { url: string; body: string }[] = [];
  try {
    const testPropertyTitle = `Valley Heights Integration ${randomUUID()}`;
    await db.property.update({ where: { id: propertyId }, data: {
      title: testPropertyTitle,
      roomNumber: 'A1507-1',
      area: 'Oloitoktok Road, Lavington, Nairobi',
      wifiNetwork: 'A1507-1',
      wifiPassword: 'TestWifi123',
    } });
    process.env.EMAIL_PROVIDER_API_KEY = 'test-email-key';
    process.env.EMAIL_FROM = 'test@roam.invalid';
    process.env.TWILIO_ACCOUNT_SID = 'AC00000000000000000000000000000000';
    process.env.TWILIO_AUTH_TOKEN = 'test-twilio-token';
    process.env.TWILIO_WHATSAPP_FROM = 'whatsapp:+14155550100';
    process.env.TWILIO_WHATSAPP_CONTENT_SID = 'HX11111111111111111111111111111111';
    process.env.TWILIO_WHATSAPP_CHECKIN_CONTENT_SID = 'HX00000000000000000000000000000000';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), body: String(init?.body || '') });
      return new Response('{}', { status: 201 });
    }) as typeof fetch;

    const q = await quote(tomorrow, afterTomorrow, 'other');
    assert.equal(q.status, 201);
    const created = await hold(q.body.data.id, randomUUID(), 'other');
    assert.equal(created.status, 201);
    assert.equal(created.body.data.lockboxCode, undefined, 'room code must not appear in the booking response');
    const booking = await db.booking.update({
      where: { id: created.body.data.id },
      data: { state: 'CONFIRMED', confirmedAt: new Date(), contactPhone: '+254700000001' },
    });
    assert.match(booking.lockboxCode, /^\d{4}$/);

    const welcomeConversation = await db.conversation.findUniqueOrThrow({ where: { bookingId: booking.id } });
    const welcome = await db.message.findFirstOrThrow({ where: { conversationId: welcomeConversation.id } });
    assert.equal(welcome.senderId, hostId);
    assert.match(welcome.body, /Welcome, Test other!/);
    assert.match(welcome.body, /booking request/i);
    assert.match(welcome.body, /one day before check-in/i);
    assert.doesNotMatch(welcome.body, new RegExp(booking.lockboxCode));
    assert.doesNotMatch(welcome.body, /maps\.google|Oloitoktok|Lavington/i);

    const worker = app.get(Worker);
    const sendBookingConfirmations = Reflect.get(worker, 'sendBookingConfirmations') as () => Promise<void>;
    await sendBookingConfirmations.call(worker);
    const welcomeEmail = sent
      .filter((item) => item.url.includes('api.resend.com'))
      .map((item) => JSON.parse(item.body) as { subject?: string; text?: string })
      .find((item) => item.subject?.includes(testPropertyTitle));
    assert.ok(welcomeEmail, 'new booking should send a welcome email');
    assert.match(welcomeEmail.text || '', /Booking confirmed/);
    assert.doesNotMatch(welcomeEmail.text || '', new RegExp(booking.lockboxCode));
    assert.doesNotMatch(welcomeEmail.text || '', /maps\.google|Oloitoktok|Lavington/i);
    const confirmationMessage = await db.message.findUniqueOrThrow({
      where: { senderId_clientMessageId: { senderId: hostId, clientMessageId: `booking-confirmation:${booking.id}` } },
    });
    assert.match(confirmationMessage.body, /Booking confirmed/);
    assert.doesNotMatch(confirmationMessage.body, new RegExp(booking.lockboxCode));
    const confirmationWhatsApp = sent.find((item) => item.url.includes('api.twilio.com'));
    assert.ok(confirmationWhatsApp, 'new booking should send a WhatsApp confirmation');
    const confirmationVariables = JSON.parse(new URLSearchParams(confirmationWhatsApp.body).get('ContentVariables') || '{}');
    assert.equal(confirmationVariables['1'], 'Test other');
    assert.equal(confirmationVariables['2'], testPropertyTitle);
    assert.ok((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).bookingConfirmationWhatsAppSentAt);

    const sendDayBefore = Reflect.get(worker, 'sendDayBeforeCheckInReminders') as (now?: Date) => Promise<void>;
    await sendDayBefore.call(worker);
    const dayBeforeMessage = await db.message.findFirstOrThrow({
      where: { conversationId: welcomeConversation.id, clientMessageId: `${booking.id}:check-in-reminder` },
    });
    assert.match(dayBeforeMessage.body, /A1507-1/);
    assert.match(dayBeforeMessage.body, new RegExp(booking.lockboxCode));
    assert.match(dayBeforeMessage.body, /TestWifi123/);
    assert.match(dayBeforeMessage.body, /Oloitoktok Road[\s\S]*Lavington[\s\S]*Nairobi/);
    assert.doesNotMatch(dayBeforeMessage.body, /video tour|cancellation policy|equipment instructions/i);
    const whatsappRequest = sent.find((item) =>
      item.url.includes('api.twilio.com') &&
      new URLSearchParams(item.body).get('ContentSid') === process.env.TWILIO_WHATSAPP_CHECKIN_CONTENT_SID,
    );
    assert.ok(whatsappRequest, 'day-before check-in details should be sent to WhatsApp');
    const whatsappForm = new URLSearchParams(whatsappRequest.body);
    const variables = JSON.parse(whatsappForm.get('ContentVariables') || '{}');
    assert.equal(whatsappForm.get('To'), 'whatsapp:+254700000001');
    assert.equal(variables['2'], 'A1507-1');
    assert.match(variables['3'], /Oloitoktok Road/);
    assert.equal(variables['5'], booking.lockboxCode);
    assert.equal(variables['6'], 'A1507-1');
    assert.equal(variables['7'], 'TestWifi123');
    assert.ok((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).dayBeforeCheckInWhatsAppSentAt);

    const scheduleCleaning = Reflect.get(worker, 'scheduleCheckoutCleaningAlerts') as (now?: Date) => Promise<void>;
    await scheduleCleaning.call(worker, cleanerAlertTime);
    const task = await db.housekeepingTask.findUniqueOrThrow({
      where: { bookingId_taskType: { bookingId: booking.id, taskType: 'CLEANING' } },
    });
    assert.match(task.instructions || '', /Guest checks out tomorrow/);
    assert.match(task.instructions || '', /After cleaning, set the lockbox to \d{4} for the next guest/);

    await db.housekeepingTask.update({ where: { id: task.id }, data: { assignedToId: hostId } });
    await scheduleCleaning.call(worker, cleanerAlertTime);
    const cleaningEmail = sent
      .filter((item) => item.url.includes('api.resend.com'))
      .map((item) => JSON.parse(item.body) as { text?: string })
      .find((item) => item.text?.includes('Cleaning is scheduled for tomorrow'));
    assert.ok(cleaningEmail, 'assigned cleaning staff should receive a checkout-eve email alert');
    assert.ok((await db.housekeepingTask.findUniqueOrThrow({ where: { id: task.id } })).staffAlertSentAt);

    const todayDate = new Date(`${today}T00:00:00.000Z`);
    todayDate.setUTCDate(todayDate.getUTCDate() - 1);
    await db.booking.update({ where: { id: booking.id }, data: {
      checkIn: todayDate,
      checkOut: new Date(`${today}T00:00:00.000Z`),
      checkedInAt: new Date(),
    } });
    const checkoutResponse = await api().post(`/api/v1/bookings/${booking.id}/checkout`).set('Authorization', auth('other')).send({});
    assert.equal(checkoutResponse.status, 201);
    const checkoutMessage = await db.message.findUniqueOrThrow({
      where: { senderId_clientMessageId: { senderId: hostId, clientMessageId: `checkout-thanks:${booking.id}` } },
    });
    assert.match(checkoutMessage.body, /Thank you for staying/);
    assert.match(checkoutMessage.body, /leave a review/i);
    const reviewResponse = await api().post(`/api/v1/bookings/${booking.id}/reviews`)
      .set('Authorization', auth('other'))
      .send({ rating: 5, body: 'A lovely stay and an easy checkout.' });
    assert.equal(reviewResponse.status, 201);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key]!;
    }
    await db.property.update({
      where: { id: propertyId },
      data: {
        title: originalProperty.title,
        roomNumber: originalProperty.roomNumber,
        area: originalProperty.area,
        wifiNetwork: originalProperty.wifiNetwork,
        wifiPassword: originalProperty.wifiPassword,
      },
    });
  }
});
test('cookie writes require an allowed origin and admin moderation is audited', async () => {
  assert.equal(
    (await api().post('/api/v1/host/onboarding').set('Cookie', `roam_session=${tokens.guest}`))
      .status,
    403,
  );
  assert.equal(
    (
      await api()
        .post('/api/v1/host/onboarding')
        .set('Cookie', `roam_session=${tokens.guest}`)
        .set('Origin', 'https://evil.example')
    ).status,
    403,
  );
  const review = await api()
    .post(`/api/v1/admin/properties/${propertyId}/review`)
    .set('Authorization', auth('admin'))
    .set('Origin', origin)
    .send({ decision: 'SUSPENDED', note: 'Integration moderation check' });
  assert.equal(review.status, 201);
  assert.equal(
    await db.auditLog.count({ where: { resourceId: propertyId, action: 'LISTING_SUSPENDED' } }),
    1,
  );
});

test('password reset is single use and revokes all sessions', async () => {
  const token = randomUUID() + randomUUID();
  const { hash } = await import('../src/common/http');
  await db.passwordReset.create({
    data: { userId: otherId, tokenHash: hash(token), expiresAt: new Date(Date.now() + 60000) },
  });
  const body = { token, password: 'A new test-only password 239!' };
  assert.equal((await api().post('/api/v1/auth/password-reset/confirm').send(body)).status, 201);
  assert.equal((await api().post('/api/v1/auth/password-reset/confirm').send(body)).status, 400);
  assert.equal(
    (await api().get('/api/v1/auth/me').set('Authorization', auth('other'))).status,
    401,
  );
});
test('support tickets are private and administrator replies persist', async () => {
  const r = await api().post('/api/v1/support/tickets').set('Authorization', auth()).send({
    subject: 'A question about my stay',
    body: 'Could you help me understand the cancellation policy?',
  });
  assert.equal(r.status, 201);
  const reply = await api()
    .patch(`/api/v1/admin/support/tickets/${r.body.data.id}`)
    .set('Authorization', auth('admin'))
    .send({
      state: 'RESOLVED',
      response: 'Your flexible cancellation policy is available on your trip.',
    });
  assert.equal(reply.status, 200);
  const own = await api().get('/api/v1/support/tickets').set('Authorization', auth());
  assert.equal(own.body.data[0].state, 'RESOLVED');
});
test('verified payment events confirm only captured funds and duplicate delivery is idempotent', async () => {
  await db.property.update({ where: { id: propertyId }, data: { status: 'PUBLISHED' } });
  const q = await quote('2028-01-10', '2028-01-12'),
    b = await hold(q.body.data.id);
  assert.equal(b.status, 201);
  const payments = app.get(PaymentsService);
  const saved = Reflect.get(payments, 'stripe');
  const secret = 'whsec_test_not_a_live_credential';
  process.env.PAYMENT_WEBHOOK_SECRET = secret;
  const intent = {
    id: `pi_test_${propertyId}`,
    amount: b.body.data.total,
    currency: 'usd',
    metadata: { bookingId: b.body.data.id },
    status: 'requires_capture',
  };
  const real = new Stripe('sk_test_placeholder');
  Reflect.set(payments, 'stripe', {
    webhooks: real.webhooks,
    paymentIntents: { retrieve: async () => ({ ...intent }) },
  });
  try {
    const eventId = `evt_test_${randomUUID()}`,
      payload = JSON.stringify({
        id: eventId,
        type: 'payment_intent.amount_capturable_updated',
        data: { object: { id: intent.id } },
      });
    assert.equal(
      (
        await api()
          .post('/api/v1/webhooks/payments/stripe')
          .set('stripe-signature', 'invalid')
          .set('Content-Type', 'application/json')
          .send(payload)
      ).status,
      400,
    );
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
    assert.equal(
      (
        await api()
          .post('/api/v1/webhooks/payments/stripe')
          .set('stripe-signature', signature)
          .set('Content-Type', 'application/json')
          .send(payload)
      ).status,
      201,
    );
    assert.equal(
      (await db.booking.findUniqueOrThrow({ where: { id: b.body.data.id } })).state,
      'PENDING_PAYMENT',
    );
    await payments.processEvent(eventId);
    assert.equal(
      (await db.booking.findUniqueOrThrow({ where: { id: b.body.data.id } })).state,
      'PENDING_PAYMENT',
    );
    intent.status = 'succeeded';
    const capturedId = `evt_test_${randomUUID()}`;
    await db.providerEvent.create({
      data: {
        id: capturedId,
        type: 'payment_intent.succeeded',
        payload: {
          id: capturedId,
          type: 'payment_intent.succeeded',
          data: { object: { id: intent.id } },
        },
      },
    });
    await payments.processEvent(capturedId);
    await payments.processEvent(capturedId);
    assert.equal(
      (await db.booking.findUniqueOrThrow({ where: { id: b.body.data.id } })).state,
      'CONFIRMED',
    );
    const entries = await db.ledgerEntry.findMany({ where: { eventKey: `capture:${intent.id}` } });
    assert.equal(entries.length, 2);
    assert.equal(
      entries.reduce((a, r) => a + r.amount, 0),
      0,
    );
    const payment = await db.payment.findUniqueOrThrow({ where: { providerIntentId: intent.id } });
    await db.job.deleteMany({
      where: { OR: [{ key: `capture:${payment.id}` }, { key: `event:${eventId}` }] },
    });
  } finally {
    Reflect.set(payments, 'stripe', saved);
    delete process.env.PAYMENT_WEBHOOK_SECRET;
  }
});

test('Socket.IO checks membership and disconnects a revoked session before publishing', async () => {
  const q = await quote('2027-11-21', '2027-11-23'),
    b = await hold(q.body.data.id);
  const c = await db.conversation.findUniqueOrThrow({ where: { bookingId: b.body.data.id } });
  const token = randomUUID();
  const { hash } = await import('../src/common/http');
  const session = await db.session.create({
    data: { userId: guestId, tokenHash: hash(token), expiresAt: new Date(Date.now() + 60000) },
  });
  const port = (app.getHttpServer().address() as { port: number }).port;
  const socket = io(`http://127.0.0.1:${port}/messages`, {
    path: '/api/socket.io',
    auth: { token },
    transports: ['websocket'],
    autoConnect: false,
  });
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
      socket.connect();
    });
    const joined = await new Promise<{ ok?: boolean }>((resolve) =>
      socket.emit('conversation.join', c.id, resolve),
    );
    assert.equal(joined.ok, true);
    const update = new Promise<{ conversationId: string }>((resolve) =>
      socket.once('message.created', resolve),
    );
    await api()
      .post(`/api/v1/conversations/${c.id}/messages`)
      .set('Authorization', auth('host'))
      .send({ body: 'A live hello from your host.', clientMessageId: randomUUID() });
    assert.equal((await update).conversationId, c.id);
    await db.session.delete({ where: { id: session.id } });
    const disconnected = new Promise<void>((resolve) => socket.once('disconnect', () => resolve()));
    await api()
      .post(`/api/v1/conversations/${c.id}/messages`)
      .set('Authorization', auth('host'))
      .send({ body: 'Revoked sessions must not receive this.', clientMessageId: randomUUID() });
    await disconnected;
  } finally {
    socket.disconnect();
    await db.session.deleteMany({ where: { id: session.id } });
  }
});
test('nightly overrides and minimum stays feed authoritative quote snapshots', async () => {
  const r = await api()
    .put(`/api/v1/host/properties/${propertyId}/nightly-prices`)
    .set('Authorization', auth('host'))
    .send({ night: '2027-07-01', amount: 15000 });
  assert.equal(r.status, 200);
  await db.property.update({ where: { id: propertyId }, data: { minNights: 2 } });
  assert.equal((await quote('2027-07-01', '2027-07-02')).status, 400);
  const q = await quote('2027-07-01', '2027-07-03', 'other');
  assert.equal(q.body.data.subtotal, 25000);
  assert.equal(q.body.data.hostNet, 24300);
  await db.property.update({ where: { id: propertyId }, data: { minNights: 1 } });
});
test('completed stays transfer snapshotted net earnings once and journal both sides', async () => {
  const q = await db.quote.create({
    data: {
      userId: guestId,
      propertyId,
      checkIn: new Date('2025-01-01'),
      checkOut: new Date('2025-01-03'),
      guests: 2,
      nights: 2,
      subtotal: 20000,
      cleaningFee: 2000,
      serviceFee: 2400,
      tax: 0,
      total: 24400,
      hostNet: 19800,
      currency: 'USD',
      expiresAt: new Date(0),
    },
  });
  const b = await db.booking.create({
    data: {
      quoteId: q.id,
      propertyId,
      guestId,
      hostId,
      checkIn: q.checkIn,
      checkOut: q.checkOut,
      guests: 2,
      nights: 2,
      total: q.total,
      hostNet: q.hostNet,
      currency: 'USD',
      state: 'COMPLETED',
    },
  });
  await db.payment.create({
    data: {
      bookingId: b.id,
      providerIntentId: `pi_payout_${propertyId}`,
      amount: b.total,
      currency: 'USD',
      state: 'CAPTURED',
    },
  });
  await db.hostAccount.create({
    data: { userId: hostId, connectedAccountId: `acct_test_${propertyId}` },
  });
  const payout = await db.payout.create({
      data: { bookingId: b.id, amount: b.hostNet, currency: 'USD' },
    }),
    payments = app.get(PaymentsService),
    saved = Reflect.get(payments, 'stripe');
  let calls = 0;
  Reflect.set(payments, 'stripe', {
    accounts: {
      retrieve: async () => ({
        payouts_enabled: true,
        details_submitted: true,
        capabilities: { transfers: 'active' },
      }),
    },
    paymentIntents: { retrieve: async () => ({ latest_charge: 'ch_test' }) },
    charges: { retrieve: async () => ({ disputed: false, refunded: false, amount_refunded: 0 }) },
    transfers: {
      create: async (input: { amount: number }, options: { idempotencyKey: string }) => {
        assert.equal(input.amount, 19800);
        assert.equal(options.idempotencyKey, `payout:${payout.id}`);
        calls++;
        return { id: `tr_test_${propertyId}` };
      },
    },
  });
  try {
    const service = app.get(PayoutsService);
    await service.transfer(payout.id);
    await service.transfer(payout.id);
    assert.equal(calls, 1);
    assert.equal((await db.payout.findUniqueOrThrow({ where: { id: payout.id } })).state, 'PAID');
    const entries = await db.ledgerEntry.findMany({ where: { eventKey: `payout:${payout.id}` } });
    assert.equal(
      entries.reduce((a, e) => a + e.amount, 0),
      0,
    );
    assert.equal(entries.length, 2);
  } finally {
    Reflect.set(payments, 'stripe', saved);
  }
});

test('finance settings affect future quotes without rewriting prior terms', async () => {
  const old = await quote('2027-07-10', '2027-07-12', 'other');
  const original = await api().get('/api/v1/admin/settings').set('Authorization', auth('admin'));
  try {
    assert.equal(
      (
        await api()
          .put('/api/v1/admin/settings')
          .set('Authorization', auth())
          .send({ commissionBps: 500, cancellationHours: 48 })
      ).status,
      403,
    );
    assert.equal(
      (
        await api()
          .put('/api/v1/admin/settings')
          .set('Authorization', auth('admin'))
          .send({ commissionBps: 500, cancellationHours: 48 })
      ).status,
      200,
    );
    const next = await quote('2027-07-13', '2027-07-15', 'other');
    assert.equal(next.body.data.commissionBps, 500);
    assert.equal(next.body.data.cancellationHours, 48);
    const snapshot = await db.quote.findUniqueOrThrow({ where: { id: old.body.data.id } });
    assert.equal(snapshot.commissionBps, original.body.data.commissionBps);
    assert.equal(snapshot.cancellationHours, original.body.data.cancellationHours);
  } finally {
    await api()
      .put('/api/v1/admin/settings')
      .set('Authorization', auth('admin'))
      .send(original.body.data);
    await db.auditLog.deleteMany({
      where: { actorId: adminId, action: 'FINANCE_SETTINGS_UPDATED' },
    });
  }
});

test(
  'Redis/BullMQ dispatch completes a durable database job',
  { skip: !process.env.REDIS_URL, timeout: 15000 },
  async () => {
    const { Worker } = await import('../src/common/worker');
    const worker = app.get(Worker),
      payments = app.get(PaymentsService),
      saved = Reflect.get(payments, 'runJob');
    let processed = 0;
    Reflect.set(payments, 'runJob', async (type: string) => {
      if (type !== 'TEST_RECOVERY') throw new Error('Unexpected test job');
      processed++;
    });
    const job = await db.job.create({
      data: { key: `test:${propertyId}`, type: 'TEST_RECOVERY', payload: {} },
    });
    try {
      process.env.DISABLE_WORKER = 'false';
      worker.onModuleInit();
      await worker.tick();
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        const current = await db.job.findUniqueOrThrow({ where: { id: job.id } });
        if (current.state === 'DONE') break;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal((await db.job.findUniqueOrThrow({ where: { id: job.id } })).state, 'DONE');
      assert.equal(processed, 1);
    } finally {
      await worker.onModuleDestroy();
      process.env.DISABLE_WORKER = 'true';
      Reflect.set(payments, 'runJob', saved);
      await db.job.deleteMany({ where: { id: job.id } });
    }
  },
);

test('approval uses its snapshot and a definitive capture failure releases inventory', async () => {
  await db.property.update({ where: { id: propertyId }, data: { bookingMode: 'APPROVAL' } });
  const q = await quote('2027-12-20', '2027-12-22'),
    b = await hold(q.body.data.id);
  await db.property.update({ where: { id: propertyId }, data: { bookingMode: 'INSTANT' } });
  const payments = app.get(PaymentsService),
    saved = Reflect.get(payments, 'stripe');
  const intent = {
    id: `pi_approval_${propertyId}`,
    amount: b.body.data.total,
    currency: 'usd',
    metadata: { bookingId: b.body.data.id },
    status: 'requires_capture',
  };
  Reflect.set(payments, 'stripe', { paymentIntents: { retrieve: async () => ({ ...intent }) } });
  async function event(type: string) {
    const id = `evt_test_${randomUUID()}`;
    await db.providerEvent.create({
      data: { id, type, payload: { id, type, data: { object: { id: intent.id } } } },
    });
    await payments.processEvent(id);
  }
  try {
    await event('payment_intent.amount_capturable_updated');
    assert.equal(
      (await db.booking.findUniqueOrThrow({ where: { id: b.body.data.id } })).state,
      'PENDING_APPROVAL',
    );
    assert.equal(
      (
        await api()
          .post(`/api/v1/host/bookings/${b.body.data.id}/approve`)
          .set('Authorization', auth())
      ).status,
      403,
    );
    const approval = await api()
      .post(`/api/v1/host/bookings/${b.body.data.id}/approve`)
      .set('Authorization', auth('host'));
    assert.equal(approval.status, 201);
    assert.equal(approval.body.data.state, 'PENDING_PAYMENT');
    intent.status = 'requires_payment_method';
    await event('payment_intent.payment_failed');
    assert.equal(
      (await db.booking.findUniqueOrThrow({ where: { id: b.body.data.id } })).state,
      'FAILED',
    );
    assert.equal(
      await db.inventoryClaim.count({ where: { bookingId: b.body.data.id, active: true } }),
      0,
    );
  } finally {
    Reflect.set(payments, 'stripe', saved);
  }
});

test('administrators create host-owned listings, audit them, and publish through moderation', async () => {
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId } });
  const keys = [
    'title',
    'description',
    'city',
    'country',
    'category',
    'images',
    'amenities',
    'nightlyPrice',
    'cleaningFee',
    'guests',
    'bedrooms',
    'beds',
    'bathrooms',
    'latitude',
    'longitude',
    'timezone',
    'minNights',
    'maxNights',
    'bookingMode',
  ] as const;
  const input = {
    ...Object.fromEntries(keys.map((k) => [k, p[k]])),
    title: 'An administrator-created cabin',
    hostId,
  };
  assert.equal(
    (await api().post('/api/v1/admin/properties').set('Authorization', auth('host')).send(input))
      .status,
    403,
  );
  assert.equal(
    (await api().post('/api/v1/admin/properties').set('Authorization', auth()).send(input)).status,
    403,
  );
  assert.equal(
    (
      await api()
        .post('/api/v1/admin/properties')
        .set('Authorization', auth('admin'))
        .send({ ...input, hostId: guestId })
    ).status,
    409,
  );
  assert.equal(
    (
      await api()
        .post('/api/v1/admin/properties')
        .set('Authorization', auth('admin'))
        .send({ ...input, status: 'PUBLISHED' })
    ).status,
    400,
  );
  const hosts = await api().get('/api/v1/admin/hosts').set('Authorization', auth('admin'));
  assert.ok(hosts.body.data.some((u: { id: string }) => u.id === hostId));
  assert.ok(hosts.body.data.every((u: Record<string, unknown>) => !('passwordHash' in u)));
  const created = await api()
    .post('/api/v1/admin/properties')
    .set('Authorization', auth('admin'))
    .send(input);
  assert.equal(created.status, 201);
  const id = created.body.data.id;
  try {
    assert.equal(created.body.data.hostId, hostId);
    assert.equal(created.body.data.status, 'SUBMITTED');
    assert.equal((await api().get(`/api/v1/properties/${id}`)).status, 404);
    assert.equal(
      await db.auditLog.count({
        where: { resourceId: id, actorId: adminId, action: 'LISTING_CREATED' },
      }),
      1,
    );
    const published = await api()
      .post(`/api/v1/admin/properties/${id}/review`)
      .set('Authorization', auth('admin'))
      .send({ decision: 'PUBLISHED' });
    assert.equal(published.status, 201);
    assert.equal((await api().get(`/api/v1/properties/${id}`)).status, 200);
  } finally {
    await db.auditLog.deleteMany({ where: { resourceId: id } });
    await db.property.delete({ where: { id } });
  }
});

test('admin listing edits preserve ownership, publication, and reservation snapshots', async () => {
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId } });
  const keys = [
    'title',
    'description',
    'city',
    'country',
    'category',
    'images',
    'amenities',
    'nightlyPrice',
    'cleaningFee',
    'guests',
    'bedrooms',
    'beds',
    'bathrooms',
    'latitude',
    'longitude',
    'timezone',
    'minNights',
    'maxNights',
    'bookingMode',
  ] as const;
  const input = { ...Object.fromEntries(keys.map((k) => [k, p[k]])), hostId };
  const path = `/api/v1/admin/properties/${propertyId}`;
  assert.equal((await api().patch(path).send(input)).status, 401);
  assert.equal((await api().patch(path).set('Authorization', auth()).send(input)).status, 403);
  assert.equal(
    (await api().patch(path).set('Authorization', auth('host')).send(input)).status,
    403,
  );
  assert.equal(
    (
      await api()
        .patch(path)
        .set('Authorization', auth('admin'))
        .send({ ...input, hostId: adminId })
    ).status,
    409,
  );
  assert.equal(
    (
      await api()
        .patch(path)
        .set('Authorization', auth('admin'))
        .send({ ...input, guests: 1 })
    ).status,
    409,
  );
  assert.equal(
    (
      await api()
        .patch(path)
        .set('Authorization', auth('admin'))
        .send({ ...input, nightlyPrice: -1 })
    ).status,
    400,
  );
  assert.equal(
    (
      await api()
        .patch(path)
        .set('Authorization', auth('admin'))
        .send({ ...input, status: 'PUBLISHED' })
    ).status,
    400,
  );
  assert.equal(
    (
      await api()
        .patch(`/api/v1/admin/properties/${randomUUID()}`)
        .set('Authorization', auth('admin'))
        .send(input)
    ).status,
    404,
  );
  const reservations = await db.booking.findMany({
    where: { propertyId },
    select: { id: true, total: true, hostNet: true, hostId: true },
    orderBy: { id: 'asc' },
  });
  const updated = await api()
    .patch(path)
    .set('Authorization', auth('admin'))
    .send({ ...input, title: 'A thoughtfully updated cabin', nightlyPrice: 16000 });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.title, 'A thoughtfully updated cabin');
  assert.equal(updated.body.data.nightlyPrice, 16000);
  assert.equal(updated.body.data.hostId, hostId);
  assert.equal(updated.body.data.status, p.status);
  assert.deepEqual(
    await db.booking.findMany({
      where: { propertyId },
      select: { id: true, total: true, hostNet: true, hostId: true },
      orderBy: { id: 'asc' },
    }),
    reservations,
  );
  const audit = await db.auditLog.findFirstOrThrow({
    where: { resourceId: propertyId, actorId: adminId, action: 'LISTING_UPDATED' },
  });
  assert.equal(
    (audit.detail as { before: { nightlyPrice: number } }).before.nightlyPrice,
    p.nightlyPrice,
  );
  assert.equal((audit.detail as { after: { nightlyPrice: number } }).after.nightlyPrice, 16000);
});

test('photo uploads validate files and listing edits persist image additions and removals', async () => {
  const mode = process.env.MEDIA_STORAGE;
  process.env.MEDIA_STORAGE = 'local';
  const urls: string[] = [];
  const original = await db.property.findUniqueOrThrow({ where: { id: propertyId } });
  const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#598264' } })
    .png()
    .toBuffer();
  async function upload(who = 'admin') {
    return api()
      .post('/api/v1/media/images')
      .set('Authorization', auth(who))
      .attach('file', png, { filename: 'photo.png', contentType: 'image/png' });
  }
  try {
    assert.equal(
      (
        await api()
          .post('/api/v1/media/images')
          .attach('file', png, { filename: 'photo.png', contentType: 'image/png' })
      ).status,
      401,
    );
    assert.equal((await upload('guest')).status, 403);
    assert.equal(
      (
        await api()
          .post('/api/v1/media/images')
          .set('Authorization', auth('admin'))
          .attach('file', Buffer.from('<svg>unsafe</svg>'), {
            filename: 'photo.png',
            contentType: 'image/png',
          })
      ).status,
      400,
    );
    assert.equal(
      (
        await api()
          .post('/api/v1/media/images')
          .set('Authorization', auth('admin'))
          .attach('file', png, { filename: 'photo.svg', contentType: 'image/svg+xml' })
      ).status,
      400,
    );
    assert.equal(
      (
        await api()
          .post('/api/v1/media/images')
          .set('Authorization', auth('admin'))
          .attach('file', Buffer.alloc(10 * 1024 * 1024 + 1), {
            filename: 'big.png',
            contentType: 'image/png',
          })
      ).status,
      413,
    );
    for (const who of ['admin', 'host']) {
      const response = await upload(who);
      assert.equal(response.status, 201);
      urls.push(response.body.data.url);
      assert.match(response.body.data.url, /^\/api\/v1\/media\/images\/[a-f0-9-]+\.webp$/);
      const image = await api().get(response.body.data.url);
      assert.equal(image.status, 200);
      assert.match(image.headers['content-type'], /image\/webp/);
      const metadata = await sharp(image.body).metadata();
      assert.equal(metadata.format, 'webp');
      assert.equal(metadata.width, 40);
    }
    assert.deepEqual(
      (await db.property.findUniqueOrThrow({ where: { id: propertyId } })).images,
      original.images,
    );
    const keys = [
      'title',
      'description',
      'city',
      'country',
      'category',
      'amenities',
      'nightlyPrice',
      'cleaningFee',
      'guests',
      'bedrooms',
      'beds',
      'bathrooms',
      'latitude',
      'longitude',
      'timezone',
      'minNights',
      'maxNights',
      'bookingMode',
    ] as const;
    const fields = { ...Object.fromEntries(keys.map((k) => [k, original[k]])), hostId };
    const path = `/api/v1/admin/properties/${propertyId}`;
    assert.equal(
      (
        await api()
          .patch(path)
          .set('Authorization', auth('admin'))
          .send({ ...fields, images: urls })
      ).status,
      200,
    );
    assert.equal(
      (
        await api()
          .patch(path)
          .set('Authorization', auth('admin'))
          .send({ ...fields, images: [urls[1]] })
      ).status,
      200,
    );
    assert.deepEqual((await db.property.findUniqueOrThrow({ where: { id: propertyId } })).images, [
      urls[1],
    ]);
    assert.equal(
      (
        await api()
          .patch(path)
          .set('Authorization', auth('admin'))
          .send({ ...fields, images: [] })
      ).status,
      400,
    );
    assert.equal(
      (
        await api()
          .patch(path)
          .set('Authorization', auth('admin'))
          .send({ ...fields, images: ['/api/v1/admin/users'] })
      ).status,
      400,
    );
    assert.equal((await api().get('/api/v1/media/images/not-a-photo.webp')).status, 404);
  } finally {
    await db.property.update({ where: { id: propertyId }, data: { images: original.images } });
    for (const url of urls) await unlink(resolvePath(localMediaDirectory, url.split('/').at(-1)!));
    if (mode === undefined) delete process.env.MEDIA_STORAGE;
    else process.env.MEDIA_STORAGE = mode;
  }
});

test('UAE locations, room counts, AED quotes, and currency-specific totals persist correctly', async () => {
  const p = await db.property.findUniqueOrThrow({ where: { id: propertyId } });
  const keys = [
    'title',
    'description',
    'category',
    'images',
    'amenities',
    'guests',
    'minNights',
    'maxNights',
    'bookingMode',
  ] as const;
  const input = {
    ...Object.fromEntries(keys.map((k) => [k, p[k]])),
    hostId,
    country: 'United Arab Emirates',
    city: 'Dubai',
    area: 'Dubai Marina',
    currency: 'AED',
    timezone: 'Asia/Dubai',
    latitude: 25.2,
    longitude: 55.27,
    bedrooms: 2,
    beds: 3,
    bathrooms: 2,
    nightlyPrice: 25000,
    cleaningFee: 4000,
  };
  const created = await api()
    .post('/api/v1/admin/properties')
    .set('Authorization', auth('admin'))
    .send(input);
  assert.equal(created.status, 201);
  const id = created.body.data.id;
  try {
    await api()
      .post(`/api/v1/admin/properties/${id}/review`)
      .set('Authorization', auth('admin'))
      .send({ decision: 'PUBLISHED' });
    const search = await api().get(
      '/api/v1/properties?search=Dubai%20Marina&country=UAE&currency=AED&bedrooms=2&beds=3&bathrooms=2',
    );
    assert.equal(search.status, 200);
    assert.ok(search.body.data.some((v: { id: string }) => v.id === id));
    const alias = await api().get('/api/v1/properties?search=UAE');
    assert.ok(alias.body.data.some((v: { id: string }) => v.id === id));
    const excluded = await api().get('/api/v1/properties?country=UAE&beds=4');
    assert.ok(!excluded.body.data.some((v: { id: string }) => v.id === id));
    assert.equal((await api().get('/api/v1/properties?maxPrice=50000')).status, 400);
    const quoted = await api()
      .post('/api/v1/quotes')
      .set('Authorization', auth('other'))
      .send({ propertyId: id, checkIn: '2027-06-11', checkOut: '2027-06-13', guests: 2 });
    assert.equal(quoted.status, 201);
    const q = quoted.body.data;
    assert.equal(q.currency, 'AED');
    assert.equal(q.total, 60000);
    assert.equal(q.hostNet, 48600);
    // Captured-payment fixtures exercise reporting without calling a provider.
    const b = await db.booking.create({
      data: {
        quoteId: q.id,
        propertyId: id,
        guestId,
        hostId,
        checkIn: new Date(q.checkIn),
        checkOut: new Date(q.checkOut),
        guests: 2,
        nights: 2,
        total: q.total,
        hostNet: q.hostNet,
        currency: 'AED',
        state: 'CONFIRMED',
      },
    });
    await db.inventoryClaim.create({
      data: {
        propertyId: id,
        bookingId: b.id,
        checkIn: b.checkIn,
        checkOut: b.checkOut,
        kind: 'BOOKING',
      },
    });
    await db.payment.create({
      data: {
        bookingId: b.id,
        providerIntentId: `pi_aed_test_${id}`,
        amount: b.total,
        currency: 'AED',
        state: 'CAPTURED',
      },
    });
    const earnings = await api().get('/api/v1/host/earnings').set('Authorization', auth('host'));
    assert.equal(
      earnings.body.data.totalsByCurrency.find((v: { currency: string }) => v.currency === 'AED')
        .earnedMinor,
      48600,
    );
    assert.ok(
      earnings.body.data.totalsByCurrency.some((v: { currency: string }) => v.currency === 'USD'),
    );
    const metrics = await api().get('/api/v1/admin/metrics').set('Authorization', auth('admin'));
    assert.ok(
      metrics.body.data.grossVolumes.find((v: { currency: string }) => v.currency === 'AED')
        .amount >= 60000,
    );
    assert.equal(
      (
        await api()
          .patch(`/api/v1/admin/properties/${id}`)
          .set('Authorization', auth('admin'))
          .send({ ...input, currency: 'USD' })
      ).status,
      409,
    );
    const studio = await api()
      .patch(`/api/v1/admin/properties/${id}`)
      .set('Authorization', auth('admin'))
      .send({ ...input, bedrooms: 0 });
    assert.equal(studio.status, 200);
    assert.equal(studio.body.data.bedrooms, 0);
    assert.equal(studio.body.data.beds, 3);
    assert.equal(studio.body.data.bathrooms, 2);
    const studios = await api().get('/api/v1/properties?country=UAE&bedrooms=0');
    assert.ok(studios.body.data.some((v: { id: string }) => v.id === id));
    assert.equal(
      (
        await api()
          .patch(`/api/v1/admin/properties/${id}`)
          .set('Authorization', auth('admin'))
          .send({ ...input, bedrooms: -1 })
      ).status,
      400,
    );
  } finally {
    const ids = (
      await db.booking.findMany({ where: { propertyId: id }, select: { id: true } })
    ).map((b) => b.id);
    await db.payment.deleteMany({ where: { bookingId: { in: ids } } });
    await db.inventoryClaim.deleteMany({ where: { propertyId: id } });
    await db.booking.deleteMany({ where: { propertyId: id } });
    await db.quote.deleteMany({ where: { propertyId: id } });
    await db.auditLog.deleteMany({ where: { resourceId: id } });
    await db.property.delete({ where: { id } });
  }
});

test('admin itineraries protect drafts, private booking plans, and concurrent edits', async () => {
  const input = {
    title: 'Dubai discovery itinerary',
    summary: 'A carefully planned day exploring Dubai landmarks.',
    destination: 'Dubai',
    country: 'United Arab Emirates',
    visibility: 'PUBLIC',
    days: [
      {
        title: 'Explore the city',
        description: '',
        activities: [
          {
            title: 'Visit the museum',
            time: '10:00',
            location: 'Dubai',
            description: '',
            durationMinutes: 90,
          },
        ],
      },
    ],
  };
  assert.equal(
    (await api().post('/api/v1/admin/itineraries').set('Authorization', auth('guest')).send(input))
      .status,
    403,
  );
  const created = await api()
    .post('/api/v1/admin/itineraries')
    .set('Authorization', auth('admin'))
    .send(input);
  assert.equal(created.status, 201);
  const id = created.body.data.id;
  assert.equal((await api().get(`/api/v1/itineraries/${id}`)).status, 404);
  const publish = await api()
    .post(`/api/v1/admin/itineraries/${id}/status`)
    .set('Authorization', auth('admin'))
    .send({ status: 'PUBLISHED', version: 1 });
  assert.equal(publish.status, 201);
  const visible = await api().get(`/api/v1/itineraries/${id}`);
  assert.equal(visible.status, 200);
  assert.equal(visible.body.data.days[0].activities[0].time, '10:00');
  assert.equal(visible.body.data.createdById, undefined);
  assert.equal(
    (
      await api()
        .patch(`/api/v1/admin/itineraries/${id}`)
        .set('Authorization', auth('admin'))
        .send({ ...input, version: 1 })
    ).status,
    409,
  );
  const booking = await db.booking.findFirstOrThrow({ where: { propertyId, guestId } });
  const privateInput = { ...input, visibility: 'BOOKING', bookingId: booking.id };
  assert.equal(
    (
      await api()
        .patch(`/api/v1/admin/itineraries/${id}`)
        .set('Authorization', auth('admin'))
        .send({ ...privateInput, version: 2 })
    ).status,
    409,
  );
  const privatePlan = await api()
    .post('/api/v1/admin/itineraries')
    .set('Authorization', auth('admin'))
    .send(privateInput);
  assert.equal(privatePlan.status, 201);
  const privateId = privatePlan.body.data.id;
  assert.equal(
    (
      await api()
        .post(`/api/v1/admin/itineraries/${privateId}/status`)
        .set('Authorization', auth('admin'))
        .send({ status: 'PUBLISHED', version: 1 })
    ).status,
    201,
  );
  assert.equal((await api().get(`/api/v1/itineraries/${privateId}`)).status, 404);
  assert.equal(
    (
      await api()
        .get(`/api/v1/bookings/${booking.id}/itineraries`)
        .set('Authorization', auth('host'))
    ).status,
    404,
  );
  const guestPlans = await api()
    .get(`/api/v1/bookings/${booking.id}/itineraries`)
    .set('Authorization', auth('guest'));
  assert.equal(guestPlans.status, 200);
  assert.ok(guestPlans.body.data.some((p: { id: string }) => p.id === privateId));
  assert.equal(
    (
      await api()
        .post(`/api/v1/admin/itineraries/${id}/status`)
        .set('Authorization', auth('admin'))
        .send({ status: 'ARCHIVED', version: 2 })
    ).status,
    201,
  );
  assert.equal((await api().get(`/api/v1/itineraries/${id}`)).status, 404);
});

test('admin calendar blocks preserve inventory conflicts and account controls protect administrators', async () => {
  const base = `/api/v1/admin/properties/${propertyId}`;
  const block = await api()
    .post(`${base}/blocks`)
    .set('Authorization', auth('admin'))
    .send({ checkIn: '2029-11-28', checkOut: '2029-11-30', reason: 'Maintenance' });
  assert.equal(block.status, 201);
  assert.equal(
    (
      await api()
        .post(`${base}/blocks`)
        .set('Authorization', auth('admin'))
        .send({ checkIn: '2029-11-29', checkOut: '2029-12-01', reason: 'Overlapping block' })
    ).status,
    409,
  );
  assert.equal(
    (await api().delete(`${base}/blocks/${block.body.data.id}`).set('Authorization', auth('admin')))
      .status,
    200,
  );
  assert.equal(
    (
      await api()
        .put(`${base}/nightly-prices`)
        .set('Authorization', auth('admin'))
        .send({ night: '2029-11-28', amount: 25000 })
    ).status,
    200,
  );
  assert.equal(
    (await api().delete(`${base}/nightly-prices/2029-11-28`).set('Authorization', auth('admin')))
      .status,
    200,
  );
  const me = await db.user.findUniqueOrThrow({ where: { id: adminId } });
  assert.equal(
    (
      await api()
        .patch(`/api/v1/admin/users/${adminId}`)
        .set('Authorization', auth('admin'))
        .send({ name: me.name, email: me.email, role: 'GUEST', active: true })
    ).status,
    409,
  );
  const host = await db.user.findUniqueOrThrow({ where: { id: hostId } });
  assert.equal(
    (
      await api()
        .patch(`/api/v1/admin/users/${hostId}`)
        .set('Authorization', auth('admin'))
        .send({ name: host.name, email: host.email, role: 'GUEST', active: true })
    ).status,
    409,
  );
  assert.equal(
    (await api().get(`${base}/calendar`).set('Authorization', auth('guest'))).status,
    403,
  );
});

test('admin creates and revokes accounts, and payout holds prevent transfer work', async () => {
  const email = `${randomUUID()}@test.local`;
  const created = await api()
    .post('/api/v1/admin/users')
    .set('Authorization', auth('admin'))
    .send({
      name: 'Managed guest',
      email,
      role: 'GUEST',
      active: true,
      password: randomUUID() + randomUUID(),
    });
  assert.equal(created.status, 201);
  const userId = created.body.data.id;
  try {
    assert.equal(created.body.data.passwordHash, undefined);
    const { hash } = await import('../src/common/http');
    const token = randomUUID();
    await db.session.create({
      data: { userId, tokenHash: hash(token), expiresAt: new Date(Date.now() + 60000) },
    });
    assert.equal(
      (
        await api()
          .post(`/api/v1/admin/users/${userId}/revoke-sessions`)
          .set('Authorization', auth('admin'))
      ).status,
      201,
    );
    assert.equal(await db.session.count({ where: { userId } }), 0);
    assert.equal(
      (
        await api()
          .patch(`/api/v1/admin/users/${userId}`)
          .set('Authorization', auth('admin'))
          .send({ name: 'Managed host', email, role: 'HOST', active: true })
      ).status,
      200,
    );
  } finally {
    await db.auditLog.deleteMany({ where: { resourceId: userId } });
    await db.user.delete({ where: { id: userId } });
  }
  const booking = await db.booking.findFirstOrThrow({ where: { propertyId, payout: null } });
  const payout = await db.payout.create({
    data: { bookingId: booking.id, amount: booking.hostNet, currency: booking.currency },
  });
  const payments = app.get(PaymentsService),
    original = Reflect.get(payments, 'stripe');
  Reflect.set(payments, 'stripe', {
    transfers: {
      create: () => {
        throw new Error('Provider must not be called for a paused payout');
      },
    },
  });
  try {
    assert.equal(
      (
        await api()
          .post(`/api/v1/admin/bookings/${booking.id}/payout-hold`)
          .set('Authorization', auth('admin'))
          .send({ paused: true, reason: 'Investigating support case' })
      ).status,
      201,
    );
    await assert.rejects(
      () => app.get(PayoutsService).transfer(payout.id),
      /administrator has placed this payout on hold/,
    );
    assert.equal(
      (
        await api()
          .post(`/api/v1/admin/payouts/${payout.id}/retry`)
          .set('Authorization', auth('admin'))
      ).status,
      409,
    );
    assert.equal(
      (
        await api()
          .post(`/api/v1/admin/bookings/${booking.id}/payout-hold`)
          .set('Authorization', auth('admin'))
          .send({ paused: false, reason: 'Support case resolved' })
      ).status,
      201,
    );
  } finally {
    Reflect.set(payments, 'stripe', original);
    await db.booking.update({
      where: { id: booking.id },
      data: { payoutPaused: false, payoutPauseReason: null },
    });
    await db.payout.delete({ where: { id: payout.id } });
  }
});

test('blueprint agencies use scoped revocable credentials and private document review', async () => {
  const title = `Agency ${randomUUID()}`;
  const input = {
    name: title,
    type: 'TRAVEL_AGENCY',
    contactName: 'Test Partner',
    email: `${randomUUID()}@test.local`,
    country: 'Testland',
    licenseNumber: 'TEST-LICENSE',
    commissionBps: 500,
    apiEnabled: true,
    propertyIds: [propertyId],
  };
  assert.equal(
    (await api().post('/api/v1/admin/agents').set('Authorization', auth('guest')).send(input))
      .status,
    403,
  );
  const created = await api()
    .post('/api/v1/admin/agents')
    .set('Authorization', auth('admin'))
    .send(input);
  assert.equal(created.status, 201);
  const id = created.body.data.id;
  let typeId: string | undefined, documentId: string | undefined, path: string | undefined;
  try {
    assert.equal(
      (
        await api()
          .post(`/api/v1/admin/agents/${id}/api-clients`)
          .set('Authorization', auth('admin'))
          .send({
            name: 'Inventory client',
            scopes: ['properties:read'],
            expiresAt: new Date(Date.now() + 86400000).toISOString(),
          })
      ).status,
      409,
    );
    const approved = await api()
      .post(`/api/v1/admin/agents/${id}/approve`)
      .set('Authorization', auth('admin'))
      .send({ version: 1, reason: 'Business checked' });
    assert.equal(approved.status, 201);
    const issued = await api()
      .post(`/api/v1/admin/agents/${id}/api-clients`)
      .set('Authorization', auth('admin'))
      .send({
        name: 'Inventory client',
        scopes: ['properties:read'],
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
      });
    assert.equal(issued.status, 201);
    const secret = issued.body.data.secret;
    const partner = await api()
      .get('/api/v1/partner/properties')
      .set('Authorization', `Bearer ${secret}`);
    assert.equal(partner.status, 200);
    assert.deepEqual(
      partner.body.data.map((p: { id: string }) => p.id),
      [propertyId],
    );
    assert.equal(
      (
        await api()
          .get(
            `/api/v1/partner/properties/${propertyId}/availability?checkIn=2029-12-01&checkOut=2029-12-02`,
          )
          .set('Authorization', `Bearer ${secret}`)
      ).status,
      403,
    );
    const listed = await api().get('/api/v1/admin/agents').set('Authorization', auth('admin'));
    assert.equal(JSON.stringify(listed.body).includes(secret), false);
    assert.equal(JSON.stringify(listed.body).includes('secretHash'), false);
    const t = await api()
      .post('/api/v1/admin/document-types')
      .set('Authorization', auth('admin'))
      .send({
        name: 'Test agency permit',
        ownerType: 'AGENCY',
        country: 'Testland',
        required: true,
        requiresExpiry: true,
        active: true,
      });
    assert.equal(t.status, 201);
    typeId = t.body.data.id;
    assert.equal(
      (
        await api()
          .post(`/api/v1/admin/agents/${id}/approve`)
          .set('Authorization', auth('admin'))
          .send({ version: 2, reason: 'Recheck compliance' })
      ).status,
      409,
    );
    const upload = await api()
      .post('/api/v1/admin/documents')
      .set('Authorization', auth('admin'))
      .field('typeId', typeId!)
      .field('ownerId', id)
      .field('expiryDate', '2030-01-01')
      .attach('file', Buffer.from('%PDF-1.4\nTest document fixture\n%%EOF'), {
        filename: 'permit.pdf',
        contentType: 'application/pdf',
      });
    assert.equal(upload.status, 201);
    documentId = upload.body.data.id;
    const d = await db.verificationDocument.findUniqueOrThrow({ where: { id: documentId } });
    if (d.storageKey.startsWith('local:')) {
      const { privateDocumentDirectory } =
        await import('../src/modules/control/documents.controller');
      path = resolvePath(privateDocumentDirectory, d.storageKey.slice(6));
    }
    const docs = await api().get('/api/v1/admin/documents').set('Authorization', auth('admin'));
    assert.equal(JSON.stringify(docs.body).includes(d.storageKey), false);
    assert.equal((await api().get(`/api/v1/admin/documents/${documentId}/download`)).status, 401);
    const download = await api()
      .get(`/api/v1/admin/documents/${documentId}/download`)
      .set('Authorization', auth('admin'));
    assert.equal(download.status, 200);
    if (process.env.DOCUMENT_SCANNER !== 'clamdscan')
      assert.equal(
        (
          await api()
            .post(`/api/v1/admin/documents/${documentId}/scan`)
            .set('Authorization', auth('admin'))
            .send({ version: 1 })
        ).status,
        503,
      );
    assert.match(download.headers['content-disposition'], /^attachment/);
    assert.equal(
      (
        await api()
          .post(`/api/v1/admin/documents/${documentId}/approve`)
          .set('Authorization', auth('admin'))
          .send({ version: 1, reason: 'Review complete' })
      ).status,
      409,
    );
    assert.equal(
      (
        await api()
          .post(`/api/v1/admin/documents/${documentId}/reject`)
          .set('Authorization', auth('admin'))
          .send({ version: 1, reason: 'Resubmit a scanned original' })
      ).status,
      201,
    );
    assert.equal(
      (
        await api()
          .patch(`/api/v1/admin/agents/${id}`)
          .set('Authorization', auth('admin'))
          .send({ ...input, version: 1 })
      ).status,
      409,
    );
    assert.equal(
      (
        await api()
          .post(`/api/v1/admin/agents/${id}/status`)
          .set('Authorization', auth('admin'))
          .send({ status: 'SUSPENDED', version: 2, reason: 'Pending updated verification' })
      ).status,
      201,
    );
    assert.equal(
      (await api().get('/api/v1/partner/properties').set('Authorization', `Bearer ${secret}`))
        .status,
      401,
    );
  } finally {
    if (documentId) await db.verificationDocument.deleteMany({ where: { id: documentId } });
    if (typeId) await db.documentType.deleteMany({ where: { id: typeId } });
    if (path) await unlink(path).catch(() => {});
    await db.agency.delete({ where: { id } });
  }
});

test('delegated admins cannot bypass permissions, create super admins or manage integrations', async () => {
  const role = await db.adminRole.create({
    data: {
      name: `Read-only ${randomUUID()}`,
      permissions: [
        'dashboard:read',
        'properties:read',
        'users:read',
        'users:write',
        'bookings:read',
        'reports:read',
      ],
    },
  });
  const user = await db.user.create({
    data: {
      name: 'Delegated test admin',
      email: `${randomUUID()}@test.local`,
      role: 'ADMIN',
      passwordHash: 'unused',
      adminRoleId: role.id,
    },
  });
  const token = randomUUID();
  const { hash } = await import('../src/common/http');
  await db.session.create({
    data: { userId: user.id, tokenHash: hash(token), expiresAt: new Date(Date.now() + 60000) },
  });
  const bearer = `Bearer ${token}`;
  try {
    assert.equal(
      (await api().get('/api/v1/admin/access').set('Authorization', bearer)).status,
      200,
    );
    assert.equal(
      (await api().get('/api/v1/admin/properties').set('Authorization', bearer)).status,
      200,
    );
    assert.equal(
      (await api().get('/api/v1/admin/payments').set('Authorization', bearer)).status,
      403,
    );
    assert.equal((await api().get('/api/v1/admin/roles').set('Authorization', bearer)).status, 403);
    assert.equal(
      (await api().get('/api/v1/admin/providers').set('Authorization', bearer)).status,
      403,
    );
    const dashboard = await api().get('/api/v1/admin/dashboard').set('Authorization', bearer);
    assert.equal(dashboard.status, 200);
    assert.deepEqual(dashboard.body.data.financial, []);
    assert.equal(
      (
        await api()
          .post('/api/v1/admin/users')
          .set('Authorization', bearer)
          .send({
            name: 'Forbidden admin',
            email: `${randomUUID()}@test.local`,
            role: 'ADMIN',
            active: true,
            password: randomUUID(),
          })
      ).status,
      403,
    );
    const booking = await db.booking.findFirstOrThrow({ where: { propertyId } });
    assert.equal(
      (await api().post(`/api/v1/bookings/${booking.id}/cancel`).set('Authorization', bearer))
        .status,
      403,
    );
    assert.equal(
      (await api().post(`/api/v1/admin/bookings/${booking.id}/refund`).set('Authorization', bearer))
        .status,
      403,
    );
    assert.equal(
      (
        await api()
          .put(`/api/v1/admin/roles/${role.id}/permissions`)
          .set('Authorization', auth('admin'))
          .send({ version: 1, permissions: ['properties:read'] })
      ).status,
      200,
    );
    assert.equal(
      (await api().get('/api/v1/admin/properties').set('Authorization', bearer)).status,
      401,
    );
  } finally {
    await db.user.delete({ where: { id: user.id } });
    await db.adminRole.delete({ where: { id: role.id } });
  }
});

test('CMS, dashboard filters, CSV reports and integration activation use persisted state', async () => {
  const slug = `test-${randomUUID()}`;
  let contentId: string | undefined, integrationId: string | undefined;
  try {
    const input = {
      slug,
      kind: 'PAGE',
      title: 'Test travel guide',
      body: 'A persisted guide for testing administrator publication.',
      seoDescription: 'A test page',
      status: 'DRAFT',
    };
    const c = await api()
      .post('/api/v1/admin/content')
      .set('Authorization', auth('admin'))
      .send(input);
    assert.equal(c.status, 201);
    contentId = c.body.data.id;
    assert.equal((await api().get(`/api/v1/content/${slug}`)).status, 404);
    assert.equal(
      (
        await api()
          .patch(`/api/v1/admin/content/${contentId}`)
          .set('Authorization', auth('admin'))
          .send({ ...input, status: 'PUBLISHED', version: 1 })
      ).status,
      200,
    );
    assert.equal((await api().get(`/api/v1/content/${slug}`)).body.data.title, input.title);
    assert.equal(
      (
        await api()
          .patch(`/api/v1/admin/content/${contentId}`)
          .set('Authorization', auth('admin'))
          .send({ ...input, version: 1 })
      ).status,
      409,
    );
    const filtered = await api()
      .get(`/api/v1/admin/dashboard?propertyId=${propertyId}&city=No-such-city`)
      .set('Authorization', auth('admin'));
    assert.equal(filtered.status, 200);
    assert.deepEqual(filtered.body.data.states, {});
    const report = await api()
      .get(`/api/v1/admin/reports/bookings?propertyId=${propertyId}`)
      .set('Authorization', auth('admin'));
    assert.equal(report.status, 200);
    assert.match(report.headers['content-type'], /text\/csv/);
    assert.ok(report.text.includes('total_minor'));
    assert.equal(
      (
        await api().post('/api/v1/admin/integrations').set('Authorization', auth('admin')).send({
          name: 'Unsafe integration',
          provider: 'ARBITRARY',
          environment: 'SANDBOX',
          baseUrl: 'http://localhost',
        })
      ).status,
      400,
    );
    const i = await api()
      .post('/api/v1/admin/integrations')
      .set('Authorization', auth('admin'))
      .send({ name: 'Test connection', provider: 'STRIPE', environment: 'SANDBOX' });
    assert.equal(i.status, 201);
    integrationId = i.body.data.id;
    assert.equal(
      (
        await api()
          .post(`/api/v1/admin/integrations/${integrationId}/activate`)
          .set('Authorization', auth('admin'))
          .send({ version: 1, enabled: true })
      ).status,
      409,
    );
    const catalog = await api().get('/api/v1/admin/providers').set('Authorization', auth('admin'));
    assert.equal(catalog.status, 200);
    assert.ok(
      catalog.body.data.every((p: { references: { name: string; configured: boolean }[] }) =>
        p.references.every((r) => typeof r.configured === 'boolean'),
      ),
    );
  } finally {
    if (contentId) await db.contentEntry.delete({ where: { id: contentId } });
    if (integrationId) await db.integrationInstance.delete({ where: { id: integrationId } });
  }
});

test('admin MFA encrypts enrollment, prevents code replay, and consumes recovery codes once', async () => {
  const password = randomUUID() + randomUUID(),
    email = `${randomUUID()}@test.local`;
  const created = await api()
    .post('/api/v1/admin/users')
    .set('Authorization', auth('admin'))
    .send({ name: 'MFA test admin', email, role: 'ADMIN', active: true, password });
  assert.equal(created.status, 201);
  const id = created.body.data.id;
  const token = randomUUID();
  const { hash } = await import('../src/common/http');
  await db.session.create({
    data: { userId: id, tokenHash: hash(token), expiresAt: new Date(Date.now() + 60000) },
  });
  const bearer = `Bearer ${token}`;
  try {
    const setup = await api()
      .post('/api/v1/auth/mfa/setup')
      .set('Authorization', bearer)
      .send({ password });
    assert.equal(setup.status, 201);
    const secret = setup.body.data.secret;
    const { authenticatorCode } = await import('../src/common/mfa');
    const code = authenticatorCode(secret, Math.floor(Date.now() / 30000));
    const confirm = await api()
      .post('/api/v1/auth/mfa/confirm')
      .set('Authorization', bearer)
      .send({ code });
    assert.equal(confirm.status, 201);
    assert.equal(confirm.body.data.recoveryCodes.length, 10);
    const stored = await db.user.findUniqueOrThrow({ where: { id } });
    assert.notEqual(stored.mfaSecret, secret);
    assert.equal(stored.mfaRecoveryHashes.includes(confirm.body.data.recoveryCodes[0]), false);
    assert.equal((await api().post('/api/v1/auth/login').send({ email, password })).status, 401);
    assert.equal(
      (await api().post('/api/v1/auth/login').send({ email, password, code })).status,
      401,
    );
    const recovery = confirm.body.data.recoveryCodes[0];
    assert.equal(
      (await api().post('/api/v1/auth/login').send({ email, password, code: recovery })).status,
      201,
    );
    assert.equal(
      (await api().post('/api/v1/auth/login').send({ email, password, code: recovery })).status,
      401,
    );
  } finally {
    await db.auditLog.deleteMany({ where: { actorId: id } });
    await db.user.delete({ where: { id } });
  }
});
