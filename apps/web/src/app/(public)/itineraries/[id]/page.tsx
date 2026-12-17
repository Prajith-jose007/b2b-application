import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ItineraryView } from '@/components/itinerary-view';
export const dynamic = 'force-dynamic';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const response = await fetch(
    `${process.env.API_ORIGIN || 'http://127.0.0.1:4000'}/api/v1/itineraries/${encodeURIComponent(id)}`,
    { cache: 'no-store', signal: AbortSignal.timeout(5000) },
  );
  if (response.status === 404 || response.status === 400) notFound();
  if (!response.ok) throw new Error('Itinerary could not be loaded.');
  const plan = (await response.json()).data;
  return (
    <div className="page-container itinerary-page">
      <Link className="back-link" href="/itineraries">
        ← All travel itineraries
      </Link>
      <ItineraryView plan={plan} />
      <Link className="button" href="/">
        Find a holiday home for this journey ↗
      </Link>
    </div>
  );
}
