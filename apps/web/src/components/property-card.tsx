'use client';
import { Heart, ArrowUpRight, Star } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Property } from '@rental/types';
import { api } from '@/lib/client';
import { useSession } from './session';
import { useCurrency } from './currency';
export function PropertyCard({
  property: p,
  saved = false,
  onUnsave,
}: {
  property: Property;
  saved?: boolean;
  onUnsave?: () => void;
}) {
  const { user, savedIds, setSavedIds } = useSession(),
    { format } = useCurrency(),
    router = useRouter(),
    liked = saved || savedIds.includes(p.id),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function toggle() {
    if (!user) {
      router.push('/guest/login?next=/wishlists');
      return;
    }
    setBusy(true);
    try {
      await api(`/wishlists/${p.id}`, { method: liked ? 'DELETE' : 'PUT' });
      setSavedIds((ids) =>
        liked ? ids.filter((id) => id !== p.id) : Array.from(new Set([...ids, p.id])),
      );
      if (liked) onUnsave?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="property-card">
      <div className="card-image">
        <Link href={`/properties/${p.id}`} aria-label={`View ${p.title}`}>
          <img src={p.images[0]} alt={p.title} loading="lazy" />
        </Link>
        <span className="card-tag">{p.rating && p.rating >= 4.8 ? 'Guest favourite' : 'Holiday home'}</span>
        <button
          className={`heart ${liked ? 'liked' : ''}`}
          onClick={() => void toggle()}
          disabled={busy}
          aria-label={liked ? 'Remove from wishlist' : 'Save to wishlist'}
          aria-pressed={liked}
        >
          <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
        </button>
        <Link href={`/properties/${p.id}`} className="image-arrow" aria-label="View property">
          <ArrowUpRight size={18} />
        </Link>
      </div>
      <div className="card-topline">
        <span>
          {p.area ? `${p.area}, ` : ''}
          {p.city},{' '}
          {p.country === 'United States'
            ? 'USA'
            : p.country === 'United Arab Emirates'
              ? 'UAE'
              : p.country}
        </span>
        <span className="rating">
          <Star size={12} fill="currentColor" />
          {p.rating ? `${p.rating.toFixed(2)}${p.reviewCount ? ` (${p.reviewCount})` : ''}` : 'New'}
        </span>
      </div>
      <Link href={`/properties/${p.id}`} className="card-title">
        {p.title}
      </Link>
      <p className="card-meta">
        {p.guests} guests <span>·</span>{' '}
        {p.bedrooms === 0 ? 'Studio' : `${p.bedrooms} bedroom${p.bedrooms !== 1 ? 's' : ''}`}
        <br />
        {p.beds} bed{p.beds !== 1 ? 's' : ''} <span>·</span> {p.bathrooms} bathroom
        {p.bathrooms !== 1 ? 's' : ''}
      </p>
      <p className="card-price">
        <strong>{format(p.nightlyPrice, p.currency)}</strong> <span>/ night</span>
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </article>
  );
}
