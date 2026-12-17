'use client';
import { useState, useEffect, useCallback, type CSSProperties } from 'react';
import {
  Search,
  CalendarDays,
  Users,
  SlidersHorizontal,
  ArrowUpRight,
  Armchair,
  Building2,
  LayoutGrid,
  Map,
  X,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { UAE_COUNTRY, type Property } from '@rental/types';
import { api } from '@/lib/client';
import { PropertyCard } from './property-card';
import { useCurrency } from './currency';
import Link from 'next/link';
const categories = [
  ['City stays', Building2],
  ['Design', Armchair],
] as const;
const arrivalFrames = [
  '/hero/arrival-00-keycode.jpg',
];
export function Explore({
  initial,
  initialError,
  initialCursor = null,
}: {
  initial: Property[];
  initialError?: string;
  initialCursor?: string | null;
}) {
  const { format } = useCurrency();
  const [properties, setProperties] = useState(initial),
    [listingChoices, setListingChoices] = useState(initial),
    [category, setCategory] = useState(''),
    [search, setSearch] = useState(''),
    [guests, setGuests] = useState(''),
    [checkIn, setCheckIn] = useState(''),
    [checkOut, setCheckOut] = useState(''),
    [calendarOpen, setCalendarOpen] = useState(false),
    [availabilityRanges, setAvailabilityRanges] = useState<{ checkIn: string; checkOut: string }[]>([]),
    [availabilityLoading, setAvailabilityLoading] = useState(false),
    [availabilityFailed, setAvailabilityFailed] = useState(false),
    [availabilityMonth, setAvailabilityMonth] = useState(() => {
      const today = new Date();
      return new Date(today.getFullYear(), today.getMonth(), 1);
    }),
    [sort, setSort] = useState('recommended'),
    [maxPrice, setMaxPrice] = useState(''),
    [country, setCountry] = useState(''),
    [currency, setCurrency] = useState(''),
    [bedrooms, setBedrooms] = useState(''),
    [beds, setBeds] = useState(''),
    [bathrooms, setBathrooms] = useState(''),
    [filters, setFilters] = useState(false),
    [map, setMap] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(initialError || ''),
    [cursor, setCursor] = useState(initialCursor);
  const [heroPhotoIndex, setHeroPhotoIndex] = useState(0);
  const [bannerSettings, setBannerSettings] = useState<{
    homepageBannerPhotos?: string[];
    homepageBannerPhotosCustomized?: boolean;
    homepageBannerStill?: string | null;
    homepageHeroLayout?: 'CAROUSEL_LEFT' | 'CAROUSEL_RIGHT';
    homepageCarouselWidth?: '60' | '70';
    homepageSearchCta?: string;
    homepageEditorialCta?: string;
  }>({});
  useEffect(() => {
    api<{ homepageBannerPhotos?: string[]; homepageBannerPhotosCustomized?: boolean; homepageBannerStill?: string | null; homepageHeroLayout?: 'CAROUSEL_LEFT' | 'CAROUSEL_RIGHT'; homepageCarouselWidth?: '60' | '70'; homepageSearchCta?: string; homepageEditorialCta?: string }>('/content/configuration')
      .then(setBannerSettings)
      .catch(() => {});
  }, []);
  useEffect(() => {
    api.page<Property>('/properties?limit=100')
      .then((result) => setListingChoices(result.data))
      .catch(() => {});
  }, []);
  const selectedRoom = listingChoices.find((property) => property.title === search);
  useEffect(() => {
    setAvailabilityRanges([]);
    setAvailabilityFailed(false);
    if (!selectedRoom) {
      setAvailabilityLoading(false);
      return;
    }
    let active = true;
    setAvailabilityLoading(true);
    api<{ checkIn: string; checkOut: string }[]>(`/properties/${selectedRoom.id}/availability`)
      .then((ranges) => active && setAvailabilityRanges(Array.isArray(ranges) ? ranges : []))
      .catch(() => {
        if (!active) return;
        setAvailabilityRanges([]);
        setAvailabilityFailed(true);
      })
      .finally(() => active && setAvailabilityLoading(false));
    return () => {
      active = false;
    };
  }, [selectedRoom?.id]);
  const searchCalendarMonths = Array.from({ length: 2 }, (_, offset) => {
    const month = new Date(availabilityMonth.getFullYear(), availabilityMonth.getMonth() + offset, 1);
    const dayCount = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    return {
      month,
      firstWeekday: month.getDay(),
      days: Array.from({ length: dayCount }, (_, index) => new Date(month.getFullYear(), month.getMonth(), index + 1)),
    };
  });
  const dateKey = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const isSearchDateUnavailable = (date: Date) => {
    const key = dateKey(date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return date < today || availabilityRanges.some(
      (range) => key >= range.checkIn.slice(0, 10) && key < range.checkOut.slice(0, 10),
    );
  };
  const chooseSearchDate = (date: Date) => {
    if (!selectedRoom || isSearchDateUnavailable(date)) return;
    const selected = dateKey(date);
    if (!checkIn || checkOut || selected <= checkIn) {
      setCheckIn(selected);
      setCheckOut('');
      return;
    }
    const overlapsBooking = availabilityRanges.some(
      (range) => range.checkIn.slice(0, 10) < selected && range.checkOut.slice(0, 10) > checkIn,
    );
    if (overlapsBooking) return;
    setCheckOut(selected);
    setCalendarOpen(false);
  };
  const load = useCallback(
    async (nextCategory = category, append = false, searchOverride = search) => {
      if ((maxPrice || sort === 'price-asc' || sort === 'price-desc') && !currency) {
        setError('Choose AED, USD, or GBP before filtering or sorting by price.');
        return;
      }
      setLoading(true);
      setError('');
      const q = new URLSearchParams();
      if (searchOverride) q.set('search', searchOverride);
      if (nextCategory && nextCategory !== 'All stays') q.set('category', nextCategory);
      if (guests) q.set('guests', guests);
      if (checkIn && checkOut) {
        q.set('checkIn', checkIn);
        q.set('checkOut', checkOut);
      }
      if (maxPrice) q.set('maxPrice', String(Math.round(Number(maxPrice) * 100)));
      if (country) q.set('country', country);
      if (currency) q.set('currency', currency);
      if (bedrooms !== '') q.set('bedrooms', bedrooms);
      if (beds) q.set('beds', beds);
      if (bathrooms) q.set('bathrooms', bathrooms);
      q.set('sort', sort);
      if (append && cursor) q.set('cursor', cursor);
      try {
        const result = await api.page<Property>(`/properties?${q}`);
        setProperties((prev) => (append ? [...prev, ...result.data] : result.data));
        setCursor(result.page.nextCursor);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [
      category,
      search,
      guests,
      checkIn,
      checkOut,
      maxPrice,
      sort,
      cursor,
      country,
      currency,
      bedrooms,
      beds,
      bathrooms,
    ],
  );
  const mapCenter = properties[0]
    ? `${properties[0].latitude},${properties[0].longitude}`
    : '25.2,55.27';
  const propertyHeroPhotos = Array.from(
    new globalThis.Map<string, { src: string; title: string; city: string }>(
      properties
        .flatMap((property) => {
          const livingRoomPhotos = Object.entries(property.imageSections || {})
            .filter(([section]) => section.toLowerCase().includes('living room'))
            .flatMap(([, images]) => images);
          const images = livingRoomPhotos.length ? livingRoomPhotos : property.images.slice(0, 1);
          return images.map((src) => [src, { src, title: property.title, city: property.city }] as const);
        })
        .filter(([src]) => !!src),
    ).values(),
  );
  const customHeroPhotos = (bannerSettings.homepageBannerPhotos || []).map((src) => ({
    src,
    title: 'Featured holiday home',
    city: '',
  }));
  const heroPhotos = bannerSettings.homepageBannerPhotosCustomized
    ? customHeroPhotos
    : customHeroPhotos.length ? customHeroPhotos : propertyHeroPhotos;
  const activeHeroPhoto = heroPhotos[heroPhotoIndex % Math.max(heroPhotos.length, 1)];
  useEffect(() => {
    if (heroPhotos.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      return;
    const timer = window.setInterval(() => setHeroPhotoIndex((index) => (index + 1) % heroPhotos.length), 5200);
    return () => window.clearInterval(timer);
  }, [heroPhotos.length]);
  function selectCategory(value: string) {
    setCategory(value);
    void load(value);
  }
  return (
    <>
      <section className={`hero hero-split ${bannerSettings.homepageHeroLayout === 'CAROUSEL_RIGHT' ? 'carousel-right' : ''}`} style={{ '--carousel-width': `${bannerSettings.homepageCarouselWidth || '60'}%` } as CSSProperties}>
        <div className="hero-panel hero-gallery">
          {activeHeroPhoto && <img
            key={activeHeroPhoto.src}
            className="hero-panel-image hero-gallery-image"
            src={activeHeroPhoto.src}
            alt={`${activeHeroPhoto.title} living room${activeHeroPhoto.city ? ` in ${activeHeroPhoto.city}` : ''}`}
          />}
          {heroPhotos.length > 1 && (
            <div className="hero-gallery-controls" aria-label="Property photo slides">
              <button type="button" aria-label="Previous property photo" onClick={() => setHeroPhotoIndex((index) => (index - 1 + heroPhotos.length) % heroPhotos.length)}>‹</button>
              <span>{String((heroPhotoIndex % heroPhotos.length) + 1).padStart(2, '0')} / {String(heroPhotos.length).padStart(2, '0')}</span>
              <button type="button" aria-label="Next property photo" onClick={() => setHeroPhotoIndex((index) => (index + 1) % heroPhotos.length)}>›</button>
            </div>
          )}
        </div>
        <div className="hero-panel hero-arrival" aria-label="Guests arriving at their holiday home">
          <img
            className="hero-panel-image hero-arrival-still"
            src={bannerSettings.homepageBannerStill || arrivalFrames[0]}
            alt="Guest entering a holiday apartment using a keypad lock"
          />
        </div>
      </section>
      <form
        className="search-bar"
        onSubmit={(e) => {
          e.preventDefault();
          if (checkIn && checkOut && checkOut <= checkIn) {
            setError('Check-out must be after check-in.');
            return;
          }
          void load();
          document.getElementById('stays')?.scrollIntoView({ behavior: 'smooth' });
        }}
      >
        <label className="search-destination">
          <Building2 size={19} />
          <span>
            <b>Choose your room</b>
            <select
              aria-label="Choose your room"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCheckIn('');
                setCheckOut('');
              }}
            >
              <option value="">Select a room</option>
              {listingChoices.map((property) => (
                <option key={property.id} value={property.title}>
                  {property.title}
                </option>
              ))}
            </select>
          </span>
        </label>
        <label>
          <CalendarDays size={18} />
          <span>
            <b>Check in</b>
            <button type="button" className="search-date-trigger" aria-label="Choose check-in date" onClick={() => setCalendarOpen(true)}>
              {checkIn ? new Date(`${checkIn}T12:00:00`).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'dd/mm/yyyy'}
            </button>
          </span>
        </label>
        <label>
          <CalendarDays size={18} />
          <span>
            <b>Check out</b>
            <button type="button" className="search-date-trigger" aria-label="Choose check-out date" onClick={() => setCalendarOpen(true)}>
              {checkOut ? new Date(`${checkOut}T12:00:00`).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'dd/mm/yyyy'}
            </button>
          </span>
        </label>
        <label className="search-guests">
          <Users size={19} />
          <span>
            <b>Guests</b>
            <input
              type="number"
              min="1"
              max="16"
              step="1"
              inputMode="numeric"
              aria-label="Number of guests"
              placeholder="Add guests"
              value={guests}
              onChange={(e) => setGuests(e.target.value)}
            />
          </span>
        </label>
        {calendarOpen && (
          <div className="search-calendar-popover">
            <div className="search-calendar-toolbar">
              <button type="button" aria-label="Previous months" onClick={() => setAvailabilityMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
                <ChevronLeft size={18} />
              </button>
              <strong>{checkIn ? (checkOut ? 'Dates selected' : 'Choose check-out') : 'Choose check-in'}</strong>
              <button type="button" aria-label="Next months" onClick={() => setAvailabilityMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
                <ChevronRight size={18} />
              </button>
              <button type="button" className="search-calendar-close" aria-label="Close calendar" onClick={() => setCalendarOpen(false)}><X size={17} /></button>
            </div>
            {!selectedRoom ? (
              <p className="search-calendar-hint">Choose a room first to see its available dates.</p>
            ) : availabilityLoading ? (
              <p className="search-calendar-hint">Loading availability…</p>
            ) : availabilityFailed ? (
              <p className="search-calendar-hint">Availability could not be loaded. Please try again.</p>
            ) : (
              <div className="search-calendar-months">
                {searchCalendarMonths.map(({ month, firstWeekday, days }) => (
                  <section className="search-calendar-month" key={`${month.getFullYear()}-${month.getMonth()}`}>
                    <h3>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
                    <div className="search-calendar-grid">
                      {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => <span className="weekday" key={day}>{day}</span>)}
                      {Array.from({ length: firstWeekday }, (_, index) => <span key={`blank-${index}`} />)}
                      {days.map((date) => {
                        const key = dateKey(date);
                        const unavailable = !selectedRoom || availabilityLoading || availabilityFailed || isSearchDateUnavailable(date);
                        const selected = key === checkIn || key === checkOut;
                        const inStay = checkIn && checkOut && key > checkIn && key < checkOut;
                        const crossesBooking = !!checkIn && !checkOut && key > checkIn && availabilityRanges.some(
                          (range) => range.checkIn.slice(0, 10) < key && range.checkOut.slice(0, 10) > checkIn,
                        );
                        return (
                          <button type="button" key={key} disabled={unavailable || crossesBooking} aria-label={`${key}${unavailable || crossesBooking ? ', unavailable' : ', available'}`} className={`${unavailable || crossesBooking ? 'unavailable' : 'available'}${selected ? ' selected' : ''}${inStay ? ' in-stay' : ''}`} onClick={() => chooseSearchDate(date)}>
                            {date.getDate()}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
            <div className="search-calendar-legend"><span><i className="available-mark" /> Available</span><span><i className="unavailable-mark" /> Booked</span></div>
          </div>
        )}
        <button type="submit" className="search-submit" disabled={loading}>
          <Search size={20} />
          <span>{bannerSettings.homepageSearchCta || 'Search holiday homes'}</span>
        </button>
      </form>
      <section className="explore-section" id="stays">
        <div className="section-heading">
          <div>
            <div className="eyebrow">FIND YOUR PLACE TO UNWIND</div>
            <h2>
              Book with Confidence. <em>Make yourself at home.</em>
            </h2>
          </div>
          <p>
            Browse homes with room to relax, cook, and reconnect.
            <br />
            Choose dates and find the right fit.
          </p>
        </div>
        <div className="category-row">
          <div className="categories">
            {categories.map(([name, Icon]) => (
              <button
                key={name}
                className={category === name ? 'category active' : 'category'}
                onClick={() => selectCategory(name)}
              >
                <Icon size={20} strokeWidth={1.5} />
                {name}
              </button>
            ))}
          </div>
          <button
            className={`filter-button ${filters ? 'selected' : ''}`}
            onClick={() => setFilters(!filters)}
          >
            <SlidersHorizontal size={16} />
            Filters{maxPrice && <span className="filter-dot" />}
          </button>
        </div>
        {filters && (
          <div className="filter-panel">
            <label>
              Country
              <select
                aria-label="Filter country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              >
                <option value="">All countries</option>
                <option value={UAE_COUNTRY}>United Arab Emirates</option>
                <option value="United States">United States</option>
              </select>
            </label>
            <label>
              Currency
              <select
                aria-label="Filter currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="">All currencies</option>
                <option value="AED">AED</option>
                <option value="USD">USD</option>
                <option value="GBP">GBP</option>
              </select>
            </label>
            <label>
              Bedrooms
              <select
                aria-label="Minimum bedrooms"
                value={bedrooms}
                onChange={(e) => setBedrooms(e.target.value)}
              >
                <option value="">Any</option>
                <option value="0">Studio</option>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}+
                  </option>
                ))}
              </select>
            </label>
            <label>
              Beds
              <select
                aria-label="Minimum beds"
                value={beds}
                onChange={(e) => setBeds(e.target.value)}
              >
                <option value="">Any</option>
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}+
                  </option>
                ))}
              </select>
            </label>
            <label>
              Bathrooms
              <select
                aria-label="Minimum bathrooms"
                value={bathrooms}
                onChange={(e) => setBathrooms(e.target.value)}
              >
                <option value="">Any</option>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}+
                  </option>
                ))}
              </select>
            </label>
            <label>
              Maximum nightly price {currency ? `(${currency})` : ''}
              <input
                type="number"
                min="1"
                placeholder="No maximum"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
              />
            </label>
            <label>
              Sort by
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="recommended">Recommended</option>
                <option value="price-asc">Price: low to high</option>
                <option value="price-desc">Price: high to low</option>
              </select>
            </label>
            <button
              className="button"
              onClick={() => {
                void load();
                setFilters(false);
              }}
            >
              Apply filters
            </button>
            <button
              className="text-button"
              onClick={() => {
                setMaxPrice('');
                setSort('recommended');
              }}
            >
              Reset values
            </button>
          </div>
        )}
        <div className="results-label">
          <span>
            {loading ? 'Finding holiday homes…' : `${properties.length} holiday homes to explore`}
          </span>
          <button className="text-button" onClick={() => setMap(!map)}>
            {map ? <LayoutGrid size={15} /> : <Map size={15} />}{' '}
            {map ? 'Show collection' : 'Explore map'}
          </button>
        </div>
        {error && (
          <div className="notice error" role="alert">
            {error}{' '}
            <button className="text-button" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
        {loading ? (
          <div className="property-grid">
            {[1, 2, 3, 4].map((i) => (
              <div className="skeleton" key={i} />
            ))}
          </div>
        ) : properties.length === 0 && !error ? (
          <div className="empty-state">
            <h3>No stays found for this search</h3>
            <p>Try another destination, category, or date range.</p>
          </div>
        ) : (
          <div className={map ? 'map-results' : ''}>
            <div className="property-grid">
              {properties.map((p) => (
                <PropertyCard key={p.id} property={p} />
              ))}
            </div>
            {map && (
              <div className="map-panel">
                <iframe
                  title="Map of stay locations"
                  src={`https://maps.google.com/maps?q=${mapCenter}&hl=en&z=11&output=embed`}
                  loading="lazy"
                />
                <div className="map-location-list">
                  <b>Explore these locations</b>
                  {properties.map((p) => (
                    <Link key={p.id} href={`/properties/${p.id}`}>
                      {p.city}
                      <span>
                        {format(p.nightlyPrice, p.currency)} / night <ArrowUpRight size={12} />
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        {cursor && !loading && (
          <div style={{ textAlign: 'center', marginTop: 35 }}>
            <button className="button button-outline" onClick={() => void load(category, true)}>
              Discover more stays <ArrowRight size={15} />
            </button>
          </div>
        )}
      </section>
      <section className="editorial">
        <div className="editorial-image">
          <img
            src="https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85"
            alt="Warm, comfortable living room in a holiday home"
          />
        </div>
        <div className="editorial-copy">
          <div className="eyebrow">A PLACE TO COME BACK TO</div>
          <h2>
            Your own space.
            <br />
            Your kind of holiday.
          </h2>
          <p>
            Slow breakfasts, evenings together, and room for everyone to settle in. Find a holiday
            home that makes time away feel effortless.
          </p>
          <label className="editorial-room-picker">
            <span>Choose your room</span>
            <select value={search} aria-label="Choose your room" onChange={(e) => setSearch(e.target.value)}>
              <option value="">Select a listing</option>
              {listingChoices.map((property) => (
                <option key={property.id} value={property.title}>{property.title}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button"
            disabled={!search || loading}
            onClick={() => {
              void load(category, false, search);
              document.getElementById('stays')?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            {bannerSettings.homepageEditorialCta || 'Explore Our Properties'} <ArrowUpRight size={16} />
          </button>
        </div>
        <div className="editorial-stamp">
          TAKE THE
          <br />
          <em>scenic</em>
          <br />
          ROUTE ↗
        </div>
      </section>
    </>
  );
}
