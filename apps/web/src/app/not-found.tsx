import Link from 'next/link';
export default function NotFound() {
  return (
    <div className="page-container empty-state">
      <h1 className="page-title">A little off the beaten path.</h1>
      <p>This stay or page could not be found.</p>
      <Link href="/" className="button">
        Back to the collection
      </Link>
    </div>
  );
}
