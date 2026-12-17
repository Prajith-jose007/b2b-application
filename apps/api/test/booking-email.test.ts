import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAirbnbReservationEmail } from '../src/modules/admin/booking-email.service';

test('parses a confirmation email with an Airbnb reference and UK-formatted dates', () => {
  const parsed = parseAirbnbReservationEmail(
    'Reservation confirmed: HMABCDEF123',
    [
      '<p>Listing: Allure Demo</p>',
      '<p>Guest: Jane Doe</p>',
      '<p>Check-in: December 20, 2026</p>',
      '<p>Check-out: December 23, 2026</p>',
      '<p>2 guests</p>',
      '<p>Total: £123.45</p>',
    ].join(''),
  );
  assert.equal(parsed.reservationReference, 'HMABCDEF123');
  assert.equal(parsed.guestName, 'Jane Doe');
  assert.equal(parsed.propertyName, 'Allure Demo');
  assert.equal(parsed.checkIn?.toISOString(), '2026-12-20T00:00:00.000Z');
  assert.equal(parsed.checkOut?.toISOString(), '2026-12-23T00:00:00.000Z');
  assert.equal(parsed.guestCount, 2);
  assert.equal(parsed.amount, 123.45);
  assert.equal(parsed.currency, 'GBP');
  assert.equal(parsed.eventType, 'RESERVATION');
});

test('parses ISO dates and classifies reservation changes and cancellations', () => {
  const changed = parseAirbnbReservationEmail(
    'Reservation updated - reservation code: ABCD123456',
    'Check-in: 2026-12-20\nCheck-out: 2026-12-24',
  );
  assert.equal(changed.reservationReference, 'ABCD123456');
  assert.equal(changed.eventType, 'MODIFICATION');
  assert.equal(changed.checkIn?.toISOString(), '2026-12-20T00:00:00.000Z');
  assert.equal(changed.checkOut?.toISOString(), '2026-12-24T00:00:00.000Z');

  const cancelled = parseAirbnbReservationEmail('Reservation cancelled: HMABCDEF123', '');
  assert.equal(cancelled.reservationReference, 'HMABCDEF123');
  assert.equal(cancelled.eventType, 'CANCELLATION');
});

test('leaves unknown and malformed reservation details incomplete for manual review', () => {
  const parsed = parseAirbnbReservationEmail('A message from Airbnb', 'Check-in: 2026-02-31');
  assert.equal(parsed.reservationReference, null);
  assert.equal(parsed.checkIn, null);
  assert.equal(parsed.checkOut, null);
  assert.equal(parsed.guestCount, null);
});
