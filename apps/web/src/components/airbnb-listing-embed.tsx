
'use client';

import { useEffect, useRef } from 'react';

const AIRBNB_SDK =
  'https://www.airbnb.ae/embeddable/airbnb_jssdk';

interface AirbnbListingEmbedProps {
  listingId?: string | null;
  hideReviews?: boolean;
}

export function AirbnbListingEmbed({
  listingId,
  hideReviews = false,
}: AirbnbListingEmbedProps) {
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!listingId || !frameRef.current) return;

    const container = frameRef.current;

    // Prevent duplicate SDK scripts
    const existingScript = container.querySelector(
      'script[data-airbnb-sdk]'
    );

    if (existingScript) return;

    const script = document.createElement('script');
    script.src = AIRBNB_SDK;
    script.async = true;
    script.dataset.airbnbSdk = 'true';

    container.appendChild(script);

    return () => {
      script.remove();
    };
  }, [listingId]);

  if (!listingId) return null;

  const url = `https://www.airbnb.ae/rooms/${encodeURIComponent(
    listingId
  )}?adults=1&s=66&source=embed_widget`;

  return (
    <section
      className="airbnb-listing-embed"
      aria-label="Airbnb listing and guest reviews"
    >
      <h2>Guest Reviews from Airbnb</h2>

      <div
        ref={frameRef}
        className="airbnb-embed-frame"
        data-id={listingId}
        data-view="home"
        data-hide-price="true"
        data-hide-reviews={hideReviews ? 'true' : undefined}
      >
        <a
          href={url}
          target="_blank"
          rel="nofollow noopener noreferrer"
        >
          View listing and guest reviews on Airbnb
        </a>
      </div>
    </section>
  );
}
