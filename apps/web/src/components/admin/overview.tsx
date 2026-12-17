'use client';
import { useEffect, useState } from 'react';
import { Building2, CalendarCheck, ArrowUpRight, AlertCircle, CheckCircle2 } from 'lucide-react';
import { api, money } from '@/lib/client';
import { ErrorNotice, Empty, Refresh, Badge } from './control-ui';
type Options = {
  properties: { id: string; title: string; city: string }[];
  agencies: { id: string; name: string }[];
};
type Filters = { from: string; to: string; city: string; propertyId: string; agentId: string };
const blank: Filters = { from: '', to: '', city: '', propertyId: '', agentId: '' };
type Data = {
  financial: {
    currency: string;
    grossBookingValue: number;
    captured: number;
    platformFees: number;
    payoutsDue: number;
    refundsPending: number;
  }[];
  states: Record<string, number>;
  trends: { day: string; count: number }[];
  checkIns: number;
  checkOuts: number;
  upcomingBookings: number;
  checkouts: number;
  activeAirbnbReservations: number;
  airbnbCheckInsToday: number;
  airbnbCheckOutsToday: number;
  airbnbUnavailableListingsToday: number;
  occupiedRoomsToday: number;
  availableRoomsToday: number;
  mostBookedRooms: { propertyId: string; title: string; count: number }[];
  monthlyBookings: { month: string; count: number }[];
  monthlyRevenue: { month: string; totals: { currency: string; amount: number }[] }[];
  priceDifference: {
    month: string;
    currency: string;
    bookedAverageNightly: number;
    listedAverageNightly: number;
    difference: number;
    bookings: number;
  }[];
  properties: { status: string; _count: number }[];
  accounts: { role: string; active: boolean; _count: number }[];
  agencies: number;
  documents: number;
  expired: number;
  events: number;
  jobs: number;
  integrations: { name: string; health: string; lastError: string | null }[];
  recentActivities: {
    id: string;
    actor: string;
    action: string;
    target: string;
    createdAt: string;
  }[];
  definitions: { financial: string; agent: string; global: string };
};
function query(filters: Filters) {
  return new URLSearchParams(
    Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
  ).toString();
}
export function DashboardFilters({
  filters,
  setFilters,
  options,
  onApply,
  busy,
}: {
  filters: Filters;
  setFilters: (f: Filters) => void;
  options: Options;
  onApply: () => void;
  busy: boolean;
}) {
  function selectRange(days: number) {
    const end = new Date();
    const start = new Date(end);
    start.setDate(end.getDate() - days + 1);
    const iso = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    setFilters({ ...filters, from: iso(start), to: iso(end) });
  }
  return (
    <form
      className="dashboard-filters"
      onSubmit={(e) => {
        e.preventDefault();
        onApply();
      }}
    >
      <div className="dashboard-range-presets" aria-label="Date range presets">
        <button type="button" onClick={() => selectRange(1)}>
          Today
        </button>
        <button type="button" onClick={() => selectRange(7)}>
          Last 7 days
        </button>
        <button type="button" onClick={() => selectRange(30)}>
          Last 30 days
        </button>
        <button type="button" onClick={() => setFilters({ ...filters, from: '', to: '' })}>
          All time
        </button>
      </div>
      <label>
        From
        <input
          type="date"
          value={filters.from}
          onChange={(e) => setFilters({ ...filters, from: e.target.value })}
        />
      </label>
      <label>
        Through
        <input
          type="date"
          min={filters.from}
          value={filters.to}
          onChange={(e) => setFilters({ ...filters, to: e.target.value })}
        />
      </label>
      <label>
        City
        <select
          value={filters.city}
          onChange={(e) => setFilters({ ...filters, city: e.target.value })}
        >
          <option value="">All cities</option>
          {[...new Set(options.properties.map((p) => p.city))].sort().map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Property
        <select
          value={filters.propertyId}
          onChange={(e) => setFilters({ ...filters, propertyId: e.target.value })}
        >
          <option value="">All properties</option>
          {options.properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        Agency inventory
        <select
          value={filters.agentId}
          onChange={(e) => setFilters({ ...filters, agentId: e.target.value })}
        >
          <option value="">All agencies</option>
          {options.agencies.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <button className="button" disabled={busy}>
        Apply filters
      </button>
    </form>
  );
}
export function AdminOverview({ navigate }: { navigate: (tab: string) => void }) {
  const [data, setData] = useState<Data | null>(null),
    [filters, setFilters] = useState<Filters>(blank),
    [options, setOptions] = useState<Options>({ properties: [], agencies: [] }),
    [currency, setCurrency] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load(f = filters) {
    setBusy(true);
    try {
      const d = await api<Data>('/admin/dashboard?' + query(f));
      setData(d);
      setCurrency((c) =>
        d.financial.some((x) => x.currency === c) ? c : d.financial[0]?.currency || '',
      );
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load(blank);
    api<Options>('/admin/dashboard/options')
      .then(setOptions)
      .catch((e) => setError(e.message));
  }, []);
  const financial = data?.financial.find((f) => f.currency === currency);
  const states = data?.states || {},
    bookings = Object.values(states).reduce((s, n) => s + n, 0),
    bookingMonths = data?.monthlyBookings.slice(-12) || [],
    selectedRevenue =
      data?.monthlyRevenue
        .map((entry) => ({
          month: entry.month,
          amount: entry.totals.find((t) => t.currency === currency)?.amount || 0,
        }))
        .slice(-12) || [],
    priceMonths =
      data?.priceDifference.filter((entry) => entry.currency === currency).slice(-12) || [],
    maxRoomCount = Math.max(...(data?.mostBookedRooms.map((room) => room.count) || []), 1),
    maxMonthCount = Math.max(...bookingMonths.map((entry) => entry.count), 1),
    maxRevenue = Math.max(...selectedRevenue.map((entry) => entry.amount), 1),
    maxPriceDifference = Math.max(...priceMonths.map((entry) => Math.abs(entry.difference)), 1),
    peakMonth = bookingMonths.reduce<{ month: string; count: number } | null>(
      (peak, entry) => (!peak || entry.count > peak.count ? entry : peak),
      null,
    );
  return (
    <>
      <div className="admin-welcome">
        <div>
          <span className="eyebrow">YOUR MARKETPLACE AT A GLANCE</span>
          <h2>Everything in view.</h2>
          <p>Monitor stays, partners, and the work that needs your attention.</p>
        </div>
        <Refresh onClick={() => void load()} />
      </div>
      <DashboardFilters
        filters={filters}
        setFilters={setFilters}
        options={options}
        onApply={() => void load()}
        busy={busy}
      />
      <ErrorNotice error={error} />
      {!data ? (
        <div className="loading-line">Loading marketplace activity…</div>
      ) : (
        <>
          <div className="dashboard-summary-heading">
            <div>
              <h3>Booking and revenue summary</h3>
              <p>Based on your selected dates and listing filters.</p>
            </div>
            {data.financial.length > 0 && (
              <label>
                Currency{' '}
                <select
                  aria-label="Dashboard currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  {data.financial.map((f) => (
                    <option key={f.currency}>{f.currency}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <section className="panel" aria-label="Airbnb iCal activity">
            <h3>Airbnb calendar activity</h3>
            <p>
              {data.activeAirbnbReservations} active iCal date blocks · {data.airbnbCheckInsToday} block start dates · {data.airbnbCheckOutsToday} block end dates
            </p>
            <p>{data.occupiedRoomsToday} confirmed Roam rooms occupied today · {data.airbnbUnavailableListingsToday} listings blocked by Airbnb dates · {data.availableRoomsToday} listings not occupied or blocked</p>
            <small>iCal does not provide guest names, payment status, or cancellation reason. Calendar date blocks are kept separate from confirmed Roam reservations.</small>
          </section>
          <div className="overview-metrics overview-metrics-five">
            {[
              {
                label: 'Total bookings',
                value: bookings.toLocaleString(),
                detail: 'All booking statuses',
                icon: CalendarCheck,
                tab: 'Reservations',
              },
              {
                label: 'Upcoming bookings',
                value: (data.upcomingBookings || 0).toLocaleString(),
                detail: 'Future confirmed stays',
                icon: CalendarCheck,
                tab: 'Reservations',
              },
              {
                label: 'Check-outs today',
                value: (data.checkouts || 0).toLocaleString(),
                detail: 'Confirmed stays',
                icon: CalendarCheck,
                tab: 'Today & Upcoming',
              },
              {
                label: 'Revenue',
                value: financial ? money(financial.captured, financial.currency) : 'Restricted',
                detail: 'Captured payments',
                icon: ArrowUpRight,
                tab: 'Payments',
              },
              {
                label: 'Gross profit',
                value: financial ? money(financial.platformFees, financial.currency) : 'Restricted',
                detail: 'Platform fees before refunds',
                icon: ArrowUpRight,
                tab: 'Payments',
              },
            ].map((item) => (
              <button
                className="overview-metric"
                key={item.label}
                onClick={() => navigate(item.tab)}
              >
                <div>
                  <span>{item.label}</span>
                  <item.icon size={19} />
                </div>
                <strong>{item.value}</strong>
                <small>
                  {item.detail}
                  <ArrowUpRight size={14} />
                </small>
              </button>
            ))}
          </div>
          {financial && (
            <p className="dashboard-finance-note">
              Gross profit is platform commission plus guest service fees, before operating expenses
              and refunds. {data.definitions.agent}
            </p>
          )}
          <div className="dashboard-chart-grid">
            <section className="panel dashboard-chart-panel">
              <div className="control-heading">
                <div>
                  <h3>Most booked rooms</h3>
                  <p>Confirmed and completed reservations</p>
                </div>
                <Building2 size={19} />
              </div>
              {data.mostBookedRooms.length ? (
                <div
                  className="ranked-bars"
                  role="img"
                  aria-label={data.mostBookedRooms
                    .map((r) => `${r.title}: ${r.count} bookings`)
                    .join('; ')}
                >
                  {data.mostBookedRooms.map((room) => (
                    <div className="ranked-bar-row" key={room.propertyId}>
                      <span title={room.title}>{room.title}</span>
                      <div>
                        <i
                          style={{ width: `${Math.max(4, (room.count / maxRoomCount) * 100)}%` }}
                        />
                      </div>
                      <b>{room.count}</b>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>No booked rooms in this selection.</Empty>
              )}
            </section>
            <section className="panel dashboard-chart-panel">
              <div className="control-heading">
                <div>
                  <h3>Most booked month</h3>
                  <p>
                    {peakMonth
                      ? `Peak: ${new Date(`${peakMonth.month}-01T00:00:00`).toLocaleDateString('en', { month: 'long', year: 'numeric' })} · ${peakMonth.count} bookings`
                      : 'Bookings grouped by check-in month'}
                  </p>
                </div>
                <CalendarCheck size={19} />
              </div>
              {bookingMonths.length ? (
                <div
                  className="dashboard-month-bars"
                  role="img"
                  aria-label={bookingMonths
                    .map((m) => `${m.month}: ${m.count} bookings`)
                    .join('; ')}
                >
                  {bookingMonths.map((entry) => (
                    <div key={entry.month} title={`${entry.month}: ${entry.count} bookings`}>
                      <b>{entry.count}</b>
                      <i
                        style={{ height: `${Math.max(5, (entry.count / maxMonthCount) * 100)}%` }}
                      />
                      <small>{entry.month.slice(2)}</small>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>No booked months in this selection.</Empty>
              )}
            </section>
            <section className="panel dashboard-chart-panel">
              <div className="control-heading">
                <div>
                  <h3>Total revenue</h3>
                  <p>Captured payments by month · {currency || 'no finance access'}</p>
                </div>
                <ArrowUpRight size={19} />
              </div>
              {selectedRevenue.some((m) => m.amount > 0) ? (
                <div
                  className="dashboard-month-bars"
                  role="img"
                  aria-label={selectedRevenue
                    .map((m) => `${m.month}: ${money(m.amount, currency)}`)
                    .join('; ')}
                >
                  {selectedRevenue.map((entry) => (
                    <div
                      key={entry.month}
                      title={`${entry.month}: ${money(entry.amount, currency)}`}
                    >
                      <b>{entry.amount ? money(entry.amount, currency) : ''}</b>
                      <i
                        style={{
                          height: `${Math.max(entry.amount ? 5 : 0, (entry.amount / maxRevenue) * 100)}%`,
                        }}
                      />
                      <small>{entry.month.slice(2)}</small>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>
                  No captured revenue in this selection or finance access is not assigned.
                </Empty>
              )}
            </section>
            <section className="panel dashboard-chart-panel">
              <div className="control-heading">
                <div>
                  <h3>Price difference</h3>
                  <p>Booked nightly rate compared with current listing rate · {currency}</p>
                </div>
                <ArrowUpRight size={19} />
              </div>
              {priceMonths.length ? (
                <div
                  className="price-difference-list"
                  role="img"
                  aria-label={priceMonths
                    .map(
                      (p) =>
                        `${p.month}: booked ${money(p.bookedAverageNightly, currency)}, listing ${money(p.listedAverageNightly, currency)}`,
                    )
                    .join('; ')}
                >
                  {priceMonths.map((entry) => (
                    <div className="price-difference-row" key={`${entry.month}-${entry.currency}`}>
                      <span>{entry.month}</span>
                      <div>
                        <i
                          style={{
                            width: `${Math.max(3, (Math.abs(entry.difference) / maxPriceDifference) * 100)}%`,
                          }}
                          className={entry.difference < 0 ? 'below-listing' : ''}
                        />
                      </div>
                      <strong>
                        {entry.difference > 0 ? '+' : ''}
                        {money(entry.difference, currency)}
                      </strong>
                      <small>
                        booked {money(entry.bookedAverageNightly, currency)} · listed{' '}
                        {money(entry.listedAverageNightly, currency)}
                      </small>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>No price comparisons in this selection.</Empty>
              )}
            </section>
          </div>
          <details className="panel dashboard-definitions">
            <summary>How these figures are calculated</summary>
            <p>{data.definitions.financial}</p>
            <p>
              Price difference compares the snapshotted average nightly booking rate with each
              listing’s current base nightly rate. It does not include cleaning fees or taxes.
            </p>
          </details>
          <div className="overview-columns">
            <section className="panel attention-panel">
              <h3>Needs attention</h3>
              {[
                {
                  label: 'Bookings awaiting host approval',
                  value: states.PENDING_APPROVAL || 0,
                  tab: 'Reservations',
                },
                { label: 'Documents awaiting review', value: data.documents, tab: 'Documents' },
                { label: 'Expired verified documents', value: data.expired, tab: 'Documents' },
                { label: 'Webhook processing errors', value: data.events, tab: 'Operations' },
                { label: 'Queue failures to retry', value: data.jobs, tab: 'Operations' },
              ].map((a) => (
                <button key={a.label} onClick={() => navigate(a.tab)}>
                  <span>
                    {a.value > 0 ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />} {a.label}
                  </span>
                  <strong>{a.value}</strong>
                  <ArrowUpRight size={14} />
                </button>
              ))}
            </section>
          </div>
          <div className="overview-columns">
            <section className="panel">
              <h3>Booking lifecycle</h3>
              <div className="lifecycle-list">
                {Object.entries(states).map(([s, n]) => (
                  <div key={s}>
                    <Badge value={s} />
                    <strong>{n}</strong>
                  </div>
                ))}
              </div>
              {!bookings && <Empty>No reservations in this period.</Empty>}
            </section>
            <section className="panel">
              <h3>Connected services</h3>
              {data.integrations.length ? (
                data.integrations.map((i) => (
                  <div className="control-record" key={i.name}>
                    <strong>{i.name}</strong>
                    <Badge value={i.health} />
                  </div>
                ))
              ) : (
                <Empty>Register a supported provider in the API hub.</Empty>
              )}
              <small>{data.agencies} approved agencies across the platform</small>
            </section>
          </div>
          <section className="panel dashboard-activity">
            <div className="control-heading">
              <div>
                <h3>Recent administrator activity</h3>
                <p>Latest recorded changes across the control center.</p>
              </div>
              <button className="text-button" onClick={() => navigate('Audit log')}>
                View audit log <ArrowUpRight size={14} />
              </button>
            </div>
            {data.recentActivities.length ? (
              <div className="dashboard-activity-list">
                {data.recentActivities.map((activity) => (
                  <div key={activity.id}>
                    <span>
                      <strong>{activity.actor}</strong> ·{' '}
                      {activity.action.replaceAll('_', ' ').toLowerCase()}
                    </span>
                    <small>
                      {activity.target} · {new Date(activity.createdAt).toLocaleString()}
                    </small>
                  </div>
                ))}
              </div>
            ) : (
              <Empty>No administrator activity has been recorded yet.</Empty>
            )}
          </section>
          <p className="dashboard-definition">{data.definitions.global}</p>
        </>
      )}
    </>
  );
}
export function AdminReports() {
  const [filters, setFilters] = useState<Filters>(blank),
    [options, setOptions] = useState<Options>({ properties: [], agencies: [] }),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Options>('/admin/reports/options')
      .then(setOptions)
      .catch((e) => setError(e.message));
  }, []);
  async function download() {
    setBusy(true);
    try {
      const r = await fetch('/api/v1/admin/reports/bookings?' + query(filters), {
        credentials: 'include',
      });
      if (!r.ok) {
        const p = await r.json();
        throw Error(p.detail || 'Report unavailable');
      }
      const url = URL.createObjectURL(await r.blob()),
        a = document.createElement('a');
      a.href = url;
      a.download = 'bookings.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h2>Reports & exports</h2>
      <p className="page-subtitle">
        Filter by booking creation date, location, property, and assigned agency inventory.
      </p>
      <DashboardFilters
        filters={filters}
        setFilters={setFilters}
        options={options}
        onApply={() => void download()}
        busy={busy}
      />
      <ErrorNotice error={error} />
      <div className="panel">
        <h3>Reservation statement</h3>
        <p>
          Download up to 10,000 reservations with booking state, stay dates, currency, gross booking
          value and host net amount. Monetary fields use integer minor units. Exporting is recorded
          in the audit log.
        </p>
        <button className="button" disabled={busy} onClick={() => void download()}>
          Download bookings CSV
        </button>
        <p className="page-subtitle">
          Agency filters refer to current inventory assignments. They do not represent historical
          agency booking commissions.
        </p>
      </div>
    </>
  );
}
