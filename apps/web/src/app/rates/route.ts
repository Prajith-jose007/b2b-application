export const revalidate = 3600;

export async function GET() {
  try {
    const response = await fetch(
      'https://api.frankfurter.dev/v1/latest?base=USD&symbols=AED,EUR,GBP',
      { next: { revalidate: 3600 } },
    );
    if (!response.ok) return Response.json({ error: 'Exchange rates unavailable' }, { status: 502 });
    return Response.json(await response.json(), {
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
    });
  } catch {
    return Response.json({ error: 'Exchange rates unavailable' }, { status: 502 });
  }
}
