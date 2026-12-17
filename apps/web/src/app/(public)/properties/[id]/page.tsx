import { notFound } from 'next/navigation';
import { PropertyDetail } from '@/components/property-detail';
export const dynamic = 'force-dynamic';
async function property(id: string) {
  const res = await fetch(
    `${process.env.API_ORIGIN || 'http://127.0.0.1:4000'}/api/v1/properties/${encodeURIComponent(id)}`,
    { cache: 'no-store', signal: AbortSignal.timeout(5000) },
  );
  if (res.status === 404 || res.status === 400) notFound();
  if (!res.ok) throw new Error('The stays service is unavailable.');
  return (await res.json()).data;
}
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await property(id);
  return {
    title: p.title,
    description: p.description.slice(0, 160),
    openGraph: { images: [p.images[0]] },
  };
}
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PropertyDetail property={await property(id)} />;
}
