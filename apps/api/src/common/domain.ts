import { BadRequestException } from '@nestjs/common';
export const DAY = 86_400_000;
export function stayNights(checkIn: string | Date, checkOut: string | Date) {
  const start = new Date(checkIn),
    end = new Date(checkOut);
  const nights = (end.getTime() - start.getTime()) / DAY;
  if (!Number.isInteger(nights) || nights < 1 || nights > 90)
    throw new BadRequestException('Stays must be between 1 and 90 nights.');
  return nights;
}
export function localDate(timezone: string, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
export function hideGuestGuide<T extends {
  checkInVideoUrl: string | null;
  equipmentGuide: string;
  wifiNetwork: string;
  wifiPassword: string;
  lockboxCode: string;
  guestRules: string;
  roomNumber: string;
  airbnbCalendarUrlEncrypted?: string | null;
  airbnbCalendarExportTokenHash?: string | null;
  airbnbCalendarExportTokenEncrypted?: string | null;
  airbnbCalendarLastSyncedAt?: Date | null;
  airbnbCalendarLastAttemptAt?: Date | null;
  airbnbCalendarLastError?: string | null;
  airbnbCalendarSyncLeaseUntil?: Date | null;
  airbnbCalendarSyncEnabled?: boolean;
}>(property: T) {
  const {
    checkInVideoUrl,
    equipmentGuide,
    wifiNetwork,
    wifiPassword,
    lockboxCode,
    roomNumber,
    airbnbCalendarUrlEncrypted,
    airbnbCalendarExportTokenHash,
    airbnbCalendarExportTokenEncrypted,
    airbnbCalendarLastSyncedAt,
    airbnbCalendarLastAttemptAt,
    airbnbCalendarLastError,
    airbnbCalendarSyncLeaseUntil,
    airbnbCalendarSyncEnabled,
    ...safe
  } = property;
  return safe;
}
export function priceStay(rates: number[], cleaningFee: number, discountBps = 0) {
  const subtotal = rates.reduce((a, b) => a + b, 0);
  const repeatGuestDiscount = Math.floor((subtotal * discountBps) / 10000);
  const discountedSubtotal = subtotal - repeatGuestDiscount;
  const serviceFee = Math.round(discountedSubtotal * 0.12);
  return { subtotal, repeatGuestDiscount, cleaningFee, serviceFee, tax: 0, total: discountedSubtotal + cleaningFee + serviceFee };
}
export function refundAmount(total: number, checkIn: Date, now = new Date()) {
  // Explicit initial policy: full refund until 24 hours before the local stay date represented as UTC.
  // Production market-specific check-in times and tax rules must replace this initial policy.
  return checkIn.getTime() - now.getTime() >= DAY ? total : 0;
}
function dayNumber(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return Date.UTC(year, month - 1, day) / DAY;
}
function localInstant(date: string, time: string, timezone: string) {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(guess));
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)!.value;
    const represented = Date.UTC(Number(part('year')), Number(part('month')) - 1, Number(part('day')), Number(part('hour')), Number(part('minute')));
    guess += target - represented;
  }
  return new Date(guess);
}
export function cancellationRefundAmount(input: {
  total: number;
  nights: number;
  checkIn: Date;
  checkOut: Date;
  confirmedAt: Date | null;
  now?: Date;
  timezone: string;
  cancellationHours: number;
  nonRefundable: boolean;
}) {
  const { total, nights, checkIn, confirmedAt, timezone, cancellationHours, nonRefundable } = input;
  const now = input.now || new Date();
  const checkInDay = checkIn.toISOString().slice(0, 10);
  const today = localDate(timezone, now);
  const daysToCheckIn = dayNumber(checkInDay) - dayNumber(today);
  const nightsElapsed = Math.max(0, Math.min(nights, dayNumber(today) - dayNumber(checkInDay)));
  const freeConfirmationWindow = !!confirmedAt && nights < 28 &&
    dayNumber(checkInDay) - dayNumber(localDate(timezone, confirmedAt)) >= 7 &&
    now.getTime() <= confirmedAt.getTime() + DAY;

  if (freeConfirmationWindow) return total;

  if (nights >= 28) {
    if (daysToCheckIn >= 30) return total;
    const retainedNights = Math.min(nights, daysToCheckIn > 0 ? 30 : nightsElapsed + 30);
    return Math.floor((total * (nights - retainedNights)) / nights);
  }

  if (nonRefundable) return 0;
  const checkInTime = localInstant(checkInDay, '14:00', timezone);
  const fullRefundDeadline = checkInTime.getTime() - cancellationHours * 60 * 60 * 1000;
  if (now.getTime() <= fullRefundDeadline) return total;
  const retainedNights = Math.min(nights, nightsElapsed + 1);
  return Math.floor((total * (nights - retainedNights)) / nights);
}
export const publicUser = (u: { id: string; name: string; email: string; role: string; profilePhotoUrl?: string | null }) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  profilePhotoUrl: u.profilePhotoUrl || null,
});
