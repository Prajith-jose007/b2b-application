'use client';
import { useEffect, useState, use } from 'react';
import Link from 'next/link';
import type { Itinerary } from '@rental/types';
import { Protected } from '@/components/protected';
import { ItineraryView } from '@/components/itinerary-view';
import { api } from '@/lib/client';
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Protected>
      <BookingPlan id={id} />
    </Protected>
  );
}
function BookingPlan({ id }: { id: string }) {
  const [plans, setPlans] = useState<Itinerary[]>([]),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    api<Itinerary[]>(`/bookings/${id}/itineraries`)
      .then((p) => {
        if (active) setPlans(p);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);
  return (
    <div className="page-container itinerary-page">
      <Link className="back-link" href="/trips">
        ← My bookings
      </Link>
      {loading ? (
        <div className="skeleton" />
      ) : error ? (
        <div className="notice error" role="alert">
          {error}
        </div>
      ) : !plans.length ? (
        <div className="empty-state">
          <h1 className="page-title">Your itinerary is taking shape.</h1>
          <p>The team hasn’t published a plan for this booking yet.</p>
        </div>
      ) : (
        plans.map((p) => <ItineraryView key={p.id} plan={p} />)
      )}
    </div>
  );
}
