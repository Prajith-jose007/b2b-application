'use client';
import { useEffect, useState } from 'react';
import type { Property } from '@rental/types';
import { api, money } from '@/lib/client';
import { AirbnbListingEmbed } from '../airbnb-listing-embed';
type CalendarData = {
  property: Property;
  month: string;
  days: {
    date: string;
    status: 'AVAILABLE' | 'BLOCKED' | 'HELD' | 'BOOKED';
    rate: number;
    claimKind: string | null;
    claimReason: string | null;
    claimSource?: string | null;
    guestName: string | null;
    guests: number | null;
    bookingState?: string | null;
  }[];
  claims: CalendarClaim[];
  rates: { id: string; night: string; amount: number }[];
};
type CalendarClaim = {
  id: string;
  checkIn: string;
  checkOut: string;
  kind: string;
  reason: string | null;
  source?: string;
  booking?: {
    contactName: string | null;
    guests: number;
    total: number;
    currency: string;
    state: string;
    guest?: { id: string; name: string; profilePhotoUrl?: string | null } | null;
  } | null;
};
type CalendarOverview = {
  month: string;
  listings: {
    property: Pick<Property, 'id' | 'title' | 'city' | 'images' | 'currency' | 'nightlyPrice'>;
    days: { date: string; status: string; rate: number }[];
    claims: CalendarClaim[];
  }[];
};
type AirbnbCalendarSettings = {
  connected: boolean;
  importUrlConfigured: boolean;
  listingId: string | null;
  listingUrl: string | null;
  hideReviews: boolean;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  autoSyncEnabled: boolean;
  syncInProgress: boolean;
  syncIntervalMinutes: number;
  syncLogs: { id: string; status: string; importedCount: number; error: string | null; startedAt: string; finishedAt: string | null }[];
  exportUrl: string | null;
};
type AirbnbSyncResult = {
  listings: { propertyId: string; propertyTitle: string; imported: number; error?: string }[];
  synced: number;
  failed: number;
};
type BookingEmailStatus = { account: { email: string; connectedAt: string; lastSyncAt: string | null; lastError: string | null } | null; counts: Record<string, number> };
type BookingEmailImport = {
  id: string; subject: string; receivedAt: string; status: string; eventType: string;
  originVerified: boolean;
  reservationReference: string | null; propertyName: string | null; propertyId: string | null;
  guestName: string | null; checkIn: string | null; checkOut: string | null; guestCount: number | null;
  amount: number | null; currency: string | null; error: string | null;
};
type BookingEmailSyncResult = { email: string; retrieved: number; parsed: number; inserted: number; updated: number; needsReview: number; failed: number; processed: number; error?: string };
const monthKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
function reservationMonthColumns(
  checkInValue: string,
  checkOutValue: string,
  month: string,
  dayCount: number,
) {
  const monthStart = `${month}-01`;
  const nextMonthDate = new Date(`${monthStart}T00:00:00Z`);
  nextMonthDate.setUTCMonth(nextMonthDate.getUTCMonth() + 1);
  const monthEnd = nextMonthDate.toISOString().slice(0, 10);
  const checkIn = checkInValue.slice(0, 10);
  const checkOut = checkOutValue.slice(0, 10);
  if (checkOut <= monthStart || checkIn >= monthEnd) return null;
  const monthStartMs = Date.parse(`${monthStart}T00:00:00Z`);
  const columnFor = (date: string) =>
    Math.round((Date.parse(`${date}T00:00:00Z`) - monthStartMs) / 86_400_000) + 1;
  const startColumn = Math.max(1, columnFor(checkIn));
  const endColumn = Math.min(dayCount + 1, columnFor(checkOut));
  return endColumn > startColumn ? { startColumn, endColumn } : null;
}
export function AdminCalendar() {
  const [properties, setProperties] = useState<Property[]>([]),
    [selected, setSelected] = useState(''),
    [month, setMonth] = useState(() => monthKey(new Date())),
    [selectedDate, setSelectedDate] = useState(''),
    [selectedEndDate, setSelectedEndDate] = useState(''),
    [calendar, setCalendar] = useState<CalendarData | null>(null),
    [overview, setOverview] = useState<CalendarOverview | null>(null),
    [search, setSearch] = useState(''),
    [showRates, setShowRates] = useState(true),
    [showReservations, setShowReservations] = useState(true),
    [showLayers, setShowLayers] = useState(false),
    [airbnbSettings, setAirbnbSettings] = useState<AirbnbCalendarSettings | null>(null),
    [airbnbUrl, setAirbnbUrl] = useState(''),
    [airbnbListingInput, setAirbnbListingInput] = useState(''),
    [airbnbBusy, setAirbnbBusy] = useState(false),
    [airbnbNotice, setAirbnbNotice] = useState(''),
    [emailStatus, setEmailStatus] = useState<BookingEmailStatus | null>(null),
    [emailImports, setEmailImports] = useState<BookingEmailImport[]>([]),
    [emailBusy, setEmailBusy] = useState(false),
    [emailDays, setEmailDays] = useState(30),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Property[]>('/admin/properties')
      .then((items) => {
        setProperties(items);
        if (items[0]) setSelected((current) => current || items[0].id);
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    void Promise.all([
      api<BookingEmailStatus>('/admin/booking-email/status'),
      api<BookingEmailImport[]>('/admin/booking-email/imports'),
    ]).then(([status, imports]) => { setEmailStatus(status); setEmailImports(imports); })
      .catch((e) => setAirbnbNotice((e as Error).message));
  }, []);
  useEffect(() => {
    api<CalendarOverview>(`/admin/calendar?month=${month}`)
      .then((data) => {
        setOverview(data);
        setSelected((current) => current || data.listings[0]?.property.id || '');
      })
      .catch((e) => setError((e as Error).message));
  }, [month]);
  const listingOptions = properties.length
    ? properties.map(({ id, title, city }) => ({ id, title, city }))
    : overview?.listings.map(({ property }) => property) || [];
  async function load() {
    if (!selected) return;
    try {
      setCalendar(await api(`/admin/properties/${selected}/calendar?month=${month}`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    setCalendar(null);
    void load();
  }, [selected, month]);
  useEffect(() => {
    if (!selected) {
      setAirbnbSettings(null);
      return;
    }
    setAirbnbSettings(null);
    api<AirbnbCalendarSettings>(`/admin/properties/${selected}/airbnb-calendar`)
      .then((settings) => {
        setAirbnbSettings(settings);
        setAirbnbListingInput(settings.listingUrl || '');
      })
      .catch((e) => setAirbnbNotice((e as Error).message));
  }, [selected]);
  const monthDate = new Date(`${month}-01T12:00:00`);
  const firstDayOffset = (new Date(`${month}-01T12:00:00`).getDay() + 6) % 7;
  const calendarCells = calendar
    ? [...Array.from({ length: firstDayOffset }, () => null), ...calendar.days]
    : [];
  function shiftMonth(offset: number) {
    const next = new Date(`${month}-01T12:00:00`);
    next.setMonth(next.getMonth() + offset);
    setMonth(monthKey(next));
    setSelectedDate('');
    setSelectedEndDate('');
  }
  function selectCalendarDate(date: string) {
    if (isConfirmedBookedDate(date)) {
      setSelectedDate(date);
      setSelectedEndDate('');
      setError(
        'This date is reserved. You can view arrivals and checkouts below, but cannot change its price or availability.',
      );
      return;
    }
    setError('');
    if (!selectedDate || selectedEndDate || date < selectedDate) {
      setSelectedDate(date);
      setSelectedEndDate('');
    } else {
      setSelectedEndDate(date);
    }
  }
  function isConfirmedBookedDate(date: string) {
    const day = calendar?.days.find((item) => item.date === date);
    return (
      day?.claimSource === 'AIRBNB' ||
      day?.bookingState === 'CONFIRMED' ||
      day?.bookingState === 'COMPLETED'
    );
  }
  const selectedDatesIncludeConfirmedBooking = Boolean(
    selectedDate &&
    (isConfirmedBookedDate(selectedDate) ||
      (selectedEndDate &&
        calendar?.days.some(
          (day) =>
            day.date >= selectedDate &&
            day.date <= selectedEndDate &&
            isConfirmedBookedDate(day.date),
        ))),
  );
  const calendarFocusDate =
    selectedDate ||
    new Intl.DateTimeFormat('en-CA', {
      timeZone: calendar?.property.timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  const dateClaims = (calendar?.claims || []).filter(
    (claim) =>
      (claim.source === 'AIRBNB' && claim.kind !== 'BLOCK') ||
      ['CONFIRMED', 'COMPLETED'].includes(claim.booking?.state || ''),
  );
  const arrivingClaims = dateClaims.filter((claim) => claim.checkIn.slice(0, 10) === calendarFocusDate);
  const checkingOutClaims = dateClaims.filter((claim) => claim.checkOut.slice(0, 10) === calendarFocusDate);
  const stayingClaims = dateClaims.filter(
    (claim) => claim.checkIn.slice(0, 10) < calendarFocusDate && claim.checkOut.slice(0, 10) > calendarFocusDate,
  );
  async function save(e: React.FormEvent<HTMLFormElement>, kind: 'blocks' | 'nightly-prices') {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const data =
        kind === 'blocks'
          ? {
              checkIn: f.get('checkIn'),
              checkOut: (() => {
                const last = new Date(`${String(f.get('lastDate'))}T00:00:00Z`);
                last.setUTCDate(last.getUTCDate() + 1);
                return last.toISOString().slice(0, 10);
              })(),
              reason: f.get('reason'),
            }
          : {
              startNight: f.get('startNight'),
              lastNight: f.get('lastNight'),
              amount: Math.round(Number(f.get('amount')) * 100),
            };
      await api(`/admin/properties/${selected}/${kind}`, {
        method: kind === 'blocks' ? 'POST' : 'PUT',
        body: JSON.stringify(data),
      });
      await load();
      api<CalendarOverview>(`/admin/calendar?month=${month}`)
        .then(setOverview)
        .catch((e) => setError((e as Error).message));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(path: string) {
    setBusy(true);
    try {
      await api(path, { method: 'DELETE' });
      await load();
      api<CalendarOverview>(`/admin/calendar?month=${month}`)
        .then(setOverview)
        .catch((e) => setError((e as Error).message));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveAirbnbCalendar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setAirbnbBusy(true);
    setAirbnbNotice('');
    try {
      const saved = await api<AirbnbCalendarSettings>(`/admin/properties/${selected}/airbnb-calendar`, {
        method: 'PUT',
        body: JSON.stringify({
          ...(airbnbUrl.trim() ? { importUrl: airbnbUrl.trim() } : {}),
          ...(airbnbListingInput.trim() ? { listingUrl: airbnbListingInput.trim() } : {}),
        }),
      });
      setAirbnbSettings(saved);
      if (airbnbUrl.trim().includes('.ics')) {
        const sync = await api<{ imported: number }>(
          `/admin/properties/${selected}/airbnb-calendar/sync`,
          { method: 'POST' },
        );
        setAirbnbSettings(await api(`/admin/properties/${selected}/airbnb-calendar`));
        await load();
        setOverview(await api<CalendarOverview>(`/admin/calendar?month=${month}`));
        setAirbnbNotice(`Calendar connected and synced now (${sync.imported} calendar events). Automatic checks run every 30 minutes.`);
      } else {
        setAirbnbNotice(
          airbnbListingInput.trim()
            ? 'Airbnb listing and review embed settings saved. Add the .ics calendar export URL to sync dates automatically.'
            : 'Airbnb calendar settings saved.',
        );
      }
      setAirbnbUrl('');
    } catch (e) {
      setAirbnbNotice((e as Error).message);
    } finally {
      setAirbnbBusy(false);
    }
  }
  async function syncAirbnbCalendar() {
    if (!selected) return;
    setAirbnbBusy(true);
    setAirbnbNotice('');
    try {
      const result = await api<{ imported: number; syncedAt: string }>(
        `/admin/properties/${selected}/airbnb-calendar/sync`,
        { method: 'POST' },
      );
      setAirbnbSettings(await api(`/admin/properties/${selected}/airbnb-calendar`));
      setAirbnbNotice(
        `Synced ${result.imported} Airbnb date block${result.imported === 1 ? '' : 's'} into Roam.`,
      );
      await load();
      api<CalendarOverview>(`/admin/calendar?month=${month}`)
        .then(setOverview)
        .catch(() => undefined);
    } catch (e) {
      setAirbnbNotice((e as Error).message);
    } finally {
      setAirbnbBusy(false);
    }
  }
  async function syncAllAirbnbCalendars() {
    setAirbnbBusy(true);
    setAirbnbNotice('Syncing every connected listing…');
    try {
      const result = await api<AirbnbSyncResult>('/admin/airbnb-calendars/sync-all', {
        method: 'POST',
      });
      const imported = result.listings.reduce((sum, listing) => sum + listing.imported, 0);
      const failed = result.listings.filter((listing) => listing.error);
      setAirbnbNotice(
        result.listings.length === 0
          ? 'No Airbnb calendars are connected yet. Add one Airbnb iCal link for each listing.'
          : `${result.synced} listing calendars synced · ${imported} Airbnb stays imported${failed.length ? ` · Failed: ${failed.map((listing) => listing.propertyTitle).join(', ')}` : ''}`,
      );
      await load();
      setOverview(await api<CalendarOverview>(`/admin/calendar?month=${month}`));
      if (selected) setAirbnbSettings(await api(`/admin/properties/${selected}/airbnb-calendar`));
    } catch (e) {
      setAirbnbNotice((e as Error).message);
    } finally {
      setAirbnbBusy(false);
    }
  }
  async function setAirbnbAutoSync(enabled: boolean) {
    if (!selected) return;
    setAirbnbBusy(true);
    try {
      setAirbnbSettings(await api<AirbnbCalendarSettings>(`/admin/properties/${selected}/airbnb-calendar/auto-sync`, {
        method: 'PUT', body: JSON.stringify({ enabled }),
      }));
    } catch (e) {
      setAirbnbNotice((e as Error).message);
    } finally {
      setAirbnbBusy(false);
    }
  }
  async function syncBookingEmails() {
    setEmailBusy(true);
    try {
      const results = await api<BookingEmailSyncResult[]>('/admin/booking-email/sync', { method: 'POST', body: JSON.stringify({ days: emailDays }) });
      setEmailStatus(await api('/admin/booking-email/status'));
      setEmailImports(await api('/admin/booking-email/imports'));
      const totals = results.reduce((sum, row) => ({ retrieved: sum.retrieved + row.retrieved, parsed: sum.parsed + row.parsed, inserted: sum.inserted + row.inserted, updated: sum.updated + row.updated, needsReview: sum.needsReview + row.needsReview, failed: sum.failed + row.failed }), { retrieved: 0, parsed: 0, inserted: 0, updated: 0, needsReview: 0, failed: 0 });
      setAirbnbNotice(`Email import · ${totals.retrieved} messages retrieved · ${totals.parsed} parsed · ${totals.inserted} reservations imported · ${totals.updated} updated · ${totals.needsReview} need review · ${totals.failed} failed${results.some((row) => row.error) ? ' · One or more inbox syncs failed; see connection status.' : ''}`);
    } catch (e) { setAirbnbNotice((e as Error).message); }
    finally { setEmailBusy(false); }
  }
  async function reviewBookingEmail(id: string, action: 'IMPORT' | 'IGNORE', propertyId: string | null) {
    setEmailBusy(true);
    try {
      await api(`/admin/booking-email/imports/${id}/review`, { method: 'POST', body: JSON.stringify({ action, propertyId }) });
      setEmailImports(await api('/admin/booking-email/imports'));
    } catch (e) { setAirbnbNotice((e as Error).message); }
    finally { setEmailBusy(false); }
  }
  async function disconnectBookingEmail() {
    setEmailBusy(true);
    try { setEmailStatus(await api('/admin/booking-email/disconnect', { method: 'POST' })); setEmailImports([]); }
    catch (e) { setAirbnbNotice((e as Error).message); }
    finally { setEmailBusy(false); }
  }
  return (
    <>
      <div className="admin-calendar-connect-shortcut">
        <span>
          {!selected
            ? 'Select a listing to connect its Airbnb calendar.'
            : !airbnbSettings
              ? 'Loading this listing’s Airbnb calendar status…'
              : airbnbSettings.connected
                ? `Airbnb calendar connected${airbnbSettings.lastSyncedAt ? ` · last synced ${new Date(airbnbSettings.lastSyncedAt).toLocaleString()}` : ''}`
                : 'Airbnb calendar not connected for this listing.'}
        </span>
        <button
          type="button"
          className="button button-outline"
          onClick={() =>
            document
              .getElementById('airbnb-calendar-form')
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }
        >
          Connect Airbnb calendar
        </button>
      </div>
      {overview && (
        <section className="admin-calendar-overview" aria-label="All listing reservations calendar">
          <div className="admin-calendar-overview-toolbar">
            <strong>{overview.listings.length} listings</strong>
            <div className="admin-calendar-month-tools">
              <button
                type="button"
                className="button button-outline"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
              >
                ‹
              </button>
              <input
                aria-label="Calendar month"
                type="month"
                value={month}
                onChange={(event) => {
                  setMonth(event.target.value);
                  setSelectedDate('');
                  setSelectedEndDate('');
                }}
              />
              <button
                type="button"
                className="button button-outline"
                onClick={() => {
                  setMonth(monthKey(new Date()));
                  setSelectedDate('');
                  setSelectedEndDate('');
                }}
              >
                Today
              </button>
              <button
                type="button"
                className="button button-outline"
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
              >
                ›
              </button>
            </div>
            <div className="admin-calendar-layer-wrap">
              <span>
                {overview.listings.reduce(
                  (total, listing) =>
                    total + listing.days.filter((day) => day.status === 'AVAILABLE').length,
                  0,
                )}{' '}
                available nights
              </span>
              <button
                type="button"
                className="button button-outline"
                onClick={() => setShowLayers((value) => !value)}
              >
                Layers
              </button>
              {showLayers && (
                <div className="admin-calendar-layers">
                  <label>
                    <input
                      type="checkbox"
                      checked={showRates}
                      onChange={(e) => setShowRates(e.target.checked)}
                    />{' '}
                    Nightly prices
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={showReservations}
                      onChange={(e) => setShowReservations(e.target.checked)}
                    />{' '}
                    Reservations
                  </label>
                </div>
              )}
            </div>
          </div>
          <div className="admin-calendar-listings-search">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search listings…"
              aria-label="Search listings"
            />
          </div>
          <div className="admin-calendar-scroll">
            <div className="admin-calendar-left-column">
              <div className="admin-calendar-list-header">
                {
                  overview.listings.filter((row) =>
                    `${row.property.title} ${row.property.city}`
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  ).length
                }{' '}
                listings
              </div>
              {overview.listings
                .filter((row) =>
                  `${row.property.title} ${row.property.city}`
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map(({ property }) => (
                  <button
                    key={property.id}
                    type="button"
                    className={`admin-calendar-listing${selected === property.id ? ' selected' : ''}`}
                    onClick={() => {
                      setSelected(property.id);
                      setSelectedDate('');
                      setSelectedEndDate('');
                    }}
                  >
                    {property.images?.[0] ? (
                      <img src={property.images[0]} alt="" />
                    ) : (
                      <span className="admin-calendar-listing-placeholder" />
                    )}
                    <span>
                      <strong>{property.title}</strong>
                      <small>{property.city}</small>
                    </span>
                  </button>
                ))}
            </div>
            <div className="admin-calendar-timeline-scroll">
              <div
                className="admin-calendar-timeline-content"
                style={
                  {
                    '--calendar-day-count': overview.listings[0]?.days.length || 31,
                  } as React.CSSProperties
                }
              >
                <div className="admin-calendar-date-header">
                  {overview.listings[0]?.days.map((day) => (
                    <div key={day.date}>
                      <small>
                        {new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, {
                          weekday: 'short',
                        })}
                      </small>
                      <strong>{Number(day.date.slice(-2))}</strong>
                    </div>
                  ))}
                </div>
                {overview.listings
                  .filter((row) =>
                    `${row.property.title} ${row.property.city}`
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )
                  .map((listing) => (
                    <div className="admin-calendar-listing-row" key={listing.property.id}>
                      <div className="admin-calendar-day-cells">
                        {listing.days.map((day, index) => (
                          <div
                            key={day.date}
                            style={{ gridColumn: index + 1 }}
                            className={`admin-calendar-day-cell ${day.status.toLowerCase()}`}
                            title={`${day.date} · ${day.status}`}
                          >
                            {showRates && day.status === 'AVAILABLE' && (
                              <span>{money(day.rate, listing.property.currency)}</span>
                            )}
                          </div>
                        ))}
                        {showReservations &&
                          listing.claims.map((claim) => {
                            const columns = reservationMonthColumns(
                              claim.checkIn,
                              claim.checkOut,
                              month,
                              listing.days.length,
                            );
                            if (!columns) return null;
                            const isAirbnb = claim.source === 'AIRBNB';
                            const isExternal = isAirbnb && claim.kind !== 'BLOCK';
                            const isBlock = claim.kind === 'BLOCK';
                            const guest =
                              claim.booking?.contactName ||
                              claim.booking?.guest?.name ||
                              (isExternal
                                ? claim.reason && claim.reason !== 'Airbnb reservation'
                                  ? claim.reason
                                  : 'Airbnb reservation · guest name not shared'
                                : claim.kind === 'HOLD'
                                  ? 'Pending'
                                  : claim.reason || 'Blocked dates');
                            const today = new Date().toISOString().slice(0, 10);
                            const status =
                              claim.booking?.state === 'CONFIRMED' &&
                              claim.checkIn.slice(0, 10) <= today &&
                              claim.checkOut.slice(0, 10) > today
                                ? 'Currently hosting'
                                : claim.booking?.state === 'CONFIRMED'
                                  ? 'Confirmed'
                                  : isExternal
                                    ? 'Airbnb reservation'
                                    : isAirbnb && isBlock
                                      ? 'Airbnb blocked dates'
                                    : claim.kind === 'HOLD'
                                      ? 'On hold'
                                      : 'Blocked';
                            const booked = !!claim.booking && claim.kind !== 'HOLD';
                            return (
                              <button
                                type="button"
                                key={claim.id}
                                className={`admin-calendar-reservation${isExternal ? ' airbnb-booked' : isBlock ? ' blocked' : claim.kind === 'HOLD' ? ' held' : booked ? ' booked' : ''}`}
                                style={{
                                  gridColumn: `${columns.startColumn} / ${columns.endColumn}`,
                                }}
                                title={`${guest} · ${claim.checkIn.slice(0, 10)} to ${claim.checkOut.slice(0, 10)}`}
                                onClick={() => {
                                  setSelected(listing.property.id);
                                  setSelectedDate(claim.checkIn.slice(0, 10));
                                }}
                              >
                                {booked &&
                                  (claim.booking?.guest?.profilePhotoUrl ? (
                                    <img
                                      className="admin-calendar-guest-avatar-image"
                                      src={claim.booking.guest.profilePhotoUrl}
                                      alt={`${guest} profile`}
                                    />
                                  ) : (
                                    <span
                                      className="admin-calendar-guest-avatar"
                                      aria-label={`${guest} profile`}
                                    >
                                      {guest.trim().charAt(0).toUpperCase()}
                                    </span>
                                  ))}
                                <strong>{guest}</strong>
                                {claim.booking && (
                                  <span>
                                    {claim.booking.guests} guest
                                    {claim.booking.guests === 1 ? '' : 's'} ·{' '}
                                    {money(claim.booking.total, claim.booking.currency)}
                                  </span>
                                )}
                                <em>{status}</em>
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </section>
      )}
      <h2 className="section-title">Availability & nightly rates</h2>
      <label className="field">
        Select listing
        <select
          aria-label="Calendar listing"
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value);
            setSelectedDate('');
            setSelectedEndDate('');
          }}
        >
          <option value="">Choose a listing</option>
          {listingOptions.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} · {p.city}
            </option>
          ))}
        </select>
      </label>
      {!listingOptions.length && (
        <section className="panel form-stack" role="status">
          <h3>No listings are configured in this environment</h3>
          <p className="page-subtitle">
            Production uses its own database. Add or migrate your Roam listings there, then open
            each listing’s Airbnb calendar settings and save its Airbnb iCal export URL. Airbnb
            iCal sync imports blocked dates only; it does not create listings or provide guest
            names.
          </p>
        </section>
      )}
      {selected && (
        <section className="panel form-stack" aria-label="Airbnb calendar connection">
          <h3>Airbnb listing and reviews</h3>
          <p className="page-subtitle">
            Paste the Airbnb embed code, listing URL, or calendar export link. Roam uses the listing
            ID to show the Airbnb preview here and beneath reviews on the public property page.
          </p>
          <AirbnbListingEmbed listingId={airbnbSettings?.listingId} hideReviews={airbnbSettings?.hideReviews} />
          <h3>Airbnb calendar sync</h3>
          <p className="page-subtitle">
            Connect this listing using Airbnb’s iCal calendar links. Imported Airbnb reservations
            block dates in Roam; copy the Roam feed into Airbnb to send Roam reservations back.
          </p>
          <label className="inline-check">
            <input
              type="checkbox"
              checked={airbnbSettings?.autoSyncEnabled ?? true}
              disabled={airbnbBusy || !airbnbSettings?.importUrlConfigured}
              onChange={(event) => void setAirbnbAutoSync(event.target.checked)}
            />
            Automatically sync this calendar every 30 minutes
          </label>
          {airbnbSettings?.syncInProgress && <p className="page-subtitle">A sync is currently running.</p>}
          <form id="airbnb-calendar-form" className="form-stack" onSubmit={(event) => void saveAirbnbCalendar(event)}>
            <label>
              Airbnb calendar import URL (.ics)
              <input
                type="text"
                value={airbnbUrl}
                onChange={(event) => setAirbnbUrl(event.target.value)}
                placeholder="https://www.airbnb.ae/calendar/ical/t/your-token.ics"
              />
              <small className="page-subtitle">Both Airbnb export formats are accepted: /calendar/ical/123.ics?t=… and /calendar/ical/t/your-token.ics.</small>
            </label>
            <label>
              Airbnb listing link or official embed HTML (show reviews by enabling them in Airbnb’s embed options)
              <textarea
                value={airbnbListingInput}
                onChange={(event) => setAirbnbListingInput(event.target.value)}
                placeholder="Paste an Airbnb room URL or the HTML copied from Airbnb’s Embed dialog"
                rows={4}
              />
            </label>
            <div className="button-row">
              <button className="button" disabled={airbnbBusy}>
                {airbnbSettings?.importUrlConfigured ? 'Update Airbnb link' : 'Save Airbnb link'}
              </button>
              <button
                type="button"
                className="button button-outline"
                disabled={airbnbBusy || !airbnbSettings?.importUrlConfigured}
                onClick={() => void syncAirbnbCalendar()}
              >
                Sync now
              </button>
              <button
                type="button"
                className="button button-outline"
                disabled={airbnbBusy}
                onClick={() => void syncAllAirbnbCalendars()}
              >
                Sync all connected listings
              </button>
            </div>
          </form>
          {airbnbSettings?.exportUrl && (
            <label>
              Roam calendar feed URL (add this to Airbnb)
              <input
                readOnly
                value={airbnbSettings.exportUrl}
                onFocus={(event) => event.currentTarget.select()}
                aria-label="Roam iCal feed URL"
              />
            </label>
          )}
          {airbnbSettings?.lastSyncedAt && (
            <p className="page-subtitle">
              Last imported from Airbnb: {new Date(airbnbSettings.lastSyncedAt).toLocaleString()}
            </p>
          )}
          {airbnbSettings?.lastAttemptAt && <p className="page-subtitle">Last sync attempt: {new Date(airbnbSettings.lastAttemptAt).toLocaleString()}</p>}
          {airbnbSettings?.lastError && <p className="notice error" role="alert">Last sync failed: {airbnbSettings.lastError}</p>}
          <p className="page-subtitle">
            iCal is periodic rather than instant. Airbnb may refresh imported calendars less frequently;
            Roam checks the Airbnb feed every 30 minutes. For real-time booking and pricing
            control, Airbnb requires approved API-connected software.
          </p>
          {!!airbnbSettings?.syncLogs.length && (
            <details>
              <summary>Recent sync history</summary>
              <ul className="form-stack">
                {airbnbSettings.syncLogs.map((log) => (
                  <li key={log.id}>{new Date(log.startedAt).toLocaleString()} · {log.status} · {log.importedCount} events{log.error ? ` · ${log.error}` : ''}</li>
                ))}
              </ul>
            </details>
          )}
          {airbnbNotice && (
            <p className="notice" role="status">
              {airbnbNotice}
            </p>
          )}
        </section>
      )}
      <section className="panel form-stack" aria-label="Airbnb reservation email integration">
        <h3>Reservation email import (Gmail)</h3>
        <p className="page-subtitle">Connect an authorized Gmail inbox with Google’s read-only Gmail access. Messages must pass sender authentication; incomplete or unverified emails stay in review. Guest details remain in this admin-only list.</p>
        {emailStatus?.account ? <p>Connected: <strong>{emailStatus.account.email}</strong>{emailStatus.account.lastSyncAt ? ` · Last import ${new Date(emailStatus.account.lastSyncAt).toLocaleString()}` : ''}</p> : <p>No booking email account connected.</p>}
        {emailStatus?.account?.lastError && <p className="notice error" role="alert">Email import issue: {emailStatus.account.lastError}</p>}
        <div className="button-row">
          <button type="button" className="button button-outline" onClick={() => window.location.assign('/api/v1/admin/booking-email/connect')}>Connect Gmail</button>
          <label>Historical import window (days)<input type="number" min={1} max={3650} value={emailDays} onChange={(e) => setEmailDays(Number(e.target.value))} /></label>
          <button type="button" className="button" disabled={emailBusy || !emailStatus?.account} onClick={() => void syncBookingEmails()}>Import email now</button>
          {emailStatus?.account && <button type="button" className="button button-outline" disabled={emailBusy} onClick={() => void disconnectBookingEmail()}>Disconnect</button>}
        </div>
        <p className="page-subtitle">Automatic read-only Gmail checks run every 30 minutes. Calendar inventory receives dates only; guest personal details are visible to administrators here.</p>
        {!!emailImports.length && <details>
          <summary>Email import history · {emailImports.length} recent messages · {emailStatus?.counts.NEEDS_REVIEW || 0} need review</summary>
          <div className="table-scroll"><table><thead><tr><th>Received</th><th>Subject / guest</th><th>Stay</th><th>Listing</th><th>State</th><th>Review</th></tr></thead><tbody>
            {emailImports.map((item) => <tr key={item.id}><td>{new Date(item.receivedAt).toLocaleString()}</td><td>{item.subject}<br />{item.guestName || 'Guest name not found'} · {item.reservationReference || 'No reference'}</td><td>{item.checkIn ? new Date(item.checkIn).toLocaleDateString() : '—'} – {item.checkOut ? new Date(item.checkOut).toLocaleDateString() : '—'}<br />{item.guestCount ? `${item.guestCount} guests` : ''} {item.amount ? `· ${item.amount} ${item.currency || ''}` : ''}</td><td>{item.propertyName || 'Unmapped'}{item.error && <small>{item.error}</small>}</td><td>{item.status} · {item.eventType} · {item.originVerified ? 'Verified sender' : 'Unverified sender'}</td><td>{item.status === 'NEEDS_REVIEW' && <><select aria-label="Map email to listing" defaultValue={item.propertyId || ''} id={`email-property-${item.id}`}><option value="">Select listing</option>{listingOptions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select>{item.originVerified && <button type="button" disabled={emailBusy} onClick={() => void reviewBookingEmail(item.id, 'IMPORT', (document.getElementById(`email-property-${item.id}`) as HTMLSelectElement)?.value || null)}>Import</button>}<button type="button" disabled={emailBusy} onClick={() => void reviewBookingEmail(item.id, 'IGNORE', null)}>Ignore</button></>}</td></tr>)}
          </tbody></table></div>
        </details>}
      </section>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {calendar && (
        <>
          <p className="page-subtitle" style={{ marginTop: 20 }}>
            Dates use {calendar.property.timezone}. Existing reservations retain their price
            snapshots.
          </p>
          <section
            className="panel property-calendar-panel admin-property-calendar"
            aria-label={`${calendar.property.title} availability calendar`}
          >
            <div className="property-calendar-toolbar">
              <button
                className="calendar-month-nav"
                type="button"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
              >
                ‹
              </button>
              <h3>{monthDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
              <button
                className="calendar-month-nav"
                type="button"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
              >
                ›
              </button>
              <button
                className="button button-outline"
                type="button"
                onClick={() => {
                  setMonth(monthKey(new Date()));
                  setSelectedDate('');
                  setSelectedEndDate('');
                }}
              >
                Today
              </button>
            </div>
            <div className="property-calendar-grid">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
                <span className="property-calendar-weekday" key={day}>
                  {day}
                </span>
              ))}
              {calendarCells.map((day, index) =>
                day ? (
                  <button
                    type="button"
                    key={day.date}
                    title={
                      day.claimSource === 'AIRBNB'
                        ? `Airbnb reservation · ${day.date}`
                        : day.guestName
                          ? `${day.guestName}${day.guests ? ` · ${day.guests} guests` : ''}`
                          : day.claimReason || day.status.toLowerCase()
                    }
                    aria-label={`${day.date}: ${day.status.toLowerCase()}, ${money(day.rate, calendar.property.currency)} per night`}
                    aria-pressed={selectedDate === day.date}
                    className={`property-calendar-day ${day.status.toLowerCase()}${day.claimSource === 'AIRBNB' || day.bookingState === 'CONFIRMED' || day.bookingState === 'COMPLETED' ? ' confirmed-locked' : ''}${selectedDate && selectedEndDate && day.date >= selectedDate && day.date <= selectedEndDate ? ' in-range' : ''}${selectedDate === day.date || selectedEndDate === day.date ? ' selected' : ''}`}
                    onClick={() => selectCalendarDate(day.date)}
                  >
                    <span className="property-calendar-day-number">
                      {Number(day.date.slice(-2))}
                    </span>
                    <span className="property-calendar-day-rate">
                      {money(day.rate, calendar.property.currency)}
                    </span>
                    {day.status !== 'AVAILABLE' && (
                      <span className="property-calendar-day-status">
                        {day.status === 'BOOKED'
                          ? day.claimSource === 'AIRBNB'
                            ? 'Airbnb reservation · date locked'
                            : day.bookingState === 'CONFIRMED' || day.bookingState === 'COMPLETED'
                              ? 'Confirmed · rate locked'
                              : 'Booked'
                          : day.status === 'HELD'
                            ? 'On hold'
                            : 'Blocked'}
                      </span>
                    )}
                  </button>
                ) : (
                  <span
                    className="property-calendar-empty"
                    key={`empty-${index}`}
                    aria-hidden="true"
                  />
                ),
              )}
            </div>
            <section className="admin-airbnb-day-summary" aria-label="Reservations on selected date">
              <div className="admin-airbnb-day-summary-heading">
                <div>
                  <h4>Bookings for {new Date(`${calendarFocusDate}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</h4>
                  <p>Choose a calendar date to see arrivals, current stays and checkouts.</p>
                </div>
                <span>{arrivingClaims.length + stayingClaims.length} occupied stay{arrivingClaims.length + stayingClaims.length === 1 ? '' : 's'}</span>
              </div>
              <div className="admin-airbnb-day-summary-columns">
                {[
                  { title: `Arriving · ${arrivingClaims.length}`, claims: arrivingClaims, kind: 'check-in' },
                  { title: `Staying · ${stayingClaims.length}`, claims: stayingClaims, kind: 'active stay' },
                  { title: `Checking out · ${checkingOutClaims.length}`, claims: checkingOutClaims, kind: 'check-out' },
                ].map((group) => (
                  <div className="admin-airbnb-day-summary-group" key={group.kind}>
                    <h5>{group.title}</h5>
                    {group.claims.length ? group.claims.map((claim) => {
                      const isAirbnb = claim.source === 'AIRBNB';
                      const guestName = claim.booking?.contactName || claim.booking?.guest?.name || (isAirbnb && claim.reason && claim.reason !== 'Airbnb reservation' ? claim.reason : 'Guest name not shared by Airbnb calendar');
                      return <article className="admin-airbnb-day-reservation" key={`${group.kind}-${claim.id}`}>
                        {claim.booking?.guest?.profilePhotoUrl ? <img src={claim.booking.guest.profilePhotoUrl} alt="" /> : <span className="admin-airbnb-day-avatar">{isAirbnb ? 'A' : guestName.slice(0, 1).toUpperCase()}</span>}
                        <div><strong>{guestName}</strong><small>{isAirbnb ? 'Airbnb · calendar import' : 'Roam booking'} · {claim.checkIn.slice(0, 10)} to {claim.checkOut.slice(0, 10)}</small></div>
                      </article>;
                    }) : <p className="admin-airbnb-day-empty">No {group.kind === 'check-in' ? 'arrivals' : group.kind === 'check-out' ? 'checkouts' : 'active stays'}.</p>}
                  </div>
                ))}
              </div>
              {dateClaims.some((claim) => claim.source === 'AIRBNB') && <small className="admin-airbnb-day-footnote">Airbnb iCal does not always include guest names or reservation status. When Airbnb sends only a generic “Reserved” event, Roam shows “Guest name not shared by Airbnb calendar.” Calendar imports can also be delayed.</small>}
            </section>
            <div className="property-calendar-legend">
              <span>
                <i className="available-dot" /> Available
              </span>
              <span>
                <i className="booked-dot" /> Booked / held
              </span>
              <span>
                <i className="blocked-dot" /> Blocked
              </span>
            </div>
          </section>
          <div className="admin-two-columns">
            <form className="panel form-stack" onSubmit={(e) => void save(e, 'blocks')}>
              <h3>Block dates</h3>
              <label>
                Block start
                <input
                  name="checkIn"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  required
                />
              </label>
              <label>
                Last day to block (inclusive)
                <input
                  name="lastDate"
                  type="date"
                  value={selectedEndDate}
                  onChange={(e) => setSelectedEndDate(e.target.value)}
                  required
                />
              </label>
              <label>
                Reason
                <input
                  name="reason"
                  minLength={3}
                  maxLength={200}
                  required
                  defaultValue="Administrator calendar block"
                />
              </label>
              <button className="button" disabled={busy}>
                Block dates
              </button>
            </form>
            <form className="panel form-stack" onSubmit={(e) => void save(e, 'nightly-prices')}>
              <h3>Set nightly price for date range</h3>
              {selectedDatesIncludeConfirmedBooking && (
                <p className="notice">
                  Confirmed and Airbnb reservation nights are locked and cannot be repriced.
                </p>
              )}
              <label>
                First night
                <input
                  name="startNight"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  required
                />
              </label>
              <label>
                Last night (inclusive)
                <input
                  name="lastNight"
                  type="date"
                  value={selectedEndDate}
                  onChange={(e) => setSelectedEndDate(e.target.value)}
                  required
                />
              </label>
              <label>
                Nightly rate ({calendar.property.currency})
                <input name="amount" type="number" min="1" step="0.01" required />
              </label>
              <button className="button" disabled={busy || selectedDatesIncludeConfirmedBooking}>
                Save nightly rate
              </button>
            </form>
          </div>
          <div className="panel">
            <h3>Reserved & blocked dates</h3>
            {!calendar.claims.length && (
              <p className="page-subtitle">No active inventory claims.</p>
            )}
            {calendar.claims.map((c) => (
              <div className="listing-row" key={c.id}>
                <div>
                  <b>
                    {c.checkIn.slice(0, 10)} — {c.checkOut.slice(0, 10)}
                  </b>
                  <p>
                    {c.source === 'AIRBNB'
                      ? c.kind === 'BLOCK'
                        ? 'Airbnb unavailable dates imported from its calendar'
                        : c.reason && c.reason !== 'Airbnb reservation'
                          ? `Airbnb · ${c.reason}`
                          : 'Airbnb reservation · guest name not shared by calendar'
                      : c.kind === 'BLOCK'
                        ? c.reason
                        : c.kind === 'HOLD'
                          ? 'Guest checkout hold'
                          : 'Reservation'}
                  </p>
                </div>
                {c.kind === 'BLOCK' && (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => void remove(`/admin/properties/${selected}/blocks/${c.id}`)}
                  >
                    Release block
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="panel">
            <h3>Nightly price overrides</h3>
            {!calendar.rates.length && (
              <p className="page-subtitle">The listing’s base nightly price applies.</p>
            )}
            {calendar.rates.map((r) => (
              <div className="listing-row" key={r.id}>
                <div>
                  <b>{r.night.slice(0, 10)}</b>
                  <p>{money(r.amount, calendar.property.currency)}</p>
                </div>
                <button
                  className="text-button"
                  disabled={busy || isConfirmedBookedDate(r.night.slice(0, 10))}
                  onClick={() =>
                    void remove(
                      `/admin/properties/${selected}/nightly-prices/${r.night.slice(0, 10)}`,
                    )
                  }
                >
                  {isConfirmedBookedDate(r.night.slice(0, 10))
                    ? 'Locked by confirmed booking'
                    : 'Remove override'}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
