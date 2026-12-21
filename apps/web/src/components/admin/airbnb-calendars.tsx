'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Property, Booking } from '@rental/types';
import { api } from '@/lib/client';

type CalendarSettings = {
  connected: boolean;
  importUrlConfigured: boolean;
  listingId: string | null;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  autoSyncEnabled: boolean;
  syncInProgress: boolean;
  syncIntervalMinutes: number;
  syncLogs: { id: string; status: string; importedCount: number; error: string | null; startedAt: string; finishedAt: string | null }[];
};
type ExternalStay = {
  id: string;
  source: 'ICAL' | 'EMAIL';
  guestName: string | null;
  checkIn: string;
  checkOut: string;
  property: { id: string; title: string };
};
type UnifiedStay = {
  id: string;
  source: 'Roam booking' | 'Airbnb · verified email' | 'Airbnb · iCal dates only';
  guest: string;
  checkIn: string;
  checkOut: string;
  property: string;
};

function date(value: string | Date) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function AdminAirbnbCalendars({ onOpenCalendar }: { onOpenCalendar: () => void }) {
  const [properties, setProperties] = useState<Property[]>([]);
  const [settings, setSettings] = useState<Record<string, CalendarSettings>>({});
  const [settingsErrors, setSettingsErrors] = useState<Record<string, string>>({});
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [stays, setStays] = useState<UnifiedStay[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [busyAll, setBusyAll] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [listings, directBookings, externalStays] = await Promise.all([
        api<Property[]>('/admin/properties'),
        api<Booking[]>('/admin/bookings'),
        api<ExternalStay[]>('/admin/external-calendar-activity'),
      ]);
      setProperties(listings);
      const rows = await Promise.all(listings.map(async (property) => {
        try {
          return [property.id, { settings: await api<CalendarSettings>(`/admin/properties/${property.id}/airbnb-calendar`), error: '' }] as const;
        } catch (e) {
          return [property.id, { settings: null, error: (e as Error).message }] as const;
        }
      }));
      setSettings(Object.fromEntries(rows.filter((row) => row[1].settings).map(([id, row]) => [id, row.settings!])));
      setSettingsErrors(Object.fromEntries(rows.filter(([, row]) => row.error).map(([id, row]) => [id, row.error])));

      const roam: UnifiedStay[] = directBookings
        .filter((booking) => ['CONFIRMED', 'COMPLETED'].includes(booking.state))
        .map((booking) => ({
          id: `roam:${booking.id}`,
          source: 'Roam booking',
          guest: booking.contactName || booking.guest?.name || 'Guest',
          checkIn: String(booking.checkIn),
          checkOut: String(booking.checkOut),
          property: booking.property?.title || 'Property',
        }));
      const airbnb: UnifiedStay[] = externalStays.map((stay) => ({
        id: `airbnb:${stay.id}`,
        source: stay.source === 'EMAIL' ? 'Airbnb · verified email' : 'Airbnb · iCal dates only',
        guest: stay.guestName || (stay.source === 'ICAL' ? 'Guest name not shared by iCal' : 'Airbnb guest'),
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        property: stay.property.title,
      }));
      setStays([...roam, ...airbnb].sort((a, b) => a.checkIn.localeCompare(b.checkIn)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const connectedCount = useMemo(() => Object.values(settings).filter((item) => item.connected).length, [settings]);

  async function save(property: Property) {
    const importUrl = urls[property.id]?.trim();
    if (!importUrl) {
      setError(`Enter an Airbnb iCal URL for ${property.title}.`);
      return;
    }
    setBusyId(property.id);
    setError('');
    setNotice('');
    try {
      await api(`/admin/properties/${property.id}/airbnb-calendar`, {
        method: 'PUT',
        body: JSON.stringify({ importUrl }),
      });
      const result = await api<{ imported: number }>(`/admin/properties/${property.id}/airbnb-calendar/sync`, { method: 'POST' });
      setNotice(`${property.title}: connected and imported ${result.imported} calendar event${result.imported === 1 ? '' : 's'}.`);
      setUrls((current) => ({ ...current, [property.id]: '' }));
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function syncOne(property: Property) {
    setBusyId(property.id);
    setError('');
    setNotice('');
    try {
      const result = await api<{ imported: number }>(`/admin/properties/${property.id}/airbnb-calendar/sync`, { method: 'POST' });
      setNotice(`${property.title}: synced ${result.imported} calendar event${result.imported === 1 ? '' : 's'}.`);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      await refresh();
    } finally {
      setBusyId('');
    }
  }

  async function syncAll() {
    setBusyAll(true);
    setError('');
    setNotice('');
    try {
      const result = await api<{ synced: number; failed: number; listings: { propertyTitle: string; imported: number; error?: string }[] }>('/admin/airbnb-calendars/sync-all', { method: 'POST' });
      const imported = result.listings.reduce((sum, listing) => sum + listing.imported, 0);
      const failedNames = result.listings.filter((listing) => listing.error).map((listing) => listing.propertyTitle);
      setNotice(`${result.synced} calendar${result.synced === 1 ? '' : 's'} synced · ${imported} events processed${failedNames.length ? ` · Failed: ${failedNames.join(', ')}` : ''}.`);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyAll(false);
    }
  }

  async function setAutomatic(property: Property, enabled: boolean) {
    setBusyId(property.id);
    setError('');
    try {
      const next = await api<CalendarSettings>(`/admin/properties/${property.id}/airbnb-calendar/auto-sync`, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      });
      setSettings((current) => ({ ...current, [property.id]: next }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  return <section className="admin-airbnb-integrations">
    <div className="admin-airbnb-integrations-toolbar">
      <p>{connectedCount} of {properties.length} listings connected · Automatic checks run every 30 minutes while the API worker is running.</p>
      <div className="button-row">
        <button type="button" className="button button-outline" disabled={loading || busyAll} onClick={() => void refresh()}>Refresh</button>
        <button type="button" className="button" disabled={loading || busyAll || connectedCount === 0} onClick={() => void syncAll()}>{busyAll ? 'Syncing…' : 'Sync all now'}</button>
        <button type="button" className="button button-outline" onClick={onOpenCalendar}>Open combined calendar</button>
      </div>
    </div>
    {error && <div className="notice error" role="alert">{error}</div>}
    {notice && <div className="notice" role="status">{notice}</div>}
    {loading ? <div className="skeleton" /> : properties.length === 0 ? <div className="panel">No properties are available to connect.</div> : properties.map((property) => {
      const item = settings[property.id];
      const pending = busyId === property.id;
      return <article className="panel admin-airbnb-property-card" key={property.id}>
        <div className="admin-airbnb-property-heading">
          <div className="admin-airbnb-property-title">
            {property.images?.[0] && <img src={property.images[0]} alt="" />}
            <div><h2>{property.title}</h2><p>{property.city}</p></div>
          </div>
          <span className={`admin-airbnb-connection-state ${item?.connected ? 'connected' : ''}`}><i />{settingsErrors[property.id] ? 'Status unavailable' : item?.connected ? 'Connected' : 'Not connected'}</span>
        </div>
        <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void save(property); }}>
          <label>Airbnb calendar iCal URL
            <input type="url" inputMode="url" autoComplete="url" placeholder={item?.connected ? 'Paste a replacement URL to update this feed' : 'https://www.airbnb.ae/calendar/ical/…'} value={urls[property.id] || ''} onChange={(event) => setUrls((current) => ({ ...current, [property.id]: event.target.value }))} />
            <small>One private Airbnb calendar export URL is stored encrypted for this property. Airbnb iCal shares dates, but usually not guest names, prices or reservation status.</small>
          </label>
          <div className="admin-airbnb-property-actions">
            <button className="button" disabled={pending || !urls[property.id]?.trim()}>{pending ? 'Working…' : item?.connected ? 'Update feed' : 'Connect and sync'}</button>
            {item?.connected && <>
              <button type="button" className="button button-outline" disabled={pending} onClick={() => void syncOne(property)}>Sync now</button>
              <label className="inline-check"><input type="checkbox" checked={item.autoSyncEnabled} disabled={pending} onChange={(event) => void setAutomatic(property, event.target.checked)} />Automatic sync</label>
            </>}
          </div>
        </form>
        {settingsErrors[property.id] && <div className="admin-airbnb-property-status"><strong className="admin-airbnb-last-error">Could not load this connection: {settingsErrors[property.id]}</strong></div>}
        {item && <div className="admin-airbnb-property-status">
          <span>Last successful sync: {item.lastSyncedAt ? date(item.lastSyncedAt) : 'Not synced yet'}</span>
          {item.syncInProgress && <span>Sync in progress</span>}
          {item.lastError && <strong className="admin-airbnb-last-error">Latest sync error: {item.lastError}</strong>}
          {!!item.syncLogs.length && <details><summary>Recent sync history</summary><ul>{item.syncLogs.map((log) => <li key={log.id}>{date(log.startedAt)} · {log.status} · {log.importedCount} events{log.error ? ` · ${log.error}` : ''}</li>)}</ul></details>}
        </div>}
      </article>;
    })}

    <section className="panel admin-airbnb-unified-bookings">
      <div className="admin-airbnb-unified-heading"><div><h2>Bookings across channels</h2><p>Direct Roam reservations and Airbnb calendar stays appear together. iCal entries remain date-only availability blocks.</p></div><button type="button" className="button button-outline" onClick={onOpenCalendar}>View calendar</button></div>
      {loading ? <div className="skeleton" /> : stays.length === 0 ? <p className="page-subtitle">No confirmed direct bookings or Airbnb calendar stays were found.</p> : <div className="admin-airbnb-unified-list">{stays.slice(0, 30).map((stay) => <article key={stay.id}>
        <div><strong>{stay.guest}</strong><span className={`admin-airbnb-source ${stay.source.startsWith('Airbnb') ? 'airbnb' : ''}`}>{stay.source}</span></div>
        <div><strong>{stay.property}</strong><span>{new Date(`${stay.checkIn.slice(0, 10)}T12:00:00`).toLocaleDateString()} – {new Date(`${stay.checkOut.slice(0, 10)}T12:00:00`).toLocaleDateString()}</span></div>
      </article>)}</div>}
    </section>
  </section>;
}
