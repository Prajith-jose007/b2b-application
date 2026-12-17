import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { Property } from '@rental/types';
import { AmenityList } from '@/components/amenity-list';

export const dynamic = 'force-dynamic';

async function loadProperty(id: string): Promise<Property> {
  const response = await fetch(
    `${process.env.API_ORIGIN || 'http://127.0.0.1:4000'}/api/v1/properties/${encodeURIComponent(id)}`,
    { cache: 'no-store', signal: AbortSignal.timeout(5000) },
  );
  if (response.status === 400 || response.status === 404) notFound();
  if (!response.ok) throw new Error('The stays service is unavailable.');
  return (await response.json()).data;
}

export default async function AmenitiesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const property = await loadProperty(id);
  return <main className="page-container amenities-page">
    <Link href={`/properties/${property.id}`} className="back-link"><ArrowLeft size={15} />Back to {property.title}</Link>
    <header className="amenities-page-heading">
      <div className="eyebrow">THE DETAILS THAT MAKE A STAY</div>
      <h1>What this place offers</h1>
      <p>{property.title} · {property.city}, {property.country}</p>
    </header>
    {property.amenities.length
      ? <AmenityList amenities={property.amenities} />
      : <p className="amenities-empty">The host hasn’t added amenities to this listing yet.</p>}
  </main>;
}
