'use client';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="page-container empty-state">
      <h1 className="page-title">A small detour.</h1>
      <p>We couldn&apos;t load this page. Please check the connection and try again.</p>
      <button className="button" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
