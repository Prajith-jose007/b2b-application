import { notFound } from 'next/navigation';
async function get(slug: string) {
  const response = await fetch(
    `${process.env.API_ORIGIN || 'http://127.0.0.1:4000'}/api/v1/content/${encodeURIComponent(slug)}`,
    { cache: 'no-store', signal: AbortSignal.timeout(5000) },
  );
  if (response.status === 404) notFound();
  if (!response.ok) throw Error('Page could not be loaded.');
  return (await response.json()).data as { title: string; body: string; seoDescription: string };
}
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const p = await get((await params).slug);
  return { title: p.title, description: p.seoDescription || undefined };
}
export default async function ContentPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = await get((await params).slug);
  return (
    <article className="page-container cms-public-page">
      <div className="eyebrow">ROAM JOURNAL</div>
      <h1 className="page-title">{p.title}</h1>
      <div className="cms-body">{p.body}</div>
    </article>
  );
}
