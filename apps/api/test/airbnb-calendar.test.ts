import assert from 'node:assert/strict';
import test from 'node:test';
import { eventsFromIcs } from '../src/modules/admin/airbnb-calendar.service';

const feed = (events: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events}\r\nEND:VCALENDAR\r\n`;

test('imports date-only and TZID event dates without shifting the calendar day', () => {
  const events = eventsFromIcs(feed([
    'BEGIN:VEVENT', 'UID:date-only', 'DTSTART;VALUE=DATE:20261220', 'DTEND;VALUE=DATE:20261224',
    'SUMMARY:Reserved', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:tzid', 'DTSTART;TZID=Africa/Nairobi:20261225T150000', 'DTEND;TZID=Africa/Nairobi:20261227T100000',
    'SUMMARY:Guest', 'END:VEVENT',
  ].join('\r\n')));
  assert.equal(events.length, 2);
  assert.equal(events[0]?.start.toISOString(), '2026-12-20T00:00:00.000Z');
  assert.equal(events[0]?.end.toISOString(), '2026-12-24T00:00:00.000Z');
  assert.equal(events[1]?.start.toISOString(), '2026-12-25T00:00:00.000Z');
});

test('deduplicates repeated event UIDs and ignores cancelled events', () => {
  const events = eventsFromIcs(feed([
    'BEGIN:VEVENT', 'UID:same', 'DTSTART;VALUE=DATE:20261220', 'DTEND;VALUE=DATE:20261222', 'SUMMARY:Reserved', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:same', 'DTSTART;VALUE=DATE:20261220', 'DTEND;VALUE=DATE:20261222', 'SUMMARY:Reserved', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:cancelled', 'DTSTART;VALUE=DATE:20261223', 'DTEND;VALUE=DATE:20261225', 'STATUS:CANCELLED', 'END:VEVENT',
  ].join('\r\n')));
  assert.deepEqual(events.map((event) => event.uid), ['same']);
});

test('rejects incomplete or conflicting feeds before a caller can replace availability', () => {
  assert.throws(() => eventsFromIcs(feed('BEGIN:VEVENT\r\nUID:missing-dates\r\nEND:VEVENT')));
  assert.throws(() => eventsFromIcs(feed([
    'BEGIN:VEVENT', 'UID:same', 'DTSTART;VALUE=DATE:20261220', 'DTEND;VALUE=DATE:20261222', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:same', 'DTSTART;VALUE=DATE:20261223', 'DTEND;VALUE=DATE:20261225', 'END:VEVENT',
  ].join('\r\n'))));
  assert.throws(() => eventsFromIcs('not an ICS document'));
  assert.throws(() => eventsFromIcs(feed([
    'BEGIN:VEVENT', 'UID:impossible-date', 'DTSTART;VALUE=DATE:20260231', 'DTEND;VALUE=DATE:20260302', 'END:VEVENT',
  ].join('\r\n'))));
});
