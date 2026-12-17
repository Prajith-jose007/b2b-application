'use client';
import { useEffect, useState } from 'react';
import type { Booking } from '@rental/types';
import { api } from '@/lib/client';
import { useSession } from '@/components/session';
import { useCurrency } from '@/components/currency';
import { Protected } from '@/components/protected';
import { EmptyState } from '@rental/ui';
import { Checkout } from '@/components/checkout';
import Link from 'next/link';
import { X, ArrowUpRight, DoorOpen, KeyRound, MapPin, Wifi } from 'lucide-react';
type Trip = Booking & {
  lockboxCode?: string;
  checkedInAt?: string | null;
  checkoutSubmittedAt?: string | null;
  reviews?: { id: string }[];
  property: Booking['property'] & { roomNumber?: string; wifiNetwork?: string; wifiPassword?: string; equipmentGuide?: string; guestRules?: string; checkInVideoUrl?: string | null };
};
function propertyToday(timezone: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
export default function Trips() {
  return (
    <Protected>
      <TripsContent />
    </Protected>
  );
}
function TripsContent() {
  const { user } = useSession(),
    { format } = useCurrency(),
    [trips, setTrips] = useState<Trip[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [tab, setTab] = useState('All trips'),
    [checkout, setCheckout] = useState<string | null>(null),
    [busy, setBusy] = useState<string | null>(null),
    [damageDescriptions, setDamageDescriptions] = useState<Record<string, string>>({}),
    [review, setReview] = useState<string | null>(null);
  async function load() {
    try {
      setTrips(await api<Booking[]>('/bookings'));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (user) {
      void load();
      const timer = setInterval(() => void load(), 10000);
      return () => clearInterval(timer);
    }
  }, [user]);
  async function cancel(id: string) {
    if (!window.confirm('Cancel this reservation? Eligible captured payments will be refunded.'))
      return;
    setBusy(id);
    try {
      await api(`/bookings/${id}/cancel`, { method: 'POST' });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function submitCheckout(id: string) {
    setBusy(id);
    try {
      await api(`/bookings/${id}/checkout`, {
        method: 'POST',
        body: JSON.stringify({ damageDescription: damageDescriptions[id] || undefined }),
      });
      setDamageDescriptions((current) => ({ ...current, [id]: '' }));
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const visible = trips.filter(
    (b) =>
      tab === 'All trips' ||
      (tab === 'Upcoming'
        ? ['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED'].includes(b.state) && !b.checkoutSubmittedAt
        : !!b.checkoutSubmittedAt || ['COMPLETED', 'CANCELLED', 'EXPIRED', 'DECLINED', 'FAILED'].includes(b.state)),
  );
  return (
    <div className="page-container">
      <div className="page-heading">
        <div>
          <div className="eyebrow">THE PLACES YOU&apos;LL GO</div>
          <h1 className="page-title">Your next chapter.</h1>
          <p className="page-subtitle">All your stays, in one place.</p>
        </div>
        <Link href="/" className="button button-outline">
          Find another somewhere <ArrowUpRight size={15} />
        </Link>
      </div>
      <div className="tabs">
        {['All trips', 'Upcoming', 'Past & cancelled'].map((t) => (
          <button className={tab === t ? 'active' : ''} key={t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {loading ? (
        <div className="skeleton" />
      ) : !visible.length ? (
        <EmptyState title="Your next adventure is waiting.">
          <p>Find a place you love and it will appear here.</p>
          <Link href="/" className="button">
            Find holiday homes
          </Link>
        </EmptyState>
      ) : (
        <div className="trip-list">
          {visible.map((b) => (
            <article className="trip-card" key={b.id}>
              <img src={b.property.images[0]} alt={b.property.title} />
              <div className="trip-content">
                <span className={`badge ${b.state.toLowerCase()}`}>
                  {b.state.replaceAll('_', ' ')}
                </span>
                <h2>{b.property.title}</h2>
                <p>
                  {b.property.city} · {b.checkIn.slice(0, 10)} — {b.checkOut.slice(0, 10)}
                  <br />
                  {b.guests} guests · {format(b.total, b.currency)} total
                </p>
                {b.state === 'CONFIRMED' && (
                  <section className="guest-self-checkin" aria-label="Self check-in information">
                    <div className="guest-self-checkin-heading"><DoorOpen size={19} /><div><strong>Self check-in</strong><span>{b.lockboxCode && b.lockboxCode !== '0000' ? 'Your arrival instructions are ready' : 'Instructions unlock on check-in day'}</span></div></div>
                    {b.lockboxCode && b.lockboxCode !== '0000' ? <div className="guest-self-checkin-details">
                      {b.property.roomNumber && <p><strong>Room / apartment</strong><span>{b.property.roomNumber}</span></p>}
                      <p><strong><KeyRound size={15} /> Door lock code</strong><span className="guest-door-code">{b.lockboxCode}</span></p>
                      {(b.property.wifiNetwork || b.property.wifiPassword) && <p><strong><Wifi size={15} /> Wi-Fi</strong><span>{b.property.wifiNetwork || 'Network not provided'}{b.property.wifiPassword ? ` · Password: ${b.property.wifiPassword}` : ''}</span></p>}
                      <p><strong><MapPin size={15} /> Location</strong><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.property.latitude},${b.property.longitude}`)}&hl=en`} target="_blank" rel="noreferrer">Open directions <ArrowUpRight size={13} /></a></p>
                      {b.property.checkInVideoUrl && <p><strong>Check-in video</strong><a href={b.property.checkInVideoUrl} target="_blank" rel="noreferrer">Watch instructions <ArrowUpRight size={13} /></a></p>}
                      {b.property.equipmentGuide && <p><strong>Equipment guide</strong><span>{b.property.equipmentGuide}</span></p>}
                      {b.property.guestRules && <p><strong>House rules</strong><span>{b.property.guestRules}</span></p>}
                    </div> : <p className="guest-self-checkin-note">We’ll show your room number and door code here on check-in day. You’ll also receive the instructions in your Roam messages.</p>}
                  </section>
                )}
                {b.state === 'PENDING_APPROVAL' && (
                  <p>
                    Your host is reviewing the request. We&apos;ll confirm after approval and
                    payment verification.
                  </p>
                )}
                {b.state === 'CONFIRMED' && b.checkedInAt && !b.checkoutSubmittedAt &&
                  propertyToday(b.property.timezone) >= b.checkOut.slice(0, 10) && (
                    <div className="checkout-submission">
                      <label>
                        Report any damage (optional)
                        <textarea
                          value={damageDescriptions[b.id] || ''}
                          maxLength={2000}
                          placeholder="Describe anything damaged or missing during your stay."
                          onChange={(e) => setDamageDescriptions((current) => ({ ...current, [b.id]: e.target.value }))}
                        />
                      </label>
                      <button className="button" disabled={busy === b.id} onClick={() => void submitCheckout(b.id)}>
                        {busy === b.id ? 'Submitting…' : 'Submit checkout'}
                      </button>
                    </div>
                  )}
                {b.checkoutSubmittedAt && <p className="notice">Checkout submitted. Thank you.</p>}
                {b.state === 'PENDING_PAYMENT' && (
                  <p>This stay is unconfirmed. Complete secure online payment before your hold expires.</p>
                )}
                <div className="trip-actions">
                  {b.state === 'PENDING_PAYMENT' &&
                    b.expiresAt &&
                    new Date(b.expiresAt) > new Date() && (
                      <button className="button" onClick={() => setCheckout(b.id)}>
                        Continue checkout
                      </button>
                    )}
                  <Link href={`/trips/${b.id}/itinerary`} className="text-button">
                    Trip itinerary
                  </Link>
                  <Link href="/messages" className="text-button">
                    Message your host
                  </Link>
                  {(b.state === 'COMPLETED' || !!b.checkoutSubmittedAt) && !b.reviews?.length && (
                    <button className="text-button" onClick={() => setReview(b.id)}>
                      Review your stay
                    </button>
                  )}
                  <Link href={`/properties/${b.propertyId}`} className="text-button">
                    View stay
                  </Link>
                  {['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED'].includes(b.state) && (
                    <button
                      className="text-button"
                      disabled={busy === b.id}
                      onClick={() => void cancel(b.id)}
                    >
                      Cancel reservation
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {review && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Review your stay"
        >
          <div className="modal">
            <button
              className="modal-close"
              onClick={() => setReview(null)}
              aria-label="Close review"
            >
              <X size={18} />
            </button>
            <h2 className="page-title">Tell your story.</h2>
            <form
              className="form-stack"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                try {
                  await api(`/bookings/${review}/reviews`, {
                    method: 'POST',
                    body: JSON.stringify({ rating: Number(f.get('rating')), body: f.get('body') }),
                  });
                  setReview(null);
                  await load();
                } catch (e) {
                  setError((e as Error).message);
                  setReview(null);
                }
              }}
            >
              <label>
                Your rating
                <select name="rating">
                  {[5, 4, 3, 2, 1].map((r) => (
                    <option key={r} value={r}>
                      {r} / 5
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Your experience
                <textarea name="body" required minLength={10} maxLength={2000} />
              </label>
              <button className="button">Publish review</button>
            </form>
          </div>
        </div>
      )}
      {checkout && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Secure checkout"
        >
          <div className="modal">
            <button
              className="modal-close"
              onClick={() => setCheckout(null)}
              aria-label="Close checkout"
            >
              <X size={18} />
            </button>
            <h2 className="page-title">Almost somewhere.</h2>
            <p className="page-subtitle">Payment is securely processed by Stripe.</p>
            <Checkout bookingId={checkout} />
          </div>
        </div>
      )}
    </div>
  );
}
