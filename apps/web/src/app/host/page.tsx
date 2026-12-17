'use client';
import { useState, useEffect, type FormEvent } from 'react';
import type { Property, Booking } from '@rental/types';
import { api, money } from '@/lib/client';
import { useSession } from '@/components/session';
import { Protected } from '@/components/protected';
import { EmptyState } from '@rental/ui';
import {
  House,
  CalendarDays,
  Users,
  ChartNoAxesCombined,
  Plus,
  ArrowUpRight,
  Download,
  X,
  Clock,
  LogIn,
  LogOut,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ListingForm } from '@/components/listing-form';
type TodayEvent = {
  id: string;
  bookingId: string;
  type: 'CHECK_IN' | 'CHECK_OUT';
  time: string;
  timezone: string;
  title: string;
  guestName: string;
  guestCount: number;
  property: { id: string; title: string; image: string | null };
};
export default function Host() {
  return (
    <Protected>
      <HostWorkspace />
    </Protected>
  );
}
function HostWorkspace() {
  const { user } = useSession(),
    router = useRouter(),
    [tab, setTab] = useState('Overview'),
    [properties, setProperties] = useState<Property[]>([]),
    [bookings, setBookings] = useState<Booking[]>([]),
    [todayEvents, setTodayEvents] = useState<TodayEvent[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [form, setForm] = useState<Property | null | undefined>(undefined),
    [earnings, setEarnings] = useState<{
      totalsByCurrency?: { currency: string; earnedMinor: number; paidMinor: number }[];
      earnedMinor: number;
      paidMinor: number;
      connected: boolean;
      payouts: { id: string; amount: number; currency: string; state: string }[];
    } | null>(null);
  async function load() {
    try {
      const [p, b] = await Promise.all([
        api<Property[]>('/host/properties'),
        api<Booking[]>('/host/bookings'),
      ]);
      setProperties(p);
      setBookings(b);
      setTodayEvents(await api<TodayEvent[]>('/host/today'));
      setEarnings(await api('/host/earnings'));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (user?.role === 'HOST') void load();
  }, [user]);
  useEffect(() => {
    if (user && user.role !== 'HOST') router.replace('/');
  }, [user, router]);
  async function decide(id: string, action: string) {
    setBusy(true);
    try {
      await api(`/host/bookings/${id}/${action}`, { method: 'POST' });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function exportCsv() {
    const rows = [
      [
        'Reservation',
        'Property',
        'Guest',
        'Guest email',
        'Check-in',
        'Check-out',
        'Status',
        'Total minor',
        'Currency',
      ],
      ...bookings.map((b) => [
        b.id,
        b.property.title,
        b.contactName || b.guest?.name || '',
        b.contactEmail || b.guest?.email || '',
        b.checkIn.slice(0, 10),
        b.checkOut.slice(0, 10),
        b.state,
        String(b.total),
        b.currency,
      ]),
    ];
    const csv = rows
      .map((r) =>
        r
          .map(
            (s) =>
              '"' +
              String(s)
                .replace(/^[=+@-]/, "'$&")
                .replaceAll('"', '""') +
              '"',
          )
          .join(','),
      )
      .join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'roam-reservations.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
  if (user?.role !== 'HOST') return null;
  const confirmed = bookings.filter((b) => ['CONFIRMED', 'COMPLETED'].includes(b.state)),
    volumes = Array.from(new Set(confirmed.map((b) => b.currency))).map((currency) => ({
      currency,
      amount: confirmed.filter((b) => b.currency === currency).reduce((a, b) => a + b.total, 0),
    }));
  const earningTotals = earnings?.totalsByCurrency?.length
    ? earnings.totalsByCurrency
    : [{ currency: properties[0]?.currency || 'AED', earnedMinor: 0, paidMinor: 0 }];
  return (
    <div className="page-container">
      <div className="dashboard">
        <aside className="sidebar">
          <h2>Your host space.</h2>
          {[
            ['Overview', House],
            ['Listings', House],
            ['Reservations', Users],
            ['Calendar', CalendarDays],
            ['Earnings', ChartNoAxesCombined],
          ].map(([name, Icon]) => {
            const I = Icon as typeof House;
            return (
              <button
                key={name as string}
                className={tab === name ? 'active' : ''}
                onClick={() => setTab(name as string)}
              >
                <I size={17} />
                {name as string}
              </button>
            );
          })}
          <Link href="/messages" className="text-button" style={{ padding: 13 }}>
            Messages <ArrowUpRight size={13} />
          </Link>
        </aside>
        <div>
          <div className="page-heading">
            <div>
              <div className="eyebrow">A LITTLE HOSPITALITY GOES A LONG WAY</div>
              <h1 className="page-title">
                {tab === 'Overview' ? `Welcome home, ${user.name.split(' ')[0]}.` : tab}
              </h1>
            </div>
            <button className="button" onClick={() => setForm(null)}>
              <Plus size={15} />
              Add a stay
            </button>
          </div>
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          {tab === 'Overview' && (
            <>
              <div className="stats-grid">
                <Stat label="Your stays" value={String(properties.length)} />
                <Stat
                  label="Published"
                  value={String(properties.filter((p) => p.status === 'PUBLISHED').length)}
                />
                <Stat label="Confirmed stays" value={String(confirmed.length)} />
                {volumes.length ? (
                  volumes.map((v) => (
                    <Stat
                      key={v.currency}
                      label={`Booking volume (${v.currency})`}
                      value={money(v.amount, v.currency)}
                    />
                  ))
                ) : (
                  <Stat label="Booking volume" value="No confirmed stays" />
                )}
              </div>
              <section className="panel host-today-panel">
                <div className="host-today-heading">
                  <div><h2>Today</h2><p>Guest arrivals and departures at your properties.</p></div>
                  <Clock size={19} aria-hidden="true" />
                </div>
                {todayEvents.length ? (
                  <div className="host-today-events">
                    {todayEvents.map((event) => {
                      const EventIcon = event.type === 'CHECK_IN' ? LogIn : LogOut;
                      return (
                        <button className="host-today-event" key={event.id} onClick={() => setTab('Reservations')}>
                          <span className="host-today-event-main">
                            <span className="host-today-time">{event.time}</span>
                            <span className="host-today-local-time">Local time · {event.timezone}</span>
                            <strong><EventIcon size={16} aria-hidden="true" />{event.title}</strong>
                            <span className="host-today-property-title">{event.property.title}</span>
                          </span>
                          <span className={`host-today-guest-avatar${event.type === 'CHECK_OUT' ? ' checkout' : ''}`} aria-hidden="true">{event.guestName.charAt(0).toUpperCase()}</span>
                          {event.property.image ? <img className="host-today-property-image" src={event.property.image} alt="" /> : null}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <EmptyState title="No check-ins or check-outs today.">
                    <p>Your confirmed guest schedule will appear here.</p>
                  </EmptyState>
                )}
              </section>
              <div className="panel">
                <h2>Make a little room for possibility.</h2>
                <p className="page-subtitle">
                  Keep your listings up to date, review guest requests, and make every arrival a
                  warm one.
                </p>
                <button className="text-button" onClick={() => setTab('Reservations')}>
                  Manage your reservations <ArrowUpRight size={15} />
                </button>
              </div>
              <Listings items={properties} edit={setForm} />
            </>
          )}
          {tab === 'Listings' && <Listings items={properties} edit={setForm} />}
          {tab === 'Reservations' && (
            <div className="panel">
              <h2>Your guest reservations</h2>
              {!bookings.length ? (
                <EmptyState title="Your first hello is on its way.">
                  <p>Guest reservations will appear here.</p>
                </EmptyState>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Guest / stay</th>
                        <th>Dates</th>
                        <th>Total</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bookings.map((b) => (
                        <tr key={b.id}>
                          <td>
                            {b.contactName || b.guest?.name || 'Guest'}
                            {(b.contactEmail || b.guest?.email) && <small>{b.contactEmail || b.guest?.email}</small>}
                            {b.contactPhone && <small>{b.contactPhone}</small>}
                            <small>{b.property.title}</small>
                          </td>
                          <td>
                            {b.checkIn.slice(0, 10)}
                            <small>{b.checkOut.slice(0, 10)}</small>
                          </td>
                          <td>{money(b.total, b.currency)}</td>
                          <td>
                            <span className={`badge ${b.state.toLowerCase()}`}>
                              {b.state.replaceAll('_', ' ')}
                            </span>
                          </td>
                          <td>
                            {b.state === 'PENDING_APPROVAL' ? (
                              <div className="table-actions">
                                <button
                                  disabled={busy}
                                  className="text-button"
                                  onClick={() => void decide(b.id, 'approve')}
                                >
                                  Approve
                                </button>
                                <button
                                  disabled={busy}
                                  className="text-button"
                                  onClick={() => void decide(b.id, 'decline')}
                                >
                                  Decline
                                </button>
                              </div>
                            ) : (
                              <Link href="/messages" className="text-button">
                                Message
                              </Link>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          {tab === 'Calendar' && <Calendar properties={properties} />}
          {tab === 'Earnings' && (
            <>
              <div className="stats-grid">
                {earningTotals.map((t) => (
                  <div key={t.currency} style={{ display: 'contents' }}>
                    <Stat
                      label={`Host earnings (${t.currency})`}
                      value={money(t.earnedMinor, t.currency)}
                    />
                    <Stat
                      label={`Transferred (${t.currency})`}
                      value={money(t.paidMinor, t.currency)}
                    />
                  </div>
                ))}
              </div>
              <div className="panel">
                <h2>A clear view of your stays.</h2>
                <p className="page-subtitle">
                  Host earnings exclude guest service fees and the host commission stored with each
                  new booking. Payouts remain held until stay completion, the payout delay, and
                  payment-provider verification. Transfers to your connected account are separate
                  from bank disbursements.
                </p>
                <button
                  className="button"
                  style={{ marginRight: 15, marginBottom: 15 }}
                  onClick={async () => {
                    try {
                      const { url } = await api<{ url: string }>('/host/payout-onboarding', {
                        method: 'POST',
                      });
                      window.location.assign(url);
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  {earnings?.connected ? 'Continue payout onboarding' : 'Set up host payouts'}
                </button>
                <button className="button button-outline" onClick={exportCsv}>
                  <Download size={15} />
                  Export reservations CSV
                </button>
                {!!earnings?.payouts.length && (
                  <div className="table-wrap" style={{ marginTop: 25 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Transfer</th>
                          <th>Amount</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {earnings.payouts.map((p) => (
                          <tr key={p.id}>
                            <td>{p.id.slice(0, 8)}</td>
                            <td>{money(p.amount, p.currency)}</td>
                            <td>
                              <span className="badge">{p.state}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {form !== undefined && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Property listing"
        >
          <div className="modal">
            <button
              className="modal-close"
              onClick={() => setForm(undefined)}
              aria-label="Close listing editor"
            >
              <X size={18} />
            </button>
            <ListingForm
              property={form}
              done={() => {
                setForm(undefined);
                void load();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
function Listings({ items, edit }: { items: Property[]; edit: (p: Property) => void }) {
  return (
    <div className="panel">
      <h2>Places with your signature.</h2>
      {items.length ? (
        items.map((p) => (
          <div className="listing-row" key={p.id}>
            <img src={p.images[0]} alt={p.title} />
            <div>
              <h3>{p.title}</h3>
              <p>
                {p.city} · {money(p.nightlyPrice, p.currency)} / night
              </p>
            </div>
            <div className="table-actions">
              <span className={`badge ${p.status.toLowerCase()}`}>
                {p.status.replaceAll('_', ' ')}
              </span>
              <button className="text-button" onClick={() => edit(p)}>
                Edit
              </button>
            </div>
          </div>
        ))
      ) : (
        <EmptyState title="Your space has a story.">
          <p>Add your first stay and submit it for review.</p>
        </EmptyState>
      )}
    </div>
  );
}
function Calendar({ properties }: { properties: Property[] }) {
  const [selected, setSelected] = useState(properties[0]?.id || ''),
    [blocks, setBlocks] = useState<
      { id: string; checkIn: string; checkOut: string; reason: string }[]
    >([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [rates, setRates] = useState<{ id: string; night: string; amount: number }[]>([]);
  async function load() {
    if (selected)
      try {
        setBlocks(await api(`/host/properties/${selected}/blocks`));
        setRates(await api(`/host/properties/${selected}/nightly-prices`));
      } catch (e) {
        setError((e as Error).message);
      }
  }
  useEffect(() => {
    void load();
  }, [selected]);
  async function block(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api(`/host/properties/${selected}/blocks`, { method: 'POST', body: JSON.stringify(f) });
      await load();
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel">
      <h2>Keep a little space for yourself.</h2>
      {!properties.length ? (
        <p className="page-subtitle">Create a listing before managing its calendar.</p>
      ) : (
        <>
          <label className="field">
            Choose a stay
            <select value={selected} onChange={(e) => setSelected(e.target.value)}>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
          <form className="form-stack" onSubmit={block}>
            <div className="date-grid">
              <label>
                From
                <input type="date" name="checkIn" required />
              </label>
              <label>
                Until (exclusive)
                <input type="date" name="checkOut" required />
              </label>
            </div>
            <label>
              Reason
              <input name="reason" defaultValue="Personal stay" maxLength={200} />
            </label>
            <button className="button" disabled={busy}>
              Block these dates
            </button>
          </form>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="detail-section">
            <h3 style={{ font: '25px Georgia' }}>A different rate for a special date.</h3>
            <form
              className="form-stack"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                setBusy(true);
                try {
                  await api(`/host/properties/${selected}/nightly-prices`, {
                    method: 'PUT',
                    body: JSON.stringify({
                      night: f.get('night'),
                      amount: Math.round(Number(f.get('amount')) * 100),
                    }),
                  });
                  await load();
                  setError('');
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="date-grid">
                <label>
                  Night
                  <input type="date" name="night" required />
                </label>
                <label>
                  Nightly price ({properties.find((p) => p.id === selected)?.currency || 'AED'})
                  <input name="amount" type="number" min="1" step="0.01" required />
                </label>
              </div>
              <button className="button button-outline" disabled={busy}>
                Set date-specific price
              </button>
            </form>
            {rates.map((r) => (
              <p key={r.id} className="page-subtitle">
                {r.night.slice(0, 10)} ·{' '}
                {money(r.amount, properties.find((p) => p.id === selected)?.currency || 'AED')}
              </p>
            ))}
          </div>
          {blocks.map((b) => (
            <div className="listing-row" key={b.id}>
              <div>
                <b>
                  {b.checkIn.slice(0, 10)} — {b.checkOut.slice(0, 10)}
                </b>
                <p>{b.reason}</p>
              </div>
              <button
                className="text-button"
                onClick={async () => {
                  try {
                    await api(`/host/properties/${selected}/blocks/${b.id}`, { method: 'DELETE' });
                    await load();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                Release
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
