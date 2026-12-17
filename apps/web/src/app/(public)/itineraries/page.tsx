import Link from 'next/link';
import type { ItinerarySummary } from '@rental/types';
import { MapPin, ArrowUpRight } from 'lucide-react';
export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Travel itineraries',
  description: 'Thoughtfully planned day-by-day journeys and places to discover.',
};
export default async function Page() {
  let plans: ItinerarySummary[] = [],
    error = '';
  try {
    const r = await fetch(
      `${process.env.API_ORIGIN || 'http://127.0.0.1:4000'}/api/v1/itineraries`,
      { cache: 'no-store', signal: AbortSignal.timeout(5000) },
    );
    if (!r.ok) throw new Error();
    plans = (await r.json()).data;
  } catch {
    error = 'Travel itineraries are temporarily unavailable. Please try again.';
  }
  return (
    <div className="page-container">
      <div className="eyebrow">MAKE EVERY DAY A DISCOVERY</div>
      <h1 className="page-title">A little inspiration for the road.</h1>
      <p className="page-subtitle">
        Day-by-day plans, local discoveries, and time to make them your own.
      </p>
      {error ? (
        <p className="notice error" role="alert">
          {error}
        </p>
      ) : !plans.length ? (
        <div className="empty-state">
          <h2>New journeys are on their way.</h2>
          <p>Published travel itineraries will appear here.</p>
        </div>
      ) : (
        <div className="public-itinerary-grid">
          {plans.map((p) => (
            <Link className="panel public-itinerary-card" key={p.id} href={`/itineraries/${p.id}`}>
              {p.coverImage ? (
                <img className="itinerary-cover" src={p.coverImage} alt={p.title} />
              ) : (
                <div className="itinerary-placeholder">
                  <MapPin size={38} />
                </div>
              )}
              <div className="eyebrow">
                {p.dayCount} DAY{p.dayCount === 1 ? '' : 'S'} · {p.destination}
              </div>
              <h2>{p.title}</h2>
              <p>{p.summary.slice(0, 170)}</p>
              <span className="text-button">
                Explore itinerary <ArrowUpRight size={16} />
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
