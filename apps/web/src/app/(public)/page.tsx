import { Announcements } from '@/components/announcements';
import { Explore } from '@/components/explore';
import type { Property } from '@rental/types';
export const dynamic = 'force-dynamic';
export default async function Home() {
  let initial: Property[] = [],
    initialError = '',
    initialCursor: string | null = null;
  try {
    const response = await fetch(
      `${process.env.API_ORIGIN || 'http://127.0.0.1:4000'}/api/v1/properties`,
      { cache: 'no-store', signal: AbortSignal.timeout(4000) },
    );
    if (!response.ok) throw new Error();
    const body = await response.json();
    initial = body.data;
    initialCursor = body.page?.nextCursor || null;
  } catch {
    initialError = 'The stays service is unavailable. Start the API and database, then try again.';
  }
  return (
    <>
      <Announcements />
      <Explore initial={initial} initialError={initialError} initialCursor={initialCursor} />
    </>
  );
}
