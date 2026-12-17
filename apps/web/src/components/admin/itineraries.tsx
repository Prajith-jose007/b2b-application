'use client';
import { useEffect, useState } from 'react';
import type { Booking, Itinerary, ItineraryDay, ItinerarySummary } from '@rental/types';
import { UAE_LOCATIONS } from '@rental/types';
import { api } from '@/lib/client';
import { Plus, X, Trash2, Copy, MapPin } from 'lucide-react';
import Link from 'next/link';
const newDay = (): ItineraryDay => ({
  title: '',
  description: '',
  activities: [{ title: '', time: '', description: '', location: '', durationMinutes: 60 }],
});
export function AdminItineraries({ initialBookingId }: { initialBookingId?: string }) {
  const [plans, setPlans] = useState<ItinerarySummary[]>([]),
    [bookings, setBookings] = useState<Booking[]>([]),
    [editing, setEditing] = useState<Itinerary | null | undefined>(undefined),
    [duplicate, setDuplicate] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    try {
      const [p, b] = await Promise.all([
        api<ItinerarySummary[]>('/admin/itineraries'),
        api<Booking[]>('/admin/bookings'),
      ]);
      setPlans(p);
      setBookings(b);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
    if (initialBookingId) setEditing(null);
  }, [initialBookingId]);
  async function open(id: string, copy = false) {
    setBusy(true);
    try {
      setEditing(await api(`/admin/itineraries/${id}`));
      setDuplicate(copy);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function status(p: ItinerarySummary, value: string) {
    if (
      value === 'ARCHIVED' &&
      !window.confirm('Archive this itinerary? It will no longer be visible to guests.')
    )
      return;
    setBusy(true);
    try {
      await api(`/admin/itineraries/${p.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: value, version: p.version }),
      });
      await load();
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h2 className="section-title">Every day, thoughtfully planned.</h2>
          <p className="page-subtitle">
            Create public travel ideas or private plans for a guest’s reservation.
          </p>
        </div>
        <button
          className="button"
          onClick={() => {
            setEditing(null);
            setDuplicate(false);
          }}
        >
          <Plus size={16} />
          Create itinerary
        </button>
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {!plans.length ? (
        <div className="empty-state">
          <h2>Your first itinerary starts here.</h2>
          <p>Add days, activities, locations, and local times. Publish when the plan is ready.</p>
        </div>
      ) : (
        <div className="admin-itinerary-grid">
          {plans.map((p) => (
            <article key={p.id} className="panel itinerary-admin-card">
              {p.coverImage && <img className="itinerary-cover" src={p.coverImage} alt={p.title} />}
              <div className="itinerary-meta">
                <span className={`badge ${p.status.toLowerCase()}`}>{p.status}</span>
                <span className="badge">
                  {p.visibility === 'PUBLIC' ? 'Public' : 'Booking only'}
                </span>
              </div>
              <h3>{p.title}</h3>
              <p className="page-subtitle">
                <MapPin size={13} style={{ display: 'inline' }} /> {p.destination} · {p.dayCount}{' '}
                day{p.dayCount === 1 ? '' : 's'}
              </p>
              {p.booking && (
                <p className="page-subtitle">
                  For {p.booking.guest.name} · {p.booking.property.title}
                </p>
              )}
              <div className="trip-actions">
                <button className="text-button" disabled={busy} onClick={() => void open(p.id)}>
                  Edit itinerary
                </button>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => void open(p.id, true)}
                >
                  <Copy size={13} />
                  Duplicate
                </button>
                {p.status !== 'PUBLISHED' ? (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => void status(p, 'PUBLISHED')}
                  >
                    Publish itinerary
                  </button>
                ) : (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => void status(p, 'DRAFT')}
                  >
                    Unpublish
                  </button>
                )}
                {p.status !== 'ARCHIVED' && (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => void status(p, 'ARCHIVED')}
                  >
                    Archive
                  </button>
                )}
                {p.status === 'PUBLISHED' && p.visibility === 'PUBLIC' && (
                  <Link className="text-button" href={`/itineraries/${p.id}`}>
                    View public plan ↗
                  </Link>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {editing !== undefined && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={editing && !duplicate ? 'Edit itinerary' : 'Create itinerary'}
        >
          <div className="modal itinerary-modal">
            <button
              className="modal-close"
              aria-label="Close itinerary editor"
              onClick={() => setEditing(undefined)}
            >
              <X size={18} />
            </button>
            <ItineraryEditor
              initial={editing}
              initialBookingId={initialBookingId}
              duplicate={duplicate}
              bookings={bookings}
              done={() => {
                setEditing(undefined);
                void load();
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}
function ItineraryEditor({
  initial,
  duplicate,
  bookings,
  done,
  initialBookingId,
}: {
  initial: Itinerary | null;
  initialBookingId?: string;
  duplicate: boolean;
  bookings: Booking[];
  done: () => void;
}) {
  const [title, setTitle] = useState(
      initial ? `${initial.title}${duplicate ? ' (copy)' : ''}`.slice(0, 150) : '',
    ),
    [summary, setSummary] = useState(initial?.summary || ''),
    [destination, setDestination] = useState(initial?.destination || 'Dubai'),
    [country, setCountry] = useState(initial?.country || 'United Arab Emirates'),
    [cover, setCover] = useState(initial?.coverImage || ''),
    [visibility, setVisibility] = useState(
      initial?.visibility || (initialBookingId ? 'BOOKING' : 'PUBLIC'),
    ),
    [bookingId, setBookingId] = useState(initial?.bookingId || initialBookingId || ''),
    [days, setDays] = useState<ItineraryDay[]>(initial?.days || [newDay()]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const editing = !!initial && !duplicate,
    locked = editing && initial.status === 'PUBLISHED';
  function updateDay(index: number, key: 'title' | 'description', value: string) {
    setDays((d) => d.map((day, i) => (i === index ? { ...day, [key]: value } : day)));
  }
  function updateActivity(
    dayIndex: number,
    index: number,
    key: string,
    value: string | number | null,
  ) {
    setDays((d) =>
      d.map((day, i) =>
        i === dayIndex
          ? {
              ...day,
              activities: day.activities.map((a, j) => (j === index ? { ...a, [key]: value } : a)),
            }
          : day,
      ),
    );
  }
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const data = new FormData();
      data.append('file', file);
      setCover((await api<{ url: string }>('/media/images', { method: 'POST', body: data })).url);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const data = {
      title,
      summary,
      destination,
      country,
      coverImage: cover || null,
      visibility,
      bookingId: visibility === 'BOOKING' ? bookingId : null,
      days: days.map((d) => ({
        title: d.title,
        description: d.description,
        activities: d.activities.map((a) => ({
          time: a.time,
          title: a.title,
          description: a.description,
          location: a.location,
          durationMinutes: a.durationMinutes || null,
        })),
      })),
      ...(editing ? { version: initial.version } : {}),
    };
    try {
      await api(editing ? `/admin/itineraries/${initial.id}` : '/admin/itineraries', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(data),
      });
      done();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="eyebrow">THE DETAILS MAKE THE JOURNEY</div>
      <h2 className="page-title">{editing ? 'Edit itinerary.' : 'Create an itinerary.'}</h2>
      <p className="page-subtitle">
        Times are local at each activity’s location. New plans stay in draft until published.
      </p>
      <form className="form-stack" onSubmit={save}>
        <div className="form-grid">
          <label className="full">
            Itinerary title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              minLength={5}
              maxLength={150}
            />
          </label>
          <label className="full">
            Plan summary
            <textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              required
              minLength={20}
              maxLength={2000}
            />
          </label>
          <label>
            Destination
            <input
              list="itinerary-cities"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              required
              minLength={2}
            />
            <datalist id="itinerary-cities">
              {UAE_LOCATIONS.map((l) => (
                <option value={l.city} key={l.city} />
              ))}
            </datalist>
          </label>
          <label>
            Country
            <input
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              required
              minLength={2}
            />
          </label>
          <label>
            Audience
            <select
              aria-label="Itinerary audience"
              value={visibility}
              onChange={(e) => {
                setVisibility(e.target.value as 'PUBLIC' | 'BOOKING');
                setBookingId('');
              }}
              disabled={locked}
            >
              <option value="PUBLIC">Public travel itinerary</option>
              <option value="BOOKING">Booking-specific guest plan</option>
            </select>
          </label>
          {visibility === 'BOOKING' && (
            <label>
              Guest booking
              <select
                aria-label="Guest booking"
                value={bookingId}
                onChange={(e) => setBookingId(e.target.value)}
                disabled={locked}
                required
              >
                <option value="">Choose a reservation</option>
                {initial?.bookingId && !bookings.some((b) => b.id === initial.bookingId) && (
                  <option value={initial.bookingId}>
                    Current reservation · {initial.booking?.guest.name}
                  </option>
                )}
                {bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.guest?.name || b.guestId} · {b.property.title} · {b.checkIn.slice(0, 10)} ·{' '}
                    {b.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="full">
            Cover image URL
            <input
              value={cover}
              onChange={(e) => setCover(e.target.value)}
              placeholder="Optional image URL"
            />
          </label>
          <label className="full">
            Upload cover photo
            <input
              aria-label="Upload itinerary cover"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(e) => void upload(e.target.files?.[0])}
            />
          </label>
          {cover && (
            <div className="full">
              <img className="itinerary-editor-cover" src={cover} alt="Itinerary cover preview" />
              <button type="button" className="text-button" onClick={() => setCover('')}>
                Remove cover photo
              </button>
            </div>
          )}
        </div>
        {days.map((day, i) => (
          <section className="itinerary-day-editor" key={i}>
            <div className="page-heading">
              <h3>Day {i + 1}</h3>
              <div className="trip-actions">
                {i > 0 && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      setDays((d) => {
                        const next = [...d];
                        [next[i - 1], next[i]] = [next[i], next[i - 1]];
                        return next;
                      })
                    }
                  >
                    Move up
                  </button>
                )}
                {days.length > 1 && (
                  <button
                    type="button"
                    className="text-button"
                    aria-label={`Remove day ${i + 1}`}
                    onClick={() => setDays((d) => d.filter((_, j) => j !== i))}
                  >
                    <Trash2 size={14} />
                    Remove day
                  </button>
                )}
              </div>
            </div>
            <label>
              Day title
              <input
                aria-label={`Day ${i + 1} title`}
                value={day.title}
                onChange={(e) => updateDay(i, 'title', e.target.value)}
                required
                minLength={3}
                maxLength={120}
              />
            </label>
            <label>
              Day notes
              <textarea
                aria-label={`Day ${i + 1} notes`}
                value={day.description}
                onChange={(e) => updateDay(i, 'description', e.target.value)}
                maxLength={1000}
              />
            </label>
            {day.activities.map((a, j) => (
              <div className="activity-editor" key={j}>
                <div className="activity-number">Activity {j + 1}</div>
                <div className="form-grid">
                  <label>
                    Activity title
                    <input
                      aria-label={`Day ${i + 1} activity ${j + 1} title`}
                      value={a.title}
                      onChange={(e) => updateActivity(i, j, 'title', e.target.value)}
                      required
                      minLength={3}
                      maxLength={150}
                    />
                  </label>
                  <label>
                    Local start time
                    <input
                      aria-label={`Day ${i + 1} activity ${j + 1} time`}
                      type="time"
                      value={a.time}
                      onChange={(e) => updateActivity(i, j, 'time', e.target.value)}
                    />
                  </label>
                  <label>
                    Location
                    <input
                      aria-label={`Day ${i + 1} activity ${j + 1} location`}
                      value={a.location}
                      onChange={(e) => updateActivity(i, j, 'location', e.target.value)}
                      maxLength={200}
                    />
                  </label>
                  <label>
                    Duration (minutes)
                    <input
                      type="number"
                      min={5}
                      max={1440}
                      value={a.durationMinutes || ''}
                      onChange={(e) =>
                        updateActivity(
                          i,
                          j,
                          'durationMinutes',
                          e.target.value ? Number(e.target.value) : null,
                        )
                      }
                    />
                  </label>
                  <label className="full">
                    Activity notes
                    <textarea
                      aria-label={`Day ${i + 1} activity ${j + 1} notes`}
                      value={a.description}
                      onChange={(e) => updateActivity(i, j, 'description', e.target.value)}
                      maxLength={600}
                    />
                  </label>
                </div>
                <div className="trip-actions">
                  {j > 0 && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() =>
                        setDays((d) =>
                          d.map((day, k) => {
                            if (k !== i) return day;
                            const next = [...day.activities];
                            [next[j - 1], next[j]] = [next[j], next[j - 1]];
                            return { ...day, activities: next };
                          }),
                        )
                      }
                    >
                      Move activity up
                    </button>
                  )}
                  {day.activities.length > 1 && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() =>
                        setDays((d) =>
                          d.map((day, k) =>
                            k === i
                              ? { ...day, activities: day.activities.filter((_, a) => a !== j) }
                              : day,
                          ),
                        )
                      }
                    >
                      Remove activity
                    </button>
                  )}
                </div>
              </div>
            ))}
            <button
              type="button"
              className="button button-outline"
              disabled={day.activities.length >= 12}
              onClick={() =>
                setDays((d) =>
                  d.map((day, j) =>
                    j === i
                      ? {
                          ...day,
                          activities: [
                            ...day.activities,
                            {
                              title: '',
                              time: '',
                              description: '',
                              location: '',
                              durationMinutes: 60,
                            },
                          ],
                        }
                      : day,
                  ),
                )
              }
            >
              Add activity to day {i + 1}
            </button>
          </section>
        ))}
        <button
          type="button"
          className="button button-outline"
          disabled={days.length >= 14}
          onClick={() => setDays((d) => [...d, newDay()])}
        >
          <Plus size={15} />
          Add day
        </button>
        {locked && (
          <p className="page-subtitle">
            Unpublish before changing this plan’s audience or assigned booking.
          </p>
        )}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        <button className="button" disabled={busy}>
          {busy ? 'Saving…' : editing ? 'Save itinerary' : 'Save draft itinerary'}
        </button>
      </form>
    </>
  );
}
