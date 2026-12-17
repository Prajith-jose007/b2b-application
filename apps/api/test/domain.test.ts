import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localDate, priceStay, stayNights, refundAmount } from '../src/common/domain';
import { listingSchema, registerSchema } from '@rental/validation';
import { ADMIN_PERMISSIONS, adminDomain } from '../src/common/admin-access';
test('date-based stays remain stable across daylight saving transitions', () => {
  assert.equal(stayNights('2027-03-13', '2027-03-15'), 2);
  assert.equal(stayNights('2027-11-06', '2027-11-08'), 2);
  assert.throws(() => stayNights('2027-02-11', '2027-02-10'));
  assert.throws(() => stayNights('2027-02-10', '2027-02-10'));
  assert.throws(() => stayNights('2027-01-01', '2027-05-01'));
});
test('availability uses the property local date', () => {
  const now = new Date('2027-01-01T01:00:00Z');
  assert.equal(localDate('America/Los_Angeles', now), '2026-12-31');
  assert.equal(localDate('Asia/Tokyo', now), '2027-01-01');
});
test('quote sums nightly overrides with integer fees', () => {
  assert.deepEqual(priceStay([10001, 20002], 6500), {
    subtotal: 30003,
    repeatGuestDiscount: 0,
    cleaningFee: 6500,
    serviceFee: 3600,
    tax: 0,
    total: 40103,
  });
});
test('registration rejects short passwords and privilege injection', () => {
  assert.equal(
    registerSchema.safeParse({ name: 'Guest', email: 'me@example.com', password: 'short' }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({
      name: 'Guest',
      email: 'me@example.com',
      password: 'long enough password',
      role: 'ADMIN',
    }).success,
    false,
  );
});
test('initial cancellation policy respects the cutoff', () => {
  assert.equal(refundAmount(10000, new Date('2027-01-03'), new Date('2027-01-01')), 10000);
  assert.equal(refundAmount(10000, new Date('2027-01-03'), new Date('2027-01-02T12:00:00Z')), 0);
});

import { validImageSignature } from '../src/modules/properties/uploads.controller';
test('uploads reject SVG and mismatched image content', () => {
  assert.equal(validImageSignature('image/png', Buffer.from('<svg>script</svg>')), false);
  assert.equal(validImageSignature('image/jpeg', Buffer.from([255, 216, 255, 224])), true);
  assert.equal(
    validImageSignature('image/png', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    true,
  );
  assert.equal(validImageSignature('image/webp', Buffer.from('RIFF0000WEBP')), true);
});

test('authenticator matches RFC 6238 SHA-1 vector and rejects replay and malformed codes', async () => {
  const { base32, authenticatorCode, authenticatorCounter } = await import('../src/common/mfa');
  const secret = base32(Buffer.from('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(authenticatorCode(secret, 1), '287082');
  assert.equal(authenticatorCounter(secret, '287082', -1, 59000), 1);
  assert.equal(authenticatorCounter(secret, '287082', 1, 59000), null);
  assert.equal(authenticatorCounter(secret, 'abc123', -1, 59000), null);
});

test('inspection and housekeeping routes map to their delegated permission domains', () => {
  assert.equal(adminDomain('/api/v1/admin/inspections/dashboard'), 'inspection');
  assert.equal(adminDomain('/api/v1/admin/inspection-attachments/id/download'), 'inspection');
  assert.equal(adminDomain('/api/v1/admin/housekeeping/id'), 'housekeeping');
  assert.equal(adminDomain('/api/v1/admin/damage-reports/id'), 'damage');
  assert.equal(adminDomain('/api/v1/admin/maintenance-requests'), 'maintenance');
  assert.equal(adminDomain('/api/v1/admin/property-inventory'), 'inventory');
  assert(ADMIN_PERMISSIONS.includes('inspection:approve'));
  assert(ADMIN_PERMISSIONS.includes('inspection:export'));
});
