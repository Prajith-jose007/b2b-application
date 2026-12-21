'use client';
import { Trash2, Upload } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { UAE_LOCATIONS, UAE_COUNTRY, isUae, type Property } from '@rental/types';
import { api } from '@/lib/client';
import { MAX_PROPERTY_IMAGES } from '@rental/validation';
import { amenityGroups, amenityIconFor, amenityValues } from '@/lib/amenities';
const buildingAmenities: Record<string, string[]> = {
  APARTMENT: ['Elevator', 'Doorman / security', 'Shared swimming pool', 'Shared gym', 'Balcony', 'On-site parking'],
  VILLA: ['Private garden', 'Private swimming pool', 'Garage', 'Outdoor dining area', 'Security system', 'BBQ area'],
  TOWNHOUSE: ['Private patio', 'Shared swimming pool', 'Community gym', 'Garage', 'Garden', 'Gated community'],
  CABIN: ['Fireplace', 'Mountain or forest views', 'Hot tub', 'Outdoor fire pit', 'Deck or porch', 'Hiking trail access'],
};
const buildingAmenityValues = new Set([...amenityValues, ...Object.values(buildingAmenities).flat()]);
const photoSections = [
  'Living room',
  'Kitchen',
  'Bedroom',
  'Washroom',
  'Dining area',
  'Parking',
  'Road side view',
];
export function ListingForm({
  property: p,
  done,
  adminHosts,
}: {
  property: Property | null;
  done: () => void;
  adminHosts?: { id: string; name: string; email: string }[];
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [imageUrls, setImageUrls] = useState(p?.images.join('\n') || ''),
    [imageSections, setImageSections] = useState<Record<string, string[]>>(
      p?.imageSections && typeof p.imageSections === 'object' ? p.imageSections : {},
    ),
    [country, setCountry] = useState(p?.country || UAE_COUNTRY),
    [city, setCity] = useState(p?.city || 'Dubai'),
    [area, setArea] = useState(p?.area || ''),
    [buildingType, setBuildingType] = useState(p?.buildingType || 'APARTMENT'),
    [amenities, setAmenities] = useState(p?.amenities.filter((value) => buildingAmenityValues.has(value)) || []),
    [otherAmenities, setOtherAmenities] = useState(p?.amenities.filter((value) => !buildingAmenityValues.has(value)).join(', ') || ''),
    [currency, setCurrency] = useState(p?.currency || 'AED'),
    [timezone, setTimezone] = useState(p?.timezone || 'Asia/Dubai'),
    [latitude, setLatitude] = useState(String(p?.latitude ?? 25.2)),
    [longitude, setLongitude] = useState(String(p?.longitude ?? 55.27));
  const location = UAE_LOCATIONS.find((l) => l.city.toLowerCase() === city.trim().toLowerCase());
  function toggleAmenity(value: string, checked: boolean) {
    setAmenities((current) => checked
      ? current.includes(value) ? current : [...current, value]
      : current.filter((item) => item !== value));
  }
  function changeCountry(value: string) {
    const previousUae = isUae(country),
      nextUae = isUae(value);
    setCountry(value);
    if (!p) {
      setCurrency(nextUae ? 'AED' : 'USD');
      setTimezone(nextUae ? 'Asia/Dubai' : 'America/Los_Angeles');
      if (previousUae !== nextUae) {
        setCity(nextUae ? 'Dubai' : '');
        setArea('');
        setLatitude(nextUae ? '25.20' : '34.13');
        setLongitude(nextUae ? '55.27' : '-116.31');
      }
    }
  }
  function changeCity(value: string) {
    setCity(value);
    if (isUae(country)) {
      const chosen = UAE_LOCATIONS.find((l) => l.city.toLowerCase() === value.trim().toLowerCase());
      if (chosen) {
        setLatitude(String(chosen.latitude));
        setLongitude(String(chosen.longitude));
        setArea('');
      }
    }
  }

  const photos = Array.from(
    new Set(
      imageUrls
        .split('\n')
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );
  const sectionPhotos = photoSections.flatMap((section) => imageSections[section] || []);
  const unassignedPhotos = photos.filter((url) => !sectionPhotos.includes(url));
  async function upload(section: string, files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError('');
    try {
      if (photos.length + files.length > MAX_PROPERTY_IMAGES)
        throw new Error(`A listing can have up to ${MAX_PROPERTY_IMAGES} photos. Remove a photo before adding more.`);
      for (const file of Array.from(files)) {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type))
          throw new Error('Choose JPEG, PNG, WebP, or AVIF photos.');
        if (file.size > 10 * 1024 * 1024) throw new Error('Each photo must be 10 MB or smaller.');
        const body = new FormData();
        body.append('file', file);
        const image = await api<{ url: string }>('/media/images', { method: 'POST', body });
        setImageSections((current) => ({
          ...current,
          [section]: [...(current[section] || []), image.url],
        }));
        setImageUrls((current) => [...new Set([...current.split('\n').map((v) => v.trim()).filter(Boolean), image.url])].join('\n'));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget),
      data: Record<string, unknown> = Object.fromEntries(f);
    for (const key of [
      'guests',
      'bedrooms',
      'beds',
      'bathrooms',
      'latitude',
      'longitude',
      'minNights',
      'maxNights',
    ])
      data[key] = Number(data[key]);
    data.nonRefundableOptionEnabled = f.get('nonRefundableOptionEnabled') === 'on';
    data.nonRefundableDiscountBps = Math.round(Number(f.get('nonRefundableDiscountPercent')) * 100);
    delete data.nonRefundableDiscountPercent;
    data.nightlyPrice = Math.round(Number(data.nightlyPrice) * 100);
    data.cleaningFee = Math.round(Number(data.cleaningFee) * 100);
    data.images = photos;
    data.imageSections = Object.fromEntries(
      Object.entries(imageSections).filter(([, urls]) => urls.length),
    );
    if (isUae(country)) data.country = UAE_COUNTRY;
    data.amenities = Array.from(new Set([
      ...amenities,
      ...otherAmenities.split(',').map((value) => value.trim()).filter(Boolean),
    ]));
    try {
      await api(
        adminHosts
          ? p
            ? `/admin/properties/${p.id}`
            : '/admin/properties'
          : p
            ? `/host/properties/${p.id}`
            : '/host/properties',
        {
          method: p ? 'PATCH' : 'POST',
          body: JSON.stringify(data),
        },
      );
      done();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function removePhoto(url: string) {
    setImageUrls((current) => current.split('\n').filter((value) => value.trim() !== url).join('\n'));
    setImageSections((current) => Object.fromEntries(
      Object.entries(current).map(([section, urls]) => [section, urls.filter((value) => value !== url)]),
    ));
    setError('');
  }
  function photoGrid(urls: string[], canAssign = false) {
    return urls.length ? <div className="listing-photo-grid">
      {urls.map((url) => <figure className="listing-photo" key={url}>
        <img src={url} alt="Property photo" />
        {photos[0] === url && <span className="photo-cover">Cover photo</span>}
        {canAssign && <select aria-label="Assign photo to a room or view" defaultValue="" onChange={(e) => {
          const section = e.target.value;
          if (!section) return;
          setImageSections((current) => ({ ...current, [section]: [...(current[section] || []), url] }));
        }}><option value="">Assign to section…</option>{photoSections.map((section) => <option key={section} value={section}>{section}</option>)}</select>}
        <button type="button" className="photo-remove" aria-label="Remove photo" disabled={busy} onClick={() => removePhoto(url)}>
          <Trash2 size={14} /> Remove
        </button>
      </figure>)}
    </div> : null;
  }
  return (
    <>
      <div className="eyebrow">MAKE YOURSELF KNOWN</div>
      <h2 className="page-title">
        {adminHosts
          ? p
            ? 'Edit listing.'
            : 'Add a new listing.'
          : p
            ? 'Refine your space.'
            : 'Share your somewhere.'}
      </h2>
      <p className="page-subtitle">
        {adminHosts && p
          ? 'Your changes preserve this listing’s current publication status.'
          : 'Listings are reviewed before publication. Changes to published listings require a fresh review.'}
      </p>
      <form className="form-stack" onSubmit={submit}>
        <div className="form-grid">
          {adminHosts && (
            <label className="full">
              {p && <input type="hidden" name="hostId" value={p.hostId} />}
              <select
                name="hostId"
                aria-label="Select property host"
                required
                defaultValue={p?.hostId || ''}
                disabled={!!p}
              >
                <option value="" disabled>
                  Select an active host
                </option>
                {p && !adminHosts.some((h) => h.id === p.hostId) && (
                  <option value={p.hostId}>{p.host?.name || 'Current host'}</option>
                )}
                {adminHosts.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.email})
                  </option>
                ))}
              </select>
              {!adminHosts.length && !p && (
                <small className="error">
                  No active hosts are available. A host account is required to own this listing.
                </small>
              )}
            </label>
          )}
          <label className="full">
            Listing title
            <input name="title" defaultValue={p?.title} required minLength={8} maxLength={150} />
          </label>
          <label className="full">
            What makes it special?
            <textarea
              name="description"
              defaultValue={p?.description}
              required
              minLength={30}
              maxLength={5000}
            />
          </label>
          <label>
            Country
            <input
              name="country"
              list="listing-countries"
              value={country}
              onChange={(e) => changeCountry(e.target.value)}
              required
            />
            <datalist id="listing-countries">
              <option value={UAE_COUNTRY} />
              <option value="United States" />
            </datalist>
          </label>
          <label>
            City / emirate
            <input
              name="city"
              list={isUae(country) ? 'listing-uae-cities' : undefined}
              value={city}
              onChange={(e) => changeCity(e.target.value)}
              minLength={2}
              required
            />
            <datalist id="listing-uae-cities">
              {UAE_LOCATIONS.map((l) => (
                <option key={l.city} value={l.city} />
              ))}
            </datalist>
          </label>
          <label className="full">
            Area / neighbourhood
            <input
              name="area"
              list="listing-uae-areas"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              maxLength={100}
              placeholder={
                isUae(country)
                  ? 'e.g. Dubai Marina or your neighbourhood'
                  : 'Optional neighbourhood'
              }
            />
            <datalist id="listing-uae-areas">
              {(isUae(country) ? location?.areas || [] : []).map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </label>
          <section className="full">
            <h3 className="room-heading">Rooms & capacity</h3>
            <p className="page-subtitle" style={{ fontSize: 12 }}>
              Enter bedroom, bed, and bathroom counts. Use 0 bedrooms for a studio.
            </p>
            <div className="form-grid">
              {[
                ['guests', 'Guests', p?.guests ?? 4, 1, 30],
                ['bedrooms', 'Bedrooms', p?.bedrooms ?? 1, 0, 20],
                ['beds', 'Beds', p?.beds ?? 1, 1, 40],
                ['bathrooms', 'Bathrooms', p?.bathrooms ?? 1, 1, 20],
              ].map(([name, label, value, min, max]) => (
                <label key={String(name)}>
                  {label}
                  <input
                    type="number"
                    name={String(name)}
                    defaultValue={value}
                    min={min}
                    max={max}
                    step="1"
                    required
                  />
                </label>
              ))}
            </div>
          </section>
          <label>
            Currency
            <select
              aria-label="Currency"
              name="currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              <option value="AED">AED — UAE dirham</option>
              <option value="USD">USD — US dollar</option>
              <option value="GBP">GBP — British pound</option>
            </select>
          </label>
          <label>
            Category
            <select name="category" defaultValue={p?.category || 'City stays'}>
              {['Cabins', 'Beachfront', 'Countryside', 'Design', 'City stays', 'Mountains'].map(
                (c) => (
                  <option key={c}>{c}</option>
                ),
              )}
            </select>
          </label>
          <label>
            Building type
            <select name="buildingType" value={buildingType} onChange={(e) => setBuildingType(e.target.value)}>
              <option value="APARTMENT">Apartment</option>
              <option value="VILLA">Villa</option>
              <option value="TOWNHOUSE">Townhouse</option>
              <option value="CABIN">Cabin</option>
            </select>
          </label>
          <label>
            Booking mode
            <select name="bookingMode" defaultValue={p?.bookingMode || 'INSTANT'}>
              <option value="INSTANT">Instant after payment</option>
              <option value="APPROVAL">Host approval required</option>
            </select>
          </label>
          <fieldset className="full guest-guide-fields">
            <legend>Cancellation policy</legend>
            <p className="page-subtitle">Set the cancellation terms guests will see for this listing.</p>
            <div className="cancellation-policy-card">
              <div><strong>Short-term stays</strong><span>For less than 28 nights</span></div>
              <strong className="cancellation-policy-value">Flexible</strong>
              <input type="hidden" name="shortTermCancellationPolicy" value="FLEXIBLE" />
            </div>
            <div className="cancellation-policy-card">
              <div><strong>Long-term stays</strong><span>For 28 nights or more</span></div>
              <strong className="cancellation-policy-value">Firm Long Term</strong>
              <input type="hidden" name="longTermCancellationPolicy" value="FIRM_LONG_TERM" />
            </div>
            <div className="cancellation-policy-card cancellation-nonrefundable">
              <div>
                <strong>Non-refundable option</strong>
                <span>For short-term stays, guests pay 10% less for you to keep your full payout if they cancel.</span>
              </div>
              <label className="cancellation-switch">
                <span className="sr-only">Offer the non-refundable option</span>
                <input type="checkbox" name="nonRefundableOptionEnabled" defaultChecked={p?.nonRefundableOptionEnabled ?? true} />
                <span aria-hidden="true" />
              </label>
              <input type="hidden" name="nonRefundableDiscountPercent" value="10" />
            </div>
            <p className="cancellation-policy-note">All standard stay policies include a 24-hour free cancellation period when eligible.</p>
          </fieldset>
          {[
            [
              'minNights',
              'Minimum nights',
              (p as Property & { minNights?: number })?.minNights || 1,
            ],
            [
              'maxNights',
              'Maximum nights',
              (p as Property & { maxNights?: number })?.maxNights || 90,
            ],
            ['nightlyPrice', `Nightly price (${currency})`, p ? p.nightlyPrice / 100 : 150],
            ['cleaningFee', `Cleaning fee (${currency})`, p ? p.cleaningFee / 100 : 40],
          ].map(([name, label, value]) => (
            <label key={String(name)}>
              {label}
              <input
                type="number"
                name={String(name)}
                defaultValue={value}
                step={
                  ['latitude', 'longitude', 'nightlyPrice', 'cleaningFee'].includes(String(name))
                    ? 'any'
                    : '1'
                }
                required
              />
            </label>
          ))}
          <label className="full">
            Time zone
            <input
              name="timezone"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              required
            />
          </label>
          <label>
            Approximate latitude
            <input
              name="latitude"
              type="number"
              min="-90"
              max="90"
              step="any"
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              required
            />
          </label>
          <label>
            Approximate longitude
            <input
              name="longitude"
              type="number"
              min="-180"
              max="180"
              step="any"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              required
            />
          </label>
          <p className="full page-subtitle" style={{ fontSize: 11 }}>
            Suggested pins use approximate city centres. Adjust the coordinates for your property.
          </p>
          <section className="full listing-photos" aria-label="Listing photos">
            <div className="photo-heading">
              <h3>Photos by room or view</h3>
              <span>{photos.length} / {MAX_PROPERTY_IMAGES}</span>
            </div>
            <p className="page-subtitle">
              Add photos to the matching section. Upload JPEG, PNG, WebP, or AVIF files, up to 10 MB each.
              The first photo is used as the listing cover.
            </p>
            <div className="photo-section-grid">
              {photoSections.map((section) => <section className="photo-section" key={section}>
                <div className="photo-section-heading"><h4>{section}</h4><span>{(imageSections[section] || []).length} photos</span></div>
                <label className="photo-upload">
                  <Upload size={18} />
                  <span>{busy ? 'Uploading photos…' : `Add ${section.toLowerCase()} photos`}</span>
                  <input type="file" aria-label={`Upload ${section} photos`} accept="image/jpeg,image/png,image/webp,image/avif" multiple disabled={busy}
                    onChange={(e) => { void upload(section, e.target.files); e.target.value = ''; }} />
                </label>
                {photoGrid(imageSections[section] || [])}
              </section>)}
            </div>
            {unassignedPhotos.length > 0 && <div className="photo-section photo-section-unassigned">
              <div className="photo-section-heading"><h4>Other photos</h4><span>{unassignedPhotos.length} photos</span></div>
              <p className="page-subtitle">Previously added or pasted image URLs that are not assigned to a room.</p>
              {photoGrid(unassignedPhotos, true)}
            </div>}
            {!photos.length && (
              <p className="page-subtitle">Add at least one photo before saving.</p>
            )}
            <label className="field">
              Image URLs (one per line)
              <textarea
                name="images"
                value={imageUrls}
                onChange={(e) => setImageUrls(e.target.value)}
                disabled={busy}
                placeholder="Or paste HTTPS image URLs here"
                required
              />
            </label>
          </section>
          <fieldset className="full guest-guide-fields">
            <legend>Guest check-in guide</legend>
            <p className="page-subtitle">Room, block/floor/door, Wi-Fi, and self check-in details are sent to confirmed guests on check-in day.</p>
            <label className="field full">Room / apartment number
              <input name="roomNumber" defaultValue={p?.roomNumber || ''} maxLength={100} placeholder="For example, Apartment 502" />
            </label>
            <label className="field full">Block, floor, and door details
              <input name="blockFloorDoor" defaultValue={p?.blockFloorDoor || ''} maxLength={200} placeholder="For example, Block A, 15th floor, door A1507-1" />
            </label>
            <label className="field full">Auto-generated 4-digit lockbox code
              <input value={p?.lockboxCode || 'Generated automatically when this listing is saved'} readOnly />
              <small>This code is kept for this property and sent to guests with confirmed bookings. Set your physical lockbox to this code.</small>
            </label>
            <label className="field full">Video tour URL
              <input name="checkInVideoUrl" type="url" defaultValue={p?.checkInVideoUrl || ''} placeholder="https://…" />
            </label>
            <label className="field full">Equipment instructions
              <textarea name="equipmentGuide" defaultValue={p?.equipmentGuide || ''} maxLength={3000} placeholder="Explain how to use the gas, water heater, lights, and other equipment." />
            </label>
            <div className="guest-guide-wifi">
              <label className="field">Wi-Fi network name
                <input name="wifiNetwork" defaultValue={p?.wifiNetwork || ''} maxLength={100} autoComplete="off" />
              </label>
              <label className="field">Wi-Fi password
                <input name="wifiPassword" defaultValue={p?.wifiPassword || ''} maxLength={100} autoComplete="off" />
              </label>
            </div>
            <label className="field full">House rules: do’s and don’ts
              <textarea name="guestRules" defaultValue={p?.guestRules || ''} maxLength={2000} placeholder="Quiet hours, smoking rules, visitor policy, and anything guests should know." />
            </label>
          </fieldset>
          <fieldset className="full building-amenities amenity-picker">
            <legend>What this place offers</legend>
            <p className="page-subtitle">Choose every feature guests can expect. Building suggestions update with the building type.</p>
            <section className="building-suggestions">
              <h4>Suggested for this building</h4>
              <div className="amenity-options">
                {buildingAmenities[buildingType].map((amenity) => {
                  const ItemIcon = amenityIconFor(amenity);
                  return <label key={amenity}><input type="checkbox" checked={amenities.includes(amenity)} onChange={(e) => toggleAmenity(amenity, e.target.checked)} /><ItemIcon size={15} />{amenity}</label>;
                })}
              </div>
            </section>
            <div className="amenity-groups">
              {amenityGroups.map((group) => {
                const GroupIcon = group.icon;
                const selectedCount = group.items.filter((item) => amenities.includes(item.value)).length;
                return <details className="amenity-group" key={group.name}>
                  <summary><span><GroupIcon size={17} />{group.name}</span><small>{selectedCount ? `${selectedCount} selected` : `${group.items.length} options`}</small></summary>
                  <div className="amenity-options">
                    {group.items.map((item) => {
                      const ItemIcon = amenityIconFor(item.value);
                      return <label className="amenity-option" key={item.value}>
                        <input type="checkbox" checked={amenities.includes(item.value)} onChange={(e) => toggleAmenity(item.value, e.target.checked)} />
                        <ItemIcon size={16} aria-hidden="true" />
                        <span><strong>{item.label}</strong>{item.description && <small>{item.description}</small>}</span>
                      </label>;
                    })}
                  </div>
                </details>;
              })}
            </div>
            <label className="field other-amenities">Other features (comma separated)
              <textarea value={otherAmenities} onChange={(e) => setOtherAmenities(e.target.value)} placeholder="Add any other features your place offers" />
            </label>
          </fieldset>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="button" disabled={busy}>
          {busy
            ? 'Saving…'
            : adminHosts
              ? p
                ? 'Save changes'
                : 'Create listing'
              : 'Submit for review'}
        </button>
      </form>
    </>
  );
}
