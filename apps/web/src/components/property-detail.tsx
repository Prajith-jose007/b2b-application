'use client';
import type { Property, Quote, Booking } from '@rental/types';
import {
  ArrowLeft,
  ArrowUpRight,
  Users,
  BedDouble,
  Bath,
  Check,
  MapPin,
  ShieldCheck,
  Star,
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Hotel,
  Trees,
  Clapperboard,
  Hospital,
  Trophy,
  Utensils,
  ShoppingBasket,
  Coffee,
  TrainFront,
  Dumbbell,
  Landmark,
  Beer,
  CarFront,
  Zap,
  DoorOpen,
  ClipboardList,
  CalendarDays,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/client';
import { useCurrency } from './currency';
import { useSession } from './session';
import { Checkout } from './checkout';
import { AmenityList } from './amenity-list';
import { AirbnbListingEmbed } from './airbnb-listing-embed';
type Detail = Property & {
  airbnbListingId?: string | null;
  airbnbReviewOptions?: { hideReviews?: boolean } | null;
  cancellationHours?: number;
  reviews: {
    id: string;
    rating: number;
    body: string;
    createdAt?: string | Date;
    source?: string;
    author?: { name: string; profilePhotoUrl?: string | null } | null;
    authorName?: string | null;
  }[];
  host?: Property['host'] & {
    reviewCount?: number;
    rating?: number | null;
    completedStays?: number;
    hostingSince?: string | Date | null;
  };
};
type NearbyPlace = {
  id: string;
  name: string;
  category: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
};
type AvailabilityRange = { checkIn: string; checkOut: string };
type DetailReview = Detail['reviews'][number];
function CustomerReviewCard({ review }: { review: DetailReview }) {
  const [expanded, setExpanded] = useState(false);
  const name = review.author?.name || review.authorName || 'Guest';
  const date = review.createdAt ? new Date(review.createdAt) : null;
  const canExpand = review.body.length > 190;
  return (
    <article className="customer-review-card">
      <div className="customer-review-author">
        {review.author?.profilePhotoUrl ? (
          <img src={review.author.profilePhotoUrl} alt="" />
        ) : (
          <span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
        )}
        <strong>{name}</strong>
      </div>
      <div className="customer-review-stars" aria-label={`${review.rating} out of 5 stars`}>
        {Array.from({ length: 5 }, (_, i) => (
          <Star key={i} size={17} fill={i < review.rating ? 'currentColor' : 'none'} />
        ))}
      </div>
      {date && (
        <time dateTime={date.toISOString()}>
          {new Intl.DateTimeFormat('en-GB', {
            day: 'numeric',
            month: 'long',
            timeZone: 'UTC',
          }).format(date)}
        </time>
      )}
      <p className={`customer-review-copy${expanded ? ' expanded' : ''}`}>{review.body}</p>
      {canExpand && (
        <button
          type="button"
          className="customer-review-read-more"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
      <small className="customer-review-posted">
        Posted on {review.source === 'AIRBNB' ? 'Airbnb' : 'Roam'}
      </small>
    </article>
  );
}
const nearbySearchCategories = [
  { label: 'Supermarkets', icon: ShoppingBasket },
  { label: 'Restaurants', icon: Utensils },
  { label: 'Tourist attractions', icon: Landmark },
  { label: 'Hospitals', icon: Hospital },
  { label: 'Stadiums', icon: Trophy },
  { label: 'Pubs and clubs', icon: Beer },
];
function NearbyIcon({ category }: { category: string }) {
  const Icon = /hotel|stay/i.test(category)
    ? Hotel
    : /park|playground/i.test(category)
      ? Trees
      : /cinema/i.test(category)
        ? Clapperboard
        : /hospital|health|pharmacy/i.test(category)
          ? Hospital
          : /stadium/i.test(category)
            ? Trophy
            : /tourist|attraction|museum|gallery|viewpoint/i.test(category)
              ? Landmark
              : /pub|club|bar/i.test(category)
                ? Beer
                : /restaurant/i.test(category)
                  ? Utensils
                  : /supermarket/i.test(category)
                    ? ShoppingBasket
                    : /cafe/i.test(category)
                      ? Coffee
                      : /station/i.test(category)
                        ? TrainFront
                        : MapPin;
  return <Icon size={19} strokeWidth={1.8} aria-hidden="true" />;
}
function LaurelBranch({ flip = false }: { flip?: boolean }) {
  return (
    <svg viewBox="0 0 42 56" aria-hidden="true">
      <g
        transform={flip ? 'translate(42 0) scale(-1 1)' : undefined}
        fill="currentColor"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M35 53C23 50 13 42 9 31C5 20 9 9 17 3" fill="none" strokeWidth="2.1" />
        <path d="M17 13C15 6 19 1 25 0C25 6 22 11 17 13Z" strokeWidth="1.2" />
        <path d="M15 18C8 16 5 10 6 5C12 7 16 12 15 18Z" strokeWidth="1.2" />
        <path d="M11 27C4 25 1 19 2 14C8 16 12 21 11 27Z" strokeWidth="1.2" />
        <path d="M11 36C4 37 0 32 0 27C7 27 11 31 11 36Z" strokeWidth="1.2" />
        <path d="M16 44C9 47 4 43 3 38C10 36 15 39 16 44Z" strokeWidth="1.2" />
        <path d="M24 50C18 55 12 53 10 48C16 44 21 46 24 50Z" strokeWidth="1.2" />
        <path d="M35 53C28 55 22 52 20 48C27 46 33 48 35 53Z" strokeWidth="1.2" />
        <path d="M18 15C22 8 29 5 36 5C33 12 26 16 18 15Z" strokeWidth="1.2" />
        <path d="M13 25C17 18 24 16 31 17C27 24 21 27 13 25Z" strokeWidth="1.2" />
        <path d="M11 35C16 29 23 27 30 30C25 36 18 38 11 35Z" strokeWidth="1.2" />
        <path d="M16 44C22 39 29 39 35 42C29 48 22 49 16 44Z" strokeWidth="1.2" />
      </g>
    </svg>
  );
}
function normalizeAvailability(value: unknown): AvailabilityRange[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (range): range is AvailabilityRange =>
      !!range && typeof range.checkIn === 'string' && typeof range.checkOut === 'string',
  );
}
export function PropertyDetail({ property: p }: { property: Detail }) {
  const { user, loading: sessionLoading, refresh } = useSession(),
    router = useRouter(),
    { format, currency } = useCurrency(),
    [checkIn, setCheckIn] = useState(''),
    [checkOut, setCheckOut] = useState(''),
    [adults, setAdults] = useState(1),
    [children, setChildren] = useState(0),
    [infants, setInfants] = useState(0),
    [nonRefundable, setNonRefundable] = useState(false),
    [guestPickerOpen, setGuestPickerOpen] = useState(false),
    [quote, setQuote] = useState<Quote | null>(null),
    [booking, setBooking] = useState<Booking | null>(null),
    [paymentStep, setPaymentStep] = useState(1),
    [paymentAuthorized, setPaymentAuthorized] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [amenitiesOpen, setAmenitiesOpen] = useState(false),
    [photoTourOpen, setPhotoTourOpen] = useState(false),
    [manualReviewOpen, setManualReviewOpen] = useState(false),
    [houseRulesExpanded, setHouseRulesExpanded] = useState(false),
    [safetyExpanded, setSafetyExpanded] = useState(false),
    [manualReviewBusy, setManualReviewBusy] = useState(false);
  const bookingBoxRef = useRef<HTMLElement>(null);
  const reviewCarouselRef = useRef<HTMLDivElement>(null);
  const [pageSections, setPageSections] = useState({ ratingBanner: true, offers: true, thingsToKnow: true, location: true, nearbyAmenities: true, reviews: true, host: true });
  const [pageOrder, setPageOrder] = useState(['offers', 'thingsToKnow', 'location', 'nearbyAmenities', 'reviews']);
  const [pageCtas, setPageCtas] = useState({ availability: 'Check availability', reserve: 'Book Your Stay' });
  useEffect(() => {
    api<{ propertyPageSections?: Partial<typeof pageSections>; propertyPageOrder?: string[]; propertyAvailabilityCta?: string; propertyReserveCta?: string }>('/content/configuration')
      .then((settings) => {
        if (settings.propertyPageSections)
          setPageSections((current) => ({ ...current, ...settings.propertyPageSections }));
        if (settings.propertyPageOrder?.length) setPageOrder(settings.propertyPageOrder);
        setPageCtas({
          availability: settings.propertyAvailabilityCta || 'Check availability',
          reserve: !settings.propertyReserveCta || ['Reserve', 'Book with confidence'].includes(settings.propertyReserveCta)
            ? 'Book Your Stay'
            : settings.propertyReserveCta,
        });
      })
      .catch(() => {});
  }, []);
  const sectionPosition = (section: string) => 2 + Math.max(0, pageOrder.indexOf(section));
  const guests = adults + children;
  const selectedNights =
    checkIn && checkOut
      ? Math.round(
          (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000,
        )
      : 0;
  const nonRefundableEligible =
    !!p.nonRefundableOptionEnabled &&
    selectedNights > 0 &&
    selectedNights < 28 &&
    Date.parse(`${checkIn}T00:00:00Z`) <= Date.now() + 60 * 86_400_000;
  const reviewCount = p.reviewCount ?? p.reviews.length;
  const safetyAmenities = p.amenities.filter((amenity) =>
    /camera|smoke|carbon monoxide|fire extinguisher|first aid|security|safety/i.test(amenity),
  );
  const houseRules = p.guestRules?.trim();
  const hasReviews = reviewCount > 0 && p.rating !== undefined;
  const isGuestFavourite = hasReviews && p.rating! >= 4.7;
  const hostingSince = p.host?.hostingSince ? new Date(p.host.hostingSince) : null;
  const hostingYears = hostingSince
    ? Math.max(1, new Date().getFullYear() - hostingSince.getFullYear())
    : 0;
  const quoteRequest = useRef(0);
  const autoQuoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [blockedRanges, setBlockedRanges] = useState<AvailabilityRange[]>([]);
  const [nearbyPlaces, setNearbyPlaces] = useState<NearbyPlace[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(true);
  useEffect(() => {
    if (!photoTourOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPhotoTourOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [photoTourOpen]);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  useEffect(() => {
    let mounted = true;
    api<AvailabilityRange[]>(`/properties/${p.id}/availability`)
      .then((ranges) => mounted && setBlockedRanges(normalizeAvailability(ranges)))
      .catch(() => mounted && setBlockedRanges([]));
    return () => {
      mounted = false;
    };
  }, [p.id]);
  useEffect(() => {
    let mounted = true;
    api<NearbyPlace[]>(`/properties/${p.id}/nearby`)
      .then((places) => mounted && setNearbyPlaces(Array.isArray(places) ? places : []))
      .catch(() => mounted && setNearbyPlaces([]))
      .finally(() => mounted && setNearbyLoading(false));
    return () => {
      mounted = false;
    };
  }, [p.id]);
  useEffect(() => {
    const checkoutId = new URLSearchParams(window.location.search).get('checkout');
    if (!user || !checkoutId || booking?.id === checkoutId) return;
    let active = true;
    api<Booking & { quote?: Quote }>(`/bookings/${checkoutId}`)
      .then((row) => {
        if (!active) return;
        setBooking(row);
        if (row.quote) setQuote(row.quote);
        setPaymentStep(1);
      })
      .catch((e) => active && setError((e as Error).message));
    return () => {
      active = false;
    };
  }, [user?.id, p.id, booking?.id]);
  const calendarMonths = Array.from({ length: 2 }, (_, monthOffset) => {
    const month = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + monthOffset, 1);
    const days = Array.from(
      { length: new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate() },
      (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1),
    );
    return { month, days, firstWeekday: days[0]?.getDay() ?? 0 };
  });
  const previewImages = [0, 1, 2].map((index) => ({
    src: p.images[index] || p.images[0],
    index: p.images[index] ? index : 0,
  }));
  const dateKey = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const isBlocked = (date: Date) =>
    blockedRanges.some(
      ({ checkIn: from, checkOut: to }) =>
        dateKey(date) >= from.slice(0, 10) && dateKey(date) < to.slice(0, 10),
    );
  function selectCalendarDate(date: Date) {
    const selected = dateKey(date);
    if (!checkIn || checkOut || selected <= checkIn) {
      setCheckIn(selected);
      setCheckOut('');
      setNonRefundable(false);
    } else {
      if (
        blockedRanges.some(
          ({ checkIn: from, checkOut: to }) =>
            from.slice(0, 10) < selected && to.slice(0, 10) > checkIn,
        )
      ) {
        setError('Your stay includes dates that are already booked. Choose another range.');
        return;
      }
      setCheckOut(selected);
      setNonRefundable(false);
    }
    changed();
  }
  function changed() {
    setQuote(null);
    setError('');
  }
  async function getQuote() {
    if (autoQuoteTimer.current) {
      clearTimeout(autoQuoteTimer.current);
      autoQuoteTimer.current = null;
    }
    const requestId = ++quoteRequest.current;
    setBusy(true);
    setError('');
    try {
      const nextQuote = await api<Quote>('/quotes', {
        method: 'POST',
        body: JSON.stringify({
          propertyId: p.id,
          checkIn,
          checkOut,
          guests,
          adults,
          children,
          infants,
          nonRefundable: nonRefundableEligible && nonRefundable,
          contactName: user?.name,
          contactEmail: user?.email,
        }),
      });
      if (requestId === quoteRequest.current) setQuote(nextQuote);
    } catch (e) {
      if (requestId === quoteRequest.current) setError((e as Error).message);
    } finally {
      if (requestId === quoteRequest.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (!checkIn || !checkOut) return;
    autoQuoteTimer.current = setTimeout(() => {
      autoQuoteTimer.current = null;
      void getQuote();
    }, 350);
    return () => {
      if (autoQuoteTimer.current) clearTimeout(autoQuoteTimer.current);
      autoQuoteTimer.current = null;
      quoteRequest.current++;
    };
  }, [
    checkIn,
    checkOut,
    adults,
    children,
    infants,
    user?.id,
    nonRefundable,
    nonRefundableEligible,
  ]);
  async function hold() {
    if (!quote) return;
    setBusy(true);
    setError('');
    try {
      const held = await api<Booking>('/booking-holds', {
        method: 'POST',
        headers: { 'Idempotency-Key': `hold-${quote.id}` },
        body: JSON.stringify({ quoteId: quote.id }),
      });
      if (!user) await refresh();
      setBooking(held);
      setPaymentStep(1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page-container">
      <Link href="/" className="back-link">
        <ArrowLeft size={14} />
        Back to the collection
      </Link>
      <h1 className="detail-title">{p.title}</h1>
      <div className="detail-topline">
        <span>
          <MapPin size={12} style={{ display: 'inline', marginRight: 5 }} />
          {p.area ? `${p.area}, ` : ''}
          {p.city}, {p.country}
        </span>
        <span>
          {p.rating ? (
            <>
              <Star size={12} style={{ display: 'inline' }} /> {p.rating.toFixed(2)} ·{' '}
              {p.reviewCount} reviews
            </>
          ) : (
            'A new place to discover'
          )}{' '}
          · {p.category}
        </span>
      </div>
      <div className="gallery">
        <img
          src={p.images[0]}
          alt={p.title}
          onClick={() => setPhotoTourOpen(true)}
          style={{ cursor: 'zoom-in' }}
        />
        <div className="gallery-side">
          {previewImages.slice(1).map(({ src }, i) => (
            <img
              src={src}
              key={i}
              alt={`Interior view ${i + 1}`}
              onClick={() => setPhotoTourOpen(true)}
            />
          ))}
        </div>
      </div>
      <button type="button" className="photo-tour-button" onClick={() => setPhotoTourOpen(true)}>
        View photo tour · {p.images.length} {p.images.length === 1 ? 'photo' : 'photos'}
        <ArrowUpRight size={14} />
      </button>
      <div className="detail-body">
        <div>
          <section className="detail-section">
            <h2>A place to call your own.</h2>
            <div className="detail-specs">
              <span>
                <Users size={16} />
                {p.guests} guests
              </span>
              <span>
                <BedDouble size={16} />
                {p.bedrooms === 0 ? 'Studio' : `${p.bedrooms} bedrooms`} · {p.beds} beds
              </span>
              <span>
                <Bath size={16} />
                {p.bathrooms} bathrooms
              </span>
            </div>
            <p style={{ marginTop: 22 }}>
              Hosted by <strong>{p.host?.name || 'your Roam host'}</strong>
            </p>
          </section>
          {pageSections.ratingBanner && <section
            className="property-rating-banner"
            style={{ order: 0 }}
            aria-label={
              hasReviews
                ? `Rated ${p.rating!.toFixed(2)} out of 5 from ${p.reviewCount} reviews`
                : 'New listing with no guest reviews yet'
            }
          >
            <div className="property-rating-favourite">
              <LaurelBranch />
              <strong>
                {!hasReviews ? (
                  <>
                    New
                    <br />
                    stay
                  </>
                ) : isGuestFavourite ? (
                  <>
                    Guest
                    <br />
                    favourite
                  </>
                ) : (
                  <>
                    Guest
                    <br />
                    rated
                  </>
                )}
              </strong>
              <LaurelBranch flip />
            </div>
            <p>
              {!hasReviews
                ? 'Be one of the first guests to review this stay.'
                : isGuestFavourite
                  ? 'One of the most loved homes, according to guests.'
                  : 'See what guests think about this stay.'}
            </p>
            <div className="property-rating-score">
              <strong>{hasReviews ? p.rating!.toFixed(2) : 'New'}</strong>
              {hasReviews && (
                <span aria-label={`${p.rating!.toFixed(2)} out of 5 stars`}>
                  {Array.from({ length: 5 }, (_, i) => (
                    <Star key={i} size={17} fill="currentColor" />
                  ))}
                </span>
              )}
            </div>
            <div className="property-rating-count">
              <strong>{reviewCount}</strong>
              <span>{reviewCount === 1 ? 'Review' : reviewCount ? 'Reviews' : 'No reviews'}</span>
            </div>
          </section>}
          <section className="detail-section property-description-section" style={{ order: 1 }}>
            <h2>Take a breath. You&apos;re here.</h2>
            <p>{p.description}</p>
          </section>
          {pageSections.offers && <section className="detail-section" style={{ order: sectionPosition('offers') }}>
            <h2>What this place offers.</h2>
            <AmenityList amenities={p.amenities} limit={8} />
            <button
              type="button"
              className="button button-outline amenities-show-all"
              onClick={() => setAmenitiesOpen(true)}
            >
              Show all amenities <ArrowUpRight size={15} />
            </button>
          </section>}
          {pageSections.thingsToKnow && <section className="detail-section" style={{ order: sectionPosition('thingsToKnow') }}>
            <h2>Things to know</h2>
            <div className="things-to-know-grid">
              <article className="things-to-know-item">
                <Zap size={27} strokeWidth={1.7} aria-hidden="true" />
                <div>
                  <strong>
                    {p.bookingMode === 'APPROVAL' ? 'Request to book' : 'Instant Book'}
                  </strong>
                  <p>
                    {p.bookingMode === 'APPROVAL'
                      ? 'Your booking is confirmed after the host approves your request.'
                      : 'You can book this stay without waiting for host approval.'}
                  </p>
                </div>
              </article>
              <article className="things-to-know-item">
                <DoorOpen size={27} strokeWidth={1.7} aria-hidden="true" />
                <div>
                  <strong>Check in after 2:00 PM</strong>
                  <p>Check out before 10:00 AM. Times use {p.timezone}.</p>
                </div>
              </article>
              <article className="things-to-know-item">
                <ClipboardList size={27} strokeWidth={1.7} aria-hidden="true" />
                <div>
                  <strong>House rules</strong>
                  <p>
                    {houseRules
                      ? houseRulesExpanded
                        ? houseRules
                        : `${houseRules.slice(0, 135)}${houseRules.length > 135 ? '…' : ''}`
                      : 'Please treat this space with care and respect the neighborhood.'}
                  </p>
                  {houseRules && houseRules.length > 135 && (
                    <button
                      className="things-to-know-link"
                      onClick={() => setHouseRulesExpanded((open) => !open)}
                    >
                      {houseRulesExpanded ? 'Show less' : 'Show more'}
                    </button>
                  )}
                </div>
              </article>
              <article className="things-to-know-item">
                <ShieldCheck size={27} strokeWidth={1.7} aria-hidden="true" />
                <div>
                  <strong>Safety &amp; property</strong>
                  <p>
                    {safetyAmenities.length
                      ? safetyExpanded
                        ? safetyAmenities.join(', ')
                        : safetyAmenities.slice(0, 3).join(', ')
                      : 'Review the safety details provided by your host.'}
                  </p>
                  {safetyAmenities.length > 3 && (
                    <button
                      className="things-to-know-link"
                      onClick={() => setSafetyExpanded((open) => !open)}
                    >
                      {safetyExpanded ? 'Show less' : 'Show more'}
                    </button>
                  )}
                </div>
              </article>
              <article className="things-to-know-item">
                <CalendarDays size={27} strokeWidth={1.7} aria-hidden="true" />
                <div>
                  <strong>Cancellation policy</strong>
                  <p>
                    {!checkIn || !checkOut
                      ? 'Add your trip dates to get the cancellation details for this stay.'
                      : selectedNights >= 28
                        ? 'Firm Long Term: full refund if cancelled at least 30 days before check-in. Later cancellations may be refunded for unused nights after the first 30 nights.'
                        : nonRefundable
                          ? 'Non-refundable rate selected. A 24-hour free cancellation period applies after confirmation when eligible.'
                          : 'Flexible: full refund until 24 hours before check-in. Eligible bookings also have 24 hours after confirmation to cancel for a full refund.'}
                  </p>
                  {(!checkIn || !checkOut) && (
                    <button
                      className="things-to-know-link"
                      onClick={() =>
                        bookingBoxRef.current?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'center',
                        })
                      }
                    >
                      Add dates
                    </button>
                  )}
                </div>
              </article>
            </div>
            <p className="things-to-know-note">
              All standard stay policies include a 24-hour free cancellation period when eligible.
              Dates and times use {p.timezone}.
            </p>
          </section>}
          {pageSections.location && <section className="detail-section" style={{ order: sectionPosition('location') }}>
            <h2>A sense of place.</h2>
            <p>
              {p.area ? `${p.area}, ` : ''}
              {p.city}, {p.country}. The map shows an approximate location.
            </p>
            <iframe
              title={`Approximate location in ${p.city}`}
              src={`https://maps.google.com/maps?q=${p.latitude},${p.longitude}&hl=en&z=14&output=embed`}
              style={{ width: '100%', height: 280, border: 0, borderRadius: 8 }}
              loading="lazy"
            />
          </section>}
          {pageSections.nearbyAmenities && <section className="detail-section" style={{ order: sectionPosition('nearbyAmenities') }}>
            <h2>Nearby amenities</h2>
            <p>
              Explore supermarkets, restaurants, attractions, healthcare, sports and nightlife close
              to this stay.
            </p>
            {nearbyLoading ? (
              <p>Finding nearby places…</p>
            ) : nearbyPlaces.length ? (
              <div className="nearby-places">
                {nearbyPlaces.map((place) => (
                  <a
                    key={place.id}
                    href={`https://www.google.com/maps/search/?api=1&query=${place.latitude},${place.longitude}&hl=en`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span className="nearby-place-info">
                      <span className="nearby-place-icon">
                        <NearbyIcon category={place.category} />
                      </span>
                      <span>
                        <strong>{place.name}</strong>
                        <small>{place.category}</small>
                      </span>
                    </span>
                    <span className="nearby-distance">
                      {place.distanceKm < 1
                        ? `${Math.round(place.distanceKm * 1000)} m`
                        : `${place.distanceKm.toFixed(1)} km`}{' '}
                      <ArrowUpRight size={13} />
                    </span>
                  </a>
                ))}
              </div>
            ) : (
              <div className="nearby-fallback">
                <p>Browse popular nearby categories on the map:</p>
                <div className="nearby-suggestions">
                  {nearbySearchCategories.map(({ label, icon: Icon }) => {
                    const query = encodeURIComponent(`${label} near ${p.latitude}, ${p.longitude}`);
                    return (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${query}&hl=en`}
                        target="_blank"
                        rel="noreferrer"
                        key={label}
                      >
                        <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
                        <span>{label}</span>
                        <ArrowUpRight size={13} />
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="nearby-ride-note">
              <CarFront size={22} aria-hidden="true" />
              <p>For a reliable ride, we recommend using Uber.</p>
              <a href="https://www.uber.com/" target="_blank" rel="noreferrer">
                Visit Uber <ArrowUpRight size={13} />
              </a>
            </div>
            <small className="nearby-attribution">
              Nearby places from{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                OpenStreetMap contributors
              </a>
              .
            </small>
          </section>}
          {pageSections.reviews && <section className="detail-section customer-review-showcase" style={{ order: sectionPosition('reviews') }}>
            <h2>What our customers say</h2>
            {p.airbnbListingId && <AirbnbListingEmbed listingId={p.airbnbListingId} hideReviews={p.airbnbReviewOptions?.hideReviews} />}
            {user && (user.role === 'ADMIN' || user.id === p.host?.id) && (
              <button
                type="button"
                className="button button-outline manual-review-button"
                onClick={() => setManualReviewOpen(true)}
              >
                Add an existing guest review
              </button>
            )}
            <div className="customer-review-summary">
              <div className="customer-review-source">
                <span className="customer-review-source-mark" aria-hidden="true">
                  R
                </span>
                <strong>Guest rating</strong>
                <span>{hasReviews ? p.rating!.toFixed(1) : 'New'}</span>
              </div>
              <div className="customer-review-summary-rating">
                <strong>{hasReviews ? p.rating!.toFixed(1) : '—'}</strong>
                {hasReviews && (
                  <span aria-label={`${p.rating!.toFixed(1)} out of 5 stars`}>
                    {Array.from({ length: 5 }, (_, i) => (
                      <Star
                        key={i}
                        size={20}
                        fill={i < Math.round(p.rating!) ? 'currentColor' : 'none'}
                      />
                    ))}
                  </span>
                )}
                <small>
                  {reviewCount} {reviewCount === 1 ? 'review' : 'reviews'}
                </small>
              </div>
              {p.airbnbListingId && (
                <a
                  className="customer-review-write-link"
                  href={`https://www.airbnb.ae/rooms/${encodeURIComponent(p.airbnbListingId)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  View on Airbnb <ArrowUpRight size={15} />
                </a>
              )}
            </div>
            {p.reviews.length ? (
              <>
                <div className="customer-review-carousel" ref={reviewCarouselRef}>
                  {p.reviews.map((review) => (
                    <CustomerReviewCard key={review.id} review={review} />
                  ))}
                </div>
                {p.reviews.length > 3 && (
                  <div className="customer-review-controls" aria-label="Review carousel controls">
                    <button
                      type="button"
                      aria-label="Previous reviews"
                      onClick={() =>
                        reviewCarouselRef.current?.scrollBy({ left: -360, behavior: 'smooth' })
                      }
                    >
                      <ChevronLeft size={20} />
                    </button>
                    <button
                      type="button"
                      aria-label="Next reviews"
                      onClick={() =>
                        reviewCarouselRef.current?.scrollBy({ left: 360, behavior: 'smooth' })
                      }
                    >
                      <ChevronRight size={20} />
                    </button>
                  </div>
                )}
              </>
            ) : (
              <p className="customer-review-empty">
                No guest reviews yet. Be the first to share your experience.
              </p>
            )}
          </section>}
        </div>
        <aside className="booking-box" ref={bookingBoxRef}>
          <div className="booking-price">
            {format(p.nightlyPrice, p.currency)} <span>/ night</span>
          </div>
          {booking ? (
            <>
              <div className="success-box">
                <h3>Your dates are held.</h3>
                <p>
                  This reservation is awaiting payment. Complete secure online checkout before{' '}
                  {booking.expiresAt
                    ? new Date(booking.expiresAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'your hold expires'}{' '}
                  to keep your dates.
                </p>
              </div>
              <div style={{ marginTop: 20 }}>
                <Checkout bookingId={booking.id} />
              </div>
              <Link href="/trips" className="text-button" style={{ marginTop: 18 }}>
                View in your trips <ArrowUpRight size={14} />
              </Link>
            </>
          ) : sessionLoading ? (
            <button type="button" className="button" style={{ width: '100%' }} disabled>
              Loading your account…
            </button>
          ) : (
            <>
              <form
                className="form-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void getQuote();
                }}
              >
                <div className="date-grid">
                  <label>
                    CHECK IN
                    <input
                      type="text"
                      readOnly
                      required
                      value={
                        checkIn
                          ? new Date(`${checkIn}T12:00:00`).toLocaleDateString(undefined, {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                            })
                          : ''
                      }
                      placeholder="Choose a date"
                    />
                  </label>
                  <label>
                    CHECK OUT
                    <input
                      type="text"
                      readOnly
                      required
                      value={
                        checkOut
                          ? new Date(`${checkOut}T12:00:00`).toLocaleDateString(undefined, {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                            })
                          : ''
                      }
                      placeholder="Choose a date"
                    />
                  </label>
                </div>
                {!quote && (
                  <div className="availability-calendar" aria-label="Choose available stay dates">
                    <div className="availability-months">
                      {calendarMonths.map(({ month, days, firstWeekday }, monthIndex) => (
                        <div
                          className="availability-month"
                          key={`${month.getFullYear()}-${month.getMonth()}`}
                        >
                          <div className="availability-calendar-head">
                            {monthIndex === 0 ? (
                              <button
                                type="button"
                                aria-label="Previous month"
                                onClick={() =>
                                  setCalendarMonth(
                                    new Date(
                                      calendarMonth.getFullYear(),
                                      calendarMonth.getMonth() - 1,
                                      1,
                                    ),
                                  )
                                }
                              >
                                <ChevronLeft size={17} />
                              </button>
                            ) : (
                              <span />
                            )}
                            <strong>
                              {month.toLocaleDateString(undefined, {
                                month: 'long',
                                year: 'numeric',
                              })}
                            </strong>
                            {monthIndex === 1 ? (
                              <button
                                type="button"
                                aria-label="Next month"
                                onClick={() =>
                                  setCalendarMonth(
                                    new Date(
                                      calendarMonth.getFullYear(),
                                      calendarMonth.getMonth() + 1,
                                      1,
                                    ),
                                  )
                                }
                              >
                                <ChevronRight size={17} />
                              </button>
                            ) : (
                              <span />
                            )}
                          </div>
                          <div className="availability-calendar-grid">
                            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
                              <span className="weekday" key={day}>
                                {day}
                              </span>
                            ))}
                            {Array.from({ length: firstWeekday }, (_, i) => (
                              <span key={`blank-${i}`} />
                            ))}
                            {days.map((date) => {
                              const key = dateKey(date);
                              const unavailable =
                                isBlocked(date) || key < new Date().toISOString().slice(0, 10);
                              const selected = key === checkIn || key === checkOut;
                              const inStay = checkIn && checkOut && key > checkIn && key < checkOut;
                              return (
                                <button
                                  type="button"
                                  key={key}
                                  disabled={unavailable}
                                  aria-label={`${key}${unavailable ? ', unavailable' : ', available'}`}
                                  className={`${unavailable ? 'unavailable' : 'available'}${selected ? ' selected' : ''}${inStay ? ' in-stay' : ''}`}
                                  onClick={() => selectCalendarDate(date)}
                                >
                                  {date.getDate()}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                    <small>
                      <span className="availability-dot" /> Available{' '}
                      <span className="unavailable-key">Unavailable</span>
                    </small>
                  </div>
                )}
                {nonRefundableEligible && (
                  <fieldset className="cancellation-rate-options">
                    <legend>Choose a cancellation rate</legend>
                    <label>
                      <input
                        type="radio"
                        name="cancellation-rate"
                        checked={!nonRefundable}
                        onChange={() => {
                          setQuote(null);
                          setNonRefundable(false);
                        }}
                      />
                      <span>
                        <strong>Flexible</strong>
                        <small>Full refund until 24 hours before check-in</small>
                      </span>
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="cancellation-rate"
                        checked={nonRefundable}
                        onChange={() => {
                          setQuote(null);
                          setNonRefundable(true);
                        }}
                      />
                      <span>
                        <strong>
                          Non-refundable · save{' '}
                          {Math.round((p.nonRefundableDiscountBps ?? 1000) / 100)}%
                        </strong>
                        <small>
                          Lower price, with a 24-hour free cancellation period when eligible
                        </small>
                      </span>
                    </label>
                  </fieldset>
                )}
                <div className="guest-picker-wrap">
                  <button
                    type="button"
                    className="guest-picker-toggle"
                    aria-expanded={guestPickerOpen}
                    onClick={() => setGuestPickerOpen((open) => !open)}
                  >
                    <span>
                      <small>GUESTS</small>
                      <strong>
                        {guests} {guests === 1 ? 'guest' : 'guests'}
                        {infants ? ` · ${infants} ${infants === 1 ? 'infant' : 'infants'}` : ''}
                      </strong>
                    </span>
                    <ChevronDown size={18} />
                  </button>
                  {guestPickerOpen && (
                    <div className="guest-picker">
                      {[
                        {
                          label: 'Adults',
                          hint: 'Ages 13 or above',
                          value: adults,
                          minus: () => {
                            setAdults((n) => Math.max(1, n - 1));
                            changed();
                          },
                          plus: () => {
                            setAdults((n) => Math.min(p.guests - children, n + 1));
                            changed();
                          },
                          canMinus: adults > 1,
                          canPlus: guests < p.guests,
                        },
                        {
                          label: 'Children',
                          hint: 'Ages 2–12',
                          value: children,
                          minus: () => {
                            setChildren((n) => Math.max(0, n - 1));
                            changed();
                          },
                          plus: () => {
                            setChildren((n) => Math.min(p.guests - adults, n + 1));
                            changed();
                          },
                          canMinus: children > 0,
                          canPlus: guests < p.guests,
                        },
                        {
                          label: 'Infants',
                          hint: 'Under 2',
                          value: infants,
                          minus: () => {
                            setInfants((n) => Math.max(0, n - 1));
                            changed();
                          },
                          plus: () => {
                            setInfants((n) => Math.min(5, n + 1));
                            changed();
                          },
                          canMinus: infants > 0,
                          canPlus: infants < 5,
                        },
                      ].map((counter) => (
                        <div className="guest-counter" key={counter.label}>
                          <span>
                            <strong>{counter.label}</strong>
                            <small>{counter.hint}</small>
                          </span>
                          <div>
                            <button
                              type="button"
                              aria-label={`Remove one ${counter.label.toLowerCase()}`}
                              disabled={!counter.canMinus}
                              onClick={counter.minus}
                            >
                              −
                            </button>
                            <b>{counter.value}</b>
                            <button
                              type="button"
                              aria-label={`Add one ${counter.label.toLowerCase()}`}
                              disabled={!counter.canPlus}
                              onClick={counter.plus}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="guest-picker-done"
                        onClick={() => setGuestPickerOpen(false)}
                      >
                        Done
                      </button>
                    </div>
                  )}
                </div>
                {!quote && (
                  <button className="button" disabled={busy}>
                    {busy ? 'Checking…' : pageCtas.availability} <ArrowUpRight size={15} />
                  </button>
                )}
              </form>
              {quote && (
                <>
                  <div className="quote-lines">
                    <div>
                      <span>{quote.nights} nights</span>
                      <span>{format(quote.subtotal, quote.currency)}</span>
                    </div>
                    {quote.repeatGuestDiscount > 0 && (
                      <div className="repeat-guest-discount">
                        <span>Repeat guest discount (10%)</span>
                        <span>−{format(quote.repeatGuestDiscount, quote.currency)}</span>
                      </div>
                    )}
                    {quote.nonRefundableDiscount ? (
                      <div className="repeat-guest-discount">
                        <span>Non-refundable rate discount</span>
                        <span>−{format(quote.nonRefundableDiscount, quote.currency)}</span>
                      </div>
                    ) : null}
                    <div>
                      <span>Cleaning fee</span>
                      <span>{format(quote.cleaningFee, quote.currency)}</span>
                    </div>
                    <div>
                      <span>Roam service fee</span>
                      <span>{format(quote.serviceFee, quote.currency)}</span>
                    </div>
                    <div>
                      <span>Tax</span>
                      <span>{format(quote.tax, quote.currency)}</span>
                    </div>
                    <div className="total">
                      <span>Total</span>
                      <span>{format(quote.total, quote.currency)}</span>
                    </div>
                  </div>
                  {currency !== quote.currency && (
                    <p className="booking-note">
                      Prices are converted for display. Payment will be processed in{' '}
                      {quote.currency}.
                    </p>
                  )}
                  <button
                    className="button"
                    style={{ width: '100%' }}
                    onClick={() => void hold()}
                    disabled={busy}
                  >
                    {busy ? 'Reserving…' : pageCtas.reserve}
                  </button>
                  <p className="booking-note reserve-note">Make yourself at home. You won&apos;t be charged yet.</p>
                </>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <p className="booking-note">
                A clear price. No surprises.
                <br />
                You won&apos;t be charged until you authorize payment.
              </p>
            </>
          )}
        </aside>
      </div>
      {pageSections.host && <section className="host-profile-section" aria-labelledby="meet-host-title">
        <h2 id="meet-host-title">About us</h2>
        <div className="host-profile-layout">
          <div className="host-profile-card">
            <div className="host-profile-identity">
              <div className="host-avatar" aria-hidden="true">
                {(p.host?.name || 'Roam').trim().charAt(0).toUpperCase()}
              </div>
              <strong>{p.host?.name || 'Roam team'}</strong>
              <span className="host-badge">Roam hospitality</span>
            </div>
            <div className="host-profile-stats">
              <div>
                <strong>{p.host?.reviewCount ?? 0}</strong>
                <span>Reviews</span>
              </div>
              <div>
                <strong>{p.host?.rating ? `${p.host.rating.toFixed(2)} ★` : '—'}</strong>
                <span>Rating</span>
              </div>
              <div>
                <strong>{hostingYears}</strong>
                <span>{hostingYears === 1 ? 'Year welcoming guests' : 'Years welcoming guests'}</span>
              </div>
            </div>
          </div>
          <div className="host-profile-details">
            <h3>{p.host?.name ? `A little about ${p.host.name}` : 'A little about us'}</h3>
            <p>Your stay is cared for by {p.host?.name || 'the Roam team'} and our hospitality team. We&apos;re here to help make your time away comfortable, from arrival through checkout.</p>
            <h3>Our experience</h3>
            <p>
              {p.host?.reviewCount ?? 0} guest reviews · {hostingYears}{' '}
              {hostingYears === 1 ? 'year welcoming guests' : 'years welcoming guests'}
            </p>
            <Link href="/messages" className="button button-outline host-message-button">
              Contact our team
            </Link>
          </div>
        </div>
      </section>}
      {booking && (
        <div
          className="confirm-pay-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm and pay"
        >
          <div className="confirm-pay-page">
            <header className="confirm-pay-header">
              <button
                className="confirm-pay-back"
                type="button"
                onClick={() => router.push('/trips')}
              >
                <ArrowLeft size={18} /> Back to trips
              </button>
              <h1>Confirm and pay</h1>
            </header>
            <div className="confirm-pay-layout">
              <div className="confirm-pay-main">
                <section className={`confirm-pay-step${paymentStep === 1 ? ' active' : ''}`}>
                  <h2>1. Choose when to pay</h2>
                  <button
                    type="button"
                    className="pay-choice selected"
                    aria-pressed="true"
                  >
                    <span>
                      <strong>Pay {format(booking.total, booking.currency)} now</strong>
                      <small>
                        Pay securely by card. Your bank processes the payment after authorization.
                      </small>
                    </span>
                    <span
                      className={
                        'radio-selected'
                      }
                      aria-hidden="true"
                    />
                  </button>
                  <div className="pay-step-actions">
                    {paymentStep === 1 && (
                      <button
                        className="button"
                        onClick={() => {
                          if (user && !user.email.endsWith('@accounts.roam.invalid')) {
                            setError('');
                            setPaymentStep(2);
                            return;
                          }
                          const next = `/properties/${p.id}?checkout=${encodeURIComponent(booking.id)}`;
                          router.push(`/guest/login?next=${encodeURIComponent(next)}`);
                        }}
                        disabled={busy}
                      >
                        {busy ? 'Saving…' : 'Next'}
                      </button>
                    )}
                  </div>
                  {error && (
                    <p className="error" role="alert">
                      {error}
                    </p>
                  )}
                </section>
                <section className={`confirm-pay-step${paymentStep === 2 ? ' active' : ''}`}>
                  <h2>2. Add a payment method</h2>
                  {paymentStep === 2 ? (
                    <Checkout
                      bookingId={booking.id}
                      onAuthorized={() => {
                        setPaymentAuthorized(true);
                        setPaymentStep(3);
                      }}
                    />
                  ) : (
                    <p className="confirm-step-summary">
                      Complete secure online payment to confirm your reservation.
                    </p>
                  )}
                </section>
                <section className={`confirm-pay-step${paymentStep === 3 ? ' active' : ''}`}>
                  <h2>3. Review your reservation</h2>
                  {paymentStep === 3 ? (
                    <div className="form-stack">
                      <p className="confirm-step-summary">
                        Review your dates, guest count, cancellation terms, and total in the
                        reservation summary. Your online payment has been authorized securely.
                      </p>
                      {error && (
                        <p className="error" role="alert">
                          {error}
                        </p>
                      )}
                      <button
                        className="button"
                        disabled={busy || !paymentAuthorized}
                        onClick={() => {
                          setBusy(true);
                          setError('');
                          api<Booking>(`/bookings/${booking.id}`)
                            .then((latest) => {
                              setBooking((current) =>
                                current ? { ...current, ...latest } : latest,
                              );
                              router.push(`/trips?booking=${encodeURIComponent(booking.id)}`);
                            })
                            .catch((e) => setError((e as Error).message))
                            .finally(() => setBusy(false));
                        }}
                      >
                        {busy ? 'Submitting…' : 'Submit reservation'}
                      </button>
                      <small className="confirm-step-summary">
                        Your payment confirmation will appear in Trips.
                      </small>
                    </div>
                  ) : (
                    <p className="confirm-step-summary">
                      Review your dates, guest count, cancellation terms, and price in the
                      reservation summary.
                    </p>
                  )}
                </section>
              </div>
              <aside className="reservation-summary">
                <div className="reservation-property">
                  <img src={p.images[0]} alt={p.title} />
                  <div>
                    <small>{p.category}</small>
                    <strong>{p.title}</strong>
                    {p.rating !== undefined && (
                      <span>
                        <Star size={13} fill="currentColor" /> {p.rating.toFixed(2)}
                        {reviewCount ? ` (${reviewCount})` : ''}
                        {p.rating >= 4.7 ? ' · Guest favourite' : ''}
                      </span>
                    )}
                  </div>
                </div>
                <div className="reservation-policy">
                  <strong>Cancellation policy</strong>
                  {quote?.nonRefundable ? (
                    <p>
                      Non-refundable rate selected. A 24-hour free cancellation period applies after
                      confirmation when the reservation qualifies.
                    </p>
                  ) : quote && quote.nights >= 28 ? (
                    <p>
                      Firm Long Term: full refund when cancelled at least 30 days before check-in;
                      later cancellations may refund unused nights after the first 30 nights.
                    </p>
                  ) : (
                    <p>
                      Flexible: full refund until 24 hours before check-in. If booked at least 7
                      days ahead, cancel within 24 hours of confirmation for a full refund.
                    </p>
                  )}
                  <small>Check the cancellation terms before submitting your reservation.</small>
                </div>
                <div className="reservation-detail-row">
                  <span>
                    <strong>Dates</strong>
                    <small>
                      {new Date(`${booking.checkIn.slice(0, 10)}T12:00:00`).toLocaleDateString(
                        undefined,
                        { day: 'numeric', month: 'short', year: 'numeric' },
                      )}{' '}
                      –{' '}
                      {new Date(`${booking.checkOut.slice(0, 10)}T12:00:00`).toLocaleDateString(
                        undefined,
                        { day: 'numeric', month: 'short', year: 'numeric' },
                      )}
                    </small>
                  </span>
                </div>
                <div className="reservation-detail-row">
                  <span>
                    <strong>Guests</strong>
                    <small>
                      {booking.adults} {booking.adults === 1 ? 'adult' : 'adults'} ·{' '}
                      {booking.children} {booking.children === 1 ? 'child' : 'children'} ·{' '}
                      {booking.infants} {booking.infants === 1 ? 'infant' : 'infants'}
                    </small>
                  </span>
                </div>
                <div className="reservation-prices">
                  <h3>Price details</h3>
                  {quote && (
                    <>
                      <div>
                        <span>
                          {quote.nights} {quote.nights === 1 ? 'night' : 'nights'}
                        </span>
                        <span>{format(quote.subtotal, quote.currency)}</span>
                      </div>
                      {quote.repeatGuestDiscount > 0 && (
                        <div>
                          <span>Repeat guest discount</span>
                          <span>−{format(quote.repeatGuestDiscount, quote.currency)}</span>
                        </div>
                      )}
                      {quote.nonRefundableDiscount ? (
                        <div>
                          <span>Non-refundable rate discount</span>
                          <span>−{format(quote.nonRefundableDiscount, quote.currency)}</span>
                        </div>
                      ) : null}
                      <div>
                        <span>Cleaning fee</span>
                        <span>{format(quote.cleaningFee, quote.currency)}</span>
                      </div>
                      <div>
                        <span>Roam service fee</span>
                        <span>{format(quote.serviceFee, quote.currency)}</span>
                      </div>
                      {quote.tax > 0 && (
                        <div>
                          <span>Tax</span>
                          <span>{format(quote.tax, quote.currency)}</span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="reservation-total">
                    <strong>Total {booking.currency}</strong>
                    <strong>{format(booking.total, booking.currency)}</strong>
                  </div>
                </div>
              </aside>
            </div>
          </div>
        </div>
      )}
      {photoTourOpen && (
        <div
          className="photo-tour-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Photo tour of ${p.title}`}
          onClick={() => setPhotoTourOpen(false)}
        >
          <div className="photo-tour-panel" onClick={(e) => e.stopPropagation()}>
            <header className="photo-tour-header">
              <button
                type="button"
                aria-label="Close photo tour"
                onClick={() => setPhotoTourOpen(false)}
              >
                <X size={20} />
              </button>
              <strong>Photo tour</strong>
              <span>
                {p.images.length} {p.images.length === 1 ? 'photo' : 'photos'}
              </span>
            </header>
            <div className="photo-tour-scroll">
              <div className="photo-tour-content">
                <h1>{p.title}</h1>
                <div className="photo-tour-grid" aria-label={`All photos of ${p.title}`}>
                  {p.images.map((src, index) => (
                    <figure
                      className={index === 0 ? 'photo-tour-cover' : undefined}
                      key={`${src}-${index}`}
                    >
                      <img
                        src={src}
                        alt={`${p.title}, photo ${index + 1}`}
                        loading={index < 2 ? 'eager' : 'lazy'}
                      />
                    </figure>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {amenitiesOpen && (
        <div
          className="modal-backdrop amenities-popup"
          role="dialog"
          aria-modal="true"
          aria-label="All property amenities"
          onClick={() => setAmenitiesOpen(false)}
        >
          <div className="modal amenities-popup-panel" onClick={(event) => event.stopPropagation()}>
            <button
              className="modal-close"
              aria-label="Close amenities"
              onClick={() => setAmenitiesOpen(false)}
            >
              <X size={18} />
            </button>
            <h2>What this place offers</h2>
            <p className="amenities-popup-subtitle">
              {p.title} · Available features are selected by the host.
            </p>
            <div className="amenities-popup-list">
              <AmenityList amenities={p.amenities} showAllOptions />
            </div>
          </div>
        </div>
      )}
      {manualReviewOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Add existing guest review"
          onClick={() => !manualReviewBusy && setManualReviewOpen(false)}
        >
          <div className="modal manual-review-modal" onClick={(event) => event.stopPropagation()}>
            <button
              className="modal-close"
              aria-label="Close review form"
              disabled={manualReviewBusy}
              onClick={() => setManualReviewOpen(false)}
            >
              <X size={18} />
            </button>
            <h2>Add an existing guest review</h2>
            <p>Enter a real review you have permission to publish for this property.</p>
            <form
              className="form-stack"
              onSubmit={async (event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                setManualReviewBusy(true);
                setError('');
                try {
                  await api(`/properties/${p.id}/reviews`, {
                    method: 'POST',
                    body: JSON.stringify({
                      authorName: String(form.get('authorName') || ''),
                      rating: Number(form.get('rating')),
                      body: String(form.get('body') || ''),
                    }),
                  });
                  setManualReviewOpen(false);
                  router.refresh();
                } catch (cause) {
                  setError((cause as Error).message);
                } finally {
                  setManualReviewBusy(false);
                }
              }}
            >
              <label>
                Guest name
                <input name="authorName" required maxLength={100} />
              </label>
              <label>
                Rating
                <select name="rating" defaultValue="5">
                  {[5, 4, 3, 2, 1].map((rating) => (
                    <option value={rating} key={rating}>
                      {rating} / 5
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Review
                <textarea name="body" required minLength={10} maxLength={2000} rows={5} />
              </label>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button className="button" disabled={manualReviewBusy}>
                {manualReviewBusy ? 'Saving review…' : 'Add review'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
