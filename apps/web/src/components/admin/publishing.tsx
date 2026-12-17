'use client';
import { useEffect, useState, type FormEvent, type CSSProperties } from 'react';
import { api } from '@/lib/client';
import { Eye, FilePlus2, FileText, Search, ExternalLink, Save } from 'lucide-react';
import {
  ControlHeading,
  ErrorNotice,
  Badge,
  Fields,
  SaveForm,
  type Field,
} from './control-ui';
type Entry = {
  id: string;
  slug: string;
  kind: string;
  title: string;
  body: string;
  seoDescription: string;
  status: string;
  version: number;
};
const emptyValues = { title: '', slug: '', kind: 'PAGE', body: '', seoDescription: '', status: 'DRAFT' };
export function AdminPublishing() {
  const [rows, setRows] = useState<Entry[]>([]),
    [editing, setEditing] = useState<Entry | null | undefined>(),
    [values, setValues] = useState<Record<string, string>>(emptyValues),
    [filter, setFilter] = useState('ALL'),
    [search, setSearch] = useState(''),
    [preview, setPreview] = useState(false),
    [error, setError] = useState(''),
    [formError, setFormError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    try {
      setRows(await api('/admin/content'));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const visibleRows = rows.filter((row) =>
    (filter === 'ALL' || row.kind === filter) &&
    `${row.title} ${row.slug}`.toLowerCase().includes(search.toLowerCase()),
  );
  function selectEntry(entry: Entry | null) {
    setEditing(entry);
    setValues(entry ? {
      title: entry.title,
      slug: entry.slug,
      kind: entry.kind,
      body: entry.body,
      seoDescription: entry.seoDescription || '',
      status: entry.status,
    } : { ...emptyValues });
    setPreview(false);
    setFormError('');
  }
  function updateValue(key: string, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (editing === undefined) return;
    setBusy(true);
    setFormError('');
    try {
      const saved = await api<Entry>(`/admin/content${editing ? '/' + editing.id : ''}`, {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({
          ...values,
          seoDescription: values.seoDescription || '',
          ...(editing ? { version: editing.version } : {}),
        }),
      });
      await load();
      setEditing(saved);
      setValues({ title: saved.title, slug: saved.slug, kind: saved.kind, body: saved.body, seoDescription: saved.seoDescription || '', status: saved.status });
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <ControlHeading
        title="Pages"
        description="Create and publish website pages, banners, and notification content."
      />
      <ErrorNotice error={error} />
      <div className="cms-admin-workspace">
        <aside className="cms-admin-library">
          <div className="cms-library-top">
            <h3>Site content</h3>
            <button type="button" className="button" onClick={() => selectEntry(null)}><FilePlus2 size={16} /> Add new</button>
          </div>
          <label className="cms-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search pages" aria-label="Search site content" /></label>
          <div className="cms-filter-tabs" aria-label="Filter content type">
            {[['ALL', 'All'], ['PAGE', 'Pages'], ['BANNER', 'Banners'], ['NOTIFICATION', 'Notifications']].map(([value, label]) => <button type="button" key={value} className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>{label}</button>)}
          </div>
          <div className="cms-entry-list">
            {visibleRows.map((entry) => <button type="button" key={entry.id} className={`cms-entry-item ${editing?.id === entry.id ? 'selected' : ''}`} onClick={() => selectEntry(entry)}>
              <FileText size={18} />
              <span><strong>{entry.title}</strong><small>/{entry.kind === 'PAGE' ? 'pages/' : ''}{entry.slug}</small></span>
              <Badge value={entry.status} />
            </button>)}
            {!visibleRows.length && <p className="cms-list-empty">No matching content. Add a new item to get started.</p>}
          </div>
          <p className="cms-library-foot">Published pages appear on your website. Banners and notification copy are managed here.</p>
        </aside>

        <section className="cms-admin-editor">
          {editing === undefined ? <div className="cms-editor-empty"><FileText size={34} /><h3>Select a page to edit</h3><p>Choose content from the left or create a new page.</p><button type="button" className="button" onClick={() => selectEntry(null)}><FilePlus2 size={16} /> Create a page</button></div> : <>
            <header className="cms-editor-toolbar">
              <div><span className="cms-editor-context">{editing ? 'Editing' : 'New content'}</span><strong>{values.title || 'Untitled'}</strong></div>
              <div className="cms-toolbar-actions">
                {editing?.kind === 'PAGE' && editing.status === 'PUBLISHED' && <a className="button secondary" href={`/pages/${editing.slug}`} target="_blank" rel="noreferrer"><ExternalLink size={15} /> View page</a>}
                <button type="button" className={`button secondary ${preview ? 'is-active' : ''}`} onClick={() => setPreview((v) => !v)}><Eye size={16} /> {preview ? 'Edit' : 'Preview'}</button>
                <button form="cms-content-form" className="button" disabled={busy}><Save size={16} /> {busy ? 'Saving…' : 'Save'}</button>
              </div>
            </header>
            <form id="cms-content-form" className="cms-editor-grid" onSubmit={save}>
              <main className="cms-editor-main">
                {preview ? <article className="cms-live-preview"><span className="cms-preview-label">Preview · plain text</span><h1>{values.title || 'Untitled page'}</h1><div>{values.body || 'Your page content will appear here.'}</div></article> : <>
                  <input className="cms-title-input" aria-label="Page title" placeholder="Add title" required minLength={3} maxLength={150} value={values.title} onChange={(e) => updateValue('title', e.target.value)} />
                  <div className="cms-permalink"><span>Permalink</span><span>/pages/</span><input aria-label="URL slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={80} placeholder="page-slug" value={values.slug} onChange={(e) => updateValue('slug', e.target.value)} /></div>
                  <div className="cms-writing-tools"><span>Content</span><span>Plain text editor</span></div>
                  <textarea className="cms-content-editor" aria-label="Page content" placeholder="Start writing…" required minLength={10} maxLength={20000} value={values.body} onChange={(e) => updateValue('body', e.target.value)} />
                  <small className="cms-editor-help">Use line breaks to structure your text. HTML and scripts are not supported.</small>
                </>}
                <ErrorNotice error={formError} />
              </main>
              <aside className="cms-editor-settings">
                <section className="cms-settings-card"><h3>Publish</h3><label>Status<select value={values.status} onChange={(e) => updateValue('status', e.target.value)}><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="ARCHIVED">Archived</option></select></label><label>Content type<select value={values.kind} onChange={(e) => updateValue('kind', e.target.value)}><option value="PAGE">Page</option><option value="BANNER">Banner</option><option value="NOTIFICATION">Notification</option></select></label><p>Changes are saved as a draft until you choose Published.</p></section>
                <section className="cms-settings-card"><h3>Search appearance</h3><label>SEO description<textarea rows={4} maxLength={300} placeholder="Short description for search results" value={values.seoDescription} onChange={(e) => updateValue('seoDescription', e.target.value)} /></label><small>{values.seoDescription.length}/300 characters</small></section>
                {editing && <section className="cms-settings-card"><h3>Revision</h3><p>Version {editing.version}</p><small>Edits use version checks to avoid overwriting newer changes.</small></section>}
              </aside>
            </form>
          </>}
        </section>
      </div>
    </>
  );
}
export function AdminGeneralSettings() {
  const [values, setValues] = useState<Record<string, string>>({}),
    [listingBannerPreviews, setListingBannerPreviews] = useState<string[]>([]),
    [setupTab, setSetupTab] = useState<'Homepage' | 'Property page' | 'Other setup'>('Homepage'),
    [propertySections, setPropertySections] = useState({ ratingBanner: true, offers: true, thingsToKnow: true, location: true, nearbyAmenities: true, reviews: true, host: true }),
    [propertyOrder, setPropertyOrder] = useState(['offers', 'thingsToKnow', 'location', 'nearbyAmenities', 'reviews']),
    [selectedPropertyElement, setSelectedPropertyElement] = useState('offers'),
    [mobile, setMobile] = useState(true),
    [updated, setUpdated] = useState<string | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false);
  async function uploadBannerImages(files: FileList | null, target: 'carousel' | 'still') {
    if (!files?.length) return;
    setBusy(true);
    setError('');
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files)) {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type))
          throw new Error('Choose a JPEG, PNG, WebP, or AVIF image.');
        if (file.size > 10 * 1024 * 1024) throw new Error('Each image must be 10 MB or smaller.');
        const body = new FormData();
        body.append('file', file);
        uploaded.push((await api<{ url: string }>('/media/images', { method: 'POST', body })).url);
      }
      if (target === 'still') setValues((current) => ({ ...current, homepageBannerStill: uploaded[0] }));
      else setValues((current) => ({
        ...current,
        homepageBannerPhotosCustomized: 'true',
        homepageBannerPhotos: [...(current.homepageBannerPhotos || '').split('\n').map((url) => url.trim()).filter(Boolean), ...uploaded].join('\n'),
      }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const carouselPreviews = (values.homepageBannerPhotos || '')
    .split('\n')
    .map((url) => url.trim())
    .filter(Boolean);
  const customCarousel = values.homepageBannerPhotosCustomized === 'true';
  const stillPreview = values.homepageBannerStill?.trim();
  useEffect(() => {
    api.page<{ images: string[]; imageSections?: Record<string, string[]> }>('/properties?limit=100')
      .then((result) => setListingBannerPreviews(Array.from(new Set(result.data.flatMap((property) => {
        const livingRoom = Object.entries(property.imageSections || {})
          .filter(([section]) => section.toLowerCase().includes('living room'))
          .flatMap(([, urls]) => urls);
        return livingRoom.length ? livingRoom : property.images.slice(0, 1);
      })))))
      .catch(() => {});
    api<{
      value: {
        brandName: string;
        supportEmail: string;
        countries: string[];
        currencies: string[];
        maintenanceMessage: string;
        mobileItineraries: boolean;
        homepageBannerPhotos?: string[];
        homepageBannerPhotosCustomized?: boolean;
        homepageBannerStill?: string | null;
        homepageEditorialCta?: string;
        propertyPageSections?: typeof propertySections;
        propertyPageOrder?: string[];
        propertyReserveCta?: string;
      };
      updatedAt: string;
    } | null>('/admin/settings/general')
      .then((s) => {
        if (s) {
          const { propertyPageSections: savedPageSections, propertyPageOrder: savedPageOrder, ...generalValues } = s.value;
          setValues({
            ...generalValues,
            propertyReserveCta: !generalValues.propertyReserveCta || ['Reserve', 'Book with confidence'].includes(generalValues.propertyReserveCta)
              ? 'Book Your Stay'
              : generalValues.propertyReserveCta,
            countries: s.value.countries.join(', '),
            currencies: s.value.currencies.join(', '),
            mobileItineraries: String(s.value.mobileItineraries),
            homepageBannerPhotos: (s.value.homepageBannerPhotos || []).join('\n'),
            homepageBannerPhotosCustomized: String(s.value.homepageBannerPhotosCustomized ?? (s.value.homepageBannerPhotos || []).length > 0),
            homepageBannerStill: s.value.homepageBannerStill || '',
          });
          setMobile(s.value.mobileItineraries);
          if (savedPageSections) setPropertySections((current) => ({ ...current, ...savedPageSections }));
          if (savedPageOrder) setPropertyOrder(savedPageOrder);
          setUpdated(s.updatedAt);
        } else
          setValues({
            brandName: 'Roam',
            supportEmail: 'support@example.com',
            countries: 'United Arab Emirates',
            currencies: 'AED, USD, GBP',
            maintenanceMessage: '',
            homepageBannerPhotos: '',
            homepageBannerPhotosCustomized: 'false',
            homepageBannerStill: '',
            homepageEditorialCta: 'Explore Our Properties',
            propertyReserveCta: 'Book Your Stay',
          });
      })
      .catch((e) => setError(e.message));
  }, []);
  return (
    <>
      <ControlHeading
        title="Website setup"
        description="Manage homepage visuals, property page sections, and marketplace settings."
      />
      <div className="admin-setup-tabs" role="tablist" aria-label="Website setup sections">
        {(['Homepage', 'Property page', 'Other setup'] as const).map((section) => <button key={section} type="button" role="tab" aria-selected={setupTab === section} className={setupTab === section ? 'active' : ''} onClick={() => setSetupTab(section)}>{section}</button>)}
      </div>
      <div className="panel">
        <SaveForm
          busy={busy}
          error={error}
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setSaved(false);
            try {
              const s = await api<{ updatedAt: string }>('/admin/settings/general', {
                method: 'PATCH',
                body: JSON.stringify({
                  ...values,
                  countries: values.countries
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean),
                  currencies: values.currencies
                    .split(',')
                    .map((x) => x.trim().toUpperCase())
                    .filter(Boolean),
                  mobileItineraries: mobile,
                  homepageBannerPhotos: values.homepageBannerPhotos
                    .split('\n').map((url) => url.trim()).filter(Boolean),
                  homepageBannerPhotosCustomized: values.homepageBannerPhotosCustomized === 'true',
                  homepageBannerStill: values.homepageBannerStill.trim() || null,
                  propertyPageSections: propertySections,
                  propertyPageOrder: propertyOrder,
                  expectedUpdatedAt: updated,
                }),
              });
              setUpdated(s.updatedAt);
              setSaved(true);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Fields
            fields={setupTab === 'Homepage' ? [
              { key: 'homepageBannerPhotos', label: 'Banner carousel image URLs (one per line)', type: 'textarea', required: false, help: 'When empty, the homepage automatically uses living room photos from listings.' },
              { key: 'homepageBannerStill', label: 'Right banner image URL', required: false, help: 'Upload an image below or paste an image URL.' },
            ] : setupTab === 'Other setup' ? [
              { key: 'brandName', label: 'Marketplace name' },
              { key: 'supportEmail', label: 'Support email', type: 'email' },
              {
                key: 'countries',
                label: 'Operating countries',
                help: 'Comma-separated country names.',
              },
              {
                key: 'currencies',
                label: 'Display currencies',
                help: 'Comma-separated three-letter currency codes.',
              },
              {
                key: 'maintenanceMessage',
                label: 'Service announcement',
                type: 'textarea',
                required: false,
              },
            ] : []}
            values={values}
            setValues={setValues}
          />
          {setupTab === 'Homepage' && <>
          <div className="admin-banner-image-tools">
            <label>
              Upload carousel photos
              <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple disabled={busy} onChange={(e) => { void uploadBannerImages(e.target.files, 'carousel'); e.currentTarget.value = ''; }} />
            </label>
            <label>
              Upload right-side image
              <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={busy} onChange={(e) => { void uploadBannerImages(e.target.files, 'still'); e.currentTarget.value = ''; }} />
            </label>
          </div>
          <div className="admin-template-controls">
            <h3>Homepage layout and actions</h3>
            <label>Carousel position<select value={values.homepageHeroLayout || 'CAROUSEL_LEFT'} onChange={(e) => setValues((current) => ({ ...current, homepageHeroLayout: e.target.value }))}><option value="CAROUSEL_LEFT">Left side</option><option value="CAROUSEL_RIGHT">Right side</option></select></label>
            <label>Carousel width<select value={values.homepageCarouselWidth || '60'} onChange={(e) => setValues((current) => ({ ...current, homepageCarouselWidth: e.target.value }))}><option value="60">60% of banner</option><option value="70">70% of banner</option></select></label>
            <label>Search button text<input maxLength={40} value={values.homepageSearchCta || 'Search holiday homes'} onChange={(e) => setValues((current) => ({ ...current, homepageSearchCta: e.target.value }))} /></label>
            <label>Explore properties button text<input maxLength={40} value={values.homepageEditorialCta || 'Explore Our Properties'} onChange={(e) => setValues((current) => ({ ...current, homepageEditorialCta: e.target.value }))} /></label>
          </div>
          <div className="admin-template-preview homepage-template-preview">
            <strong>Homepage preview</strong>
            <div className={`homepage-preview-banner ${values.homepageHeroLayout === 'CAROUSEL_RIGHT' ? 'carousel-right' : ''}`} style={{ '--carousel-width': `${values.homepageCarouselWidth || '60'}%` } as CSSProperties}>
              <div className="homepage-preview-carousel" style={{ backgroundImage: `url("${carouselPreviews[0] || listingBannerPreviews[0] || ''}")` }}>Photo carousel</div>
              <div className="homepage-preview-still" style={{ backgroundImage: stillPreview ? `url("${stillPreview}")` : undefined }}>Arrival image</div>
            </div>
            <div className="homepage-preview-search"><span>Destination</span><span>Check in</span><span>Check out</span><button type="button">{values.homepageSearchCta || 'Search holiday homes'}</button></div>
            <button type="button" className="button" style={{ marginTop: 12 }}>{values.homepageEditorialCta || 'Explore Our Properties'}</button>
          </div>
          <label className="check-label">
            <input type="checkbox" checked={!customCarousel} onChange={(e) => setValues((current) => ({ ...current, homepageBannerPhotosCustomized: String(!e.target.checked) }))} />
            Use listing photos automatically
          </label>
          <p className="page-subtitle">Uploaded images are staged here. Save General Settings to publish them on the homepage.</p>
          <div className="admin-banner-previews">
            <section>
              <strong>Carousel preview · {carouselPreviews.length} image{carouselPreviews.length === 1 ? '' : 's'}</strong>
              {customCarousel && carouselPreviews.length ? (
                <div className="admin-banner-thumb-grid">
                  {carouselPreviews.map((url, index) => (
                    <figure key={`${url}-${index}`}>
                      <img src={url} alt={`Homepage carousel image ${index + 1}`} />
                      <button type="button" aria-label={`Remove carousel image ${index + 1}`} disabled={busy} onClick={() => setValues((current) => ({ ...current, homepageBannerPhotos: (current.homepageBannerPhotos || '').split('\n').filter((_, i) => i !== index).join('\n') }))}>Remove</button>
                    </figure>
                  ))}
                </div>
              ) : customCarousel ? <p className="page-subtitle">No carousel images selected. Upload or add image URLs to show photos.</p> : listingBannerPreviews.length ? (
                <>
                  <p className="page-subtitle">These listing photos are currently used automatically.</p>
                  <div className="admin-banner-thumb-grid">
                    {listingBannerPreviews.map((url, index) => <figure key={`${url}-${index}`}><img src={url} alt={`Current listing carousel image ${index + 1}`} /><button type="button" aria-label={`Remove listing carousel image ${index + 1}`} disabled={busy} onClick={() => setValues((current) => ({ ...current, homepageBannerPhotosCustomized: 'true', homepageBannerPhotos: listingBannerPreviews.filter((_, i) => i !== index).join('\n') }))}>Remove</button></figure>)}
                  </div>
                </>
              ) : <p className="page-subtitle">No custom carousel images. Listing photos will be used when available.</p>}
            </section>
            <section>
              <strong>Right-side image preview</strong>
              {stillPreview ? <figure className="admin-banner-still-preview"><img src={stillPreview} alt="Current right-side homepage banner image" /><button type="button" disabled={busy} onClick={() => setValues((current) => ({ ...current, homepageBannerStill: '' }))}>Use default image</button></figure> : <p className="page-subtitle">Using the default right-side image.</p>}
            </section>
          </div>
          </>}
          {setupTab === 'Property page' && <>
            <h3>Property page template</h3>
            <p className="page-subtitle">Toggle sections and arrange their order. Changes apply to every property page.</p>
            <div className="admin-template-preview property-template-preview">
              <strong>Property page preview</strong>
              <div className="property-preview-title">Property name · Nairobi</div>
              <div className="property-preview-gallery">Photo gallery</div>
              {propertySections.ratingBanner && <button type="button" className={`property-preview-feature ${selectedPropertyElement === 'ratingBanner' ? 'selected' : ''}`} onClick={() => setSelectedPropertyElement('ratingBanner')}>Guest rating banner</button>}
              <div className="property-preview-columns"><div className="property-preview-sections">{propertyOrder.map((key, index) => propertySections[key as keyof typeof propertySections] && <button type="button" className={`property-preview-section ${selectedPropertyElement === key ? 'selected' : ''}`} key={key} onClick={() => setSelectedPropertyElement(key)}><span>{index + 1}</span>{({ offers: 'What this place offers', thingsToKnow: 'Things to know', location: 'Location', nearbyAmenities: 'Explore nearby', reviews: 'Guest reviews' } as Record<string, string>)[key]}</button>)}</div><div className="property-preview-card"><b>£— / night</b><span>Dates · Guests</span><button type="button" className={selectedPropertyElement === 'availability' ? 'selected' : ''} onClick={() => setSelectedPropertyElement('availability')}>{values.propertyAvailabilityCta || 'Check availability'}</button><button type="button" className={`preview-secondary-cta ${selectedPropertyElement === 'reserve' ? 'selected' : ''}`} onClick={() => setSelectedPropertyElement('reserve')}>{values.propertyReserveCta || 'Book Your Stay'}</button></div></div>
              {propertySections.host && <button type="button" className={`property-preview-feature ${selectedPropertyElement === 'host' ? 'selected' : ''}`} onClick={() => setSelectedPropertyElement('host')}>Meet your host</button>}
            </div>
            <div className="admin-template-controls property-selection-controls">
              <h3>Edit selected element · {({ ratingBanner: 'Guest rating banner', offers: 'What this place offers', thingsToKnow: 'Things to know', location: 'Location', nearbyAmenities: 'Nearby amenities', reviews: 'Guest reviews', host: 'Meet your host', availability: 'Availability button', reserve: 'Reserve button' } as Record<string, string>)[selectedPropertyElement]}</h3>
              {selectedPropertyElement === 'availability' || selectedPropertyElement === 'reserve' ? <label>Button label<input maxLength={50} value={selectedPropertyElement === 'availability' ? values.propertyAvailabilityCta || 'Check availability' : values.propertyReserveCta || 'Book Your Stay'} onChange={(e) => setValues((current) => ({ ...current, [selectedPropertyElement === 'availability' ? 'propertyAvailabilityCta' : 'propertyReserveCta']: e.target.value }))} /></label> : <>
                <label className="check-label"><input type="checkbox" checked={propertySections[selectedPropertyElement as keyof typeof propertySections]} onChange={(e) => setPropertySections((current) => ({ ...current, [selectedPropertyElement]: e.target.checked }))} />Show this section</label>
                {propertyOrder.includes(selectedPropertyElement) && <div className="selected-section-position"><span>Position {propertyOrder.indexOf(selectedPropertyElement) + 1}</span><button type="button" disabled={propertyOrder.indexOf(selectedPropertyElement) === 0} onClick={() => setPropertyOrder((current) => { const i = current.indexOf(selectedPropertyElement); if (i <= 0) return current; const next = [...current]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; return next; })}>Move up</button><button type="button" disabled={propertyOrder.indexOf(selectedPropertyElement) === propertyOrder.length - 1} onClick={() => setPropertyOrder((current) => { const i = current.indexOf(selectedPropertyElement); if (i < 0 || i >= current.length - 1) return current; const next = [...current]; [next[i], next[i + 1]] = [next[i + 1], next[i]]; return next; })}>Move down</button></div>}
              </>}
              <p>Select any section or booking button in the preview to edit it.</p>
            </div>
            <div className="admin-template-controls">
              <h3>Calls to action</h3>
              <label>Availability button text<input maxLength={50} value={values.propertyAvailabilityCta || 'Check availability'} onChange={(e) => setValues((current) => ({ ...current, propertyAvailabilityCta: e.target.value }))} /></label>
              <label>Reserve button text<input maxLength={50} value={values.propertyReserveCta || 'Book Your Stay'} onChange={(e) => setValues((current) => ({ ...current, propertyReserveCta: e.target.value }))} /></label>
            </div>
            {([
              ['ratingBanner', 'Guest rating banner'], ['offers', 'What this place offers'],
              ['thingsToKnow', 'Things to know and cancellation policy'], ['location', 'Property map and location'],
              ['nearbyAmenities', 'Nearby amenities'], ['reviews', 'Guest reviews'], ['host', 'Meet your host'],
            ] as const).map(([key, label]) => <label className="check-label" key={key}><input type="checkbox" checked={propertySections[key]} onChange={(e) => setPropertySections((current) => ({ ...current, [key]: e.target.checked }))} />{label}</label>)}
            <h3 className="template-order-heading">Section order</h3>
            <ol className="template-order-list">{propertyOrder.map((key, index) => <li key={key}><span>{({ offers: 'What this place offers', thingsToKnow: 'Things to know', location: 'Location', nearbyAmenities: 'Explore nearby', reviews: 'Guest reviews' } as Record<string, string>)[key]}</span><button type="button" aria-label={`Move ${key} up`} disabled={index === 0} onClick={() => setPropertyOrder((current) => { const next = [...current]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })}>↑</button><button type="button" aria-label={`Move ${key} down`} disabled={index === propertyOrder.length - 1} onClick={() => setPropertyOrder((current) => { const next = [...current]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; return next; })}>↓</button></li>)}</ol>
          </>}
          {setupTab === 'Other setup' && <>
          <label className="check-label">
            <input type="checkbox" checked={mobile} onChange={(e) => setMobile(e.target.checked)} />
            Expose itinerary availability in mobile configuration
          </label>
          <p className="page-subtitle">
            These settings are exposed through the public configuration API. Currency and country
            preferences do not change historical bookings, payment-provider support, or existing
            listing eligibility.
          </p>
          </>}
          {saved && <p role="status">Configuration saved.</p>}
        </SaveForm>
      </div>
    </>
  );
}
