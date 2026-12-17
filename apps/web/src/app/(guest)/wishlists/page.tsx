'use client';
import { useState, useEffect } from 'react';
import { PropertyCard } from '@/components/property-card';
import { Protected } from '@/components/protected';
import { api } from '@/lib/client';
import type { Property } from '@rental/types';
import { EmptyState } from '@rental/ui';
import Link from 'next/link';
export default function Wishlists() {
  return (
    <Protected>
      <Saved />
    </Protected>
  );
}
function Saved() {
  const [items, setItems] = useState<Property[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  useEffect(() => {
    api<Property[]>('/wishlists')
      .then(setItems)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  return (
    <div className="page-container">
      <div className="eyebrow">KEEP A LITTLE INSPIRATION CLOSE</div>
      <h1 className="page-title">Somewhere, someday.</h1>
      <p className="page-subtitle" style={{ marginBottom: 35 }}>
        A collection of places you&apos;d love to call home, for a little while.
      </p>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <div className="skeleton" />
      ) : items.length ? (
        <div className="property-grid">
          {items.map((p) => (
            <PropertyCard
              key={p.id}
              property={p}
              saved
              onUnsave={() => setItems(items.filter((i) => i.id !== p.id))}
            />
          ))}
        </div>
      ) : (
        <EmptyState title="Leave room for a little daydreaming.">
          <p>Tap the heart on a stay to keep it here.</p>
          <Link href="/" className="button">
            Find your favorites
          </Link>
        </EmptyState>
      )}
    </div>
  );
}
