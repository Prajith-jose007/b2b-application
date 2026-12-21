'use client';
import { useState, useEffect } from 'react';
import { AdminAudit } from '@/components/admin/audit';
import { AdminSecurity } from '@/components/admin/security';
import { AdminOverview, AdminReports } from '@/components/admin/overview';
import { AdminAgencies } from '@/components/admin/agencies';
import { AdminDocuments } from '@/components/admin/documents';
import { AdminIntegrations } from '@/components/admin/integrations';
import { AdminAirbnbCalendars } from '@/components/admin/airbnb-calendars';
import { AdminPublishing, AdminGeneralSettings } from '@/components/admin/publishing';
import { AdminAccess } from '@/components/admin/access';
import {
  Building2,
  Plug,
  FileCheck,
  Megaphone,
  Shield,
  SlidersHorizontal,
  Download,
  ArrowUpRight,
} from 'lucide-react';
import { AdminItineraries } from '@/components/admin/itineraries';
import { AdminUsers } from '@/components/admin/users';
import { AdminCalendar } from '@/components/admin/calendar';
import { Inbox } from '@/components/inbox';
import { AdminFinance } from '@/components/admin/finance';
import { AdminInspections } from '@/components/admin/inspections';
import { ListingForm } from '@/components/listing-form';
import { Protected } from '@/components/protected';
import { useSession } from '@/components/session';
import { api, money } from '@/lib/client';
import {
  LayoutDashboard,
  House,
  Users,
  CalendarDays,
  ReceiptText,
  ScrollText,
  Activity,
  Check,
  X,
  LifeBuoy,
  Settings,
  Plus,
  MessageSquare,
  Search,
  Grid2X2,
  List,
  Menu,
  ChevronDown,
  DoorOpen,
  ClipboardCheck,
  Sparkles,
} from 'lucide-react';
import type { Property, Booking, User } from '@rental/types';
type Metrics = {
  users: number;
  properties: number;
  bookings: number;
  pending: number;
  grossVolume: number;
  grossVolumes?: { currency: string; amount: number }[];
};
type AdminUser = User & { active: boolean };
type BookingEvent = { booking: Booking; event: 'check-in' | 'check-out' | 'staying'; date: string };
type ExternalCalendarActivity = {
  id: string;
  source: 'ICAL' | 'EMAIL';
  guestName: string | null;
  checkIn: string;
  checkOut: string;
  property: { id: string; title: string; timezone: string; images: string[] };
};
export default function Admin() {
  return (
    <Protected role="ADMIN">
      <AdminWorkspace />
    </Protected>
  );
}
const tabDomain: Record<string, string> = {
  Overview: 'dashboard',
  'Check-in': 'bookings',
  'Check-out': 'inspection',
  Listings: 'properties',
  Reservations: 'bookings',
  Calendar: 'properties',
  'Airbnb integration': 'properties',
  'Today & Upcoming': 'bookings',
  'Checkout summary': 'inspection',
  'Cleaning Management': 'housekeeping',
  Reports: 'reports',
  Configuration: 'settings',
  Content: 'cms',
  Agencies: 'agents',
  People: 'users',
  Messages: 'bookings',
};
function AdminWorkspace() {
  const { user } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const [access, setAccess] = useState<{
    superAdmin: boolean;
    roleName: string;
    permissions: string[];
  } | null>(null);
  useEffect(() => {
    api<{ superAdmin: boolean; roleName: string; permissions: string[] }>('/admin/access')
      .then((a) => {
        setAccess(a);
        if (!a.superAdmin && !a.permissions.includes('dashboard:read')) {
          const first = Object.keys(tabDomain).find((t) =>
            a.permissions.includes(tabDomain[t] + ':read'),
          );
          setTab(first || 'Overview');
        }
      })
      .catch(() => setError('Administrator access could not be loaded.'));
  }, []);
  const allowed = (name: string) =>
    !!access &&
    (name === 'Security' ||
      access.superAdmin ||
      // These endpoints are protected by the API's ADMIN role rather than fine-grained grants.
      (['Content', 'Configuration'].includes(name) && user?.role === 'ADMIN') ||
      (name === 'Inspection Reports'
        ? access.permissions.includes('inspection:export')
        : !['access', 'integrations'].includes(tabDomain[name]) &&
          access.permissions.includes(tabDomain[name] + ':read')));

  const [tab, setTab] = useState('Today & Upcoming'),
    [bookingView, setBookingView] = useState<'Today' | 'Upcoming' | 'Follow-ups'>('Today'),
    [focusedConversationId, setFocusedConversationId] = useState<string | undefined>(),
    [selectedFollowupReview, setSelectedFollowupReview] = useState<{ guestName: string; rating: number; body: string; property: string; photo?: string | null } | null>(null),
    [guestReviewBooking, setGuestReviewBooking] = useState<Booking | null>(null),
    [guestReviewRating, setGuestReviewRating] = useState(5),
    [guestReviewBody, setGuestReviewBody] = useState(''),
    [assignedBooking, setAssignedBooking] = useState<string | undefined>(undefined),
    [showCreate, setShowCreate] = useState(false),
    [editingProperty, setEditingProperty] = useState<Property | null>(null),
    [hosts, setHosts] = useState<{ id: string; name: string; email: string }[]>([]),
    [metrics, setMetrics] = useState<Metrics | null>(null),
    [properties, setProperties] = useState<Property[]>([]),
    [users, setUsers] = useState<AdminUser[]>([]),
    [bookings, setBookings] = useState<Booking[]>([]),
    [externalCalendarActivity, setExternalCalendarActivity] = useState<ExternalCalendarActivity[]>([]),
    [listingSearch, setListingSearch] = useState(''),
    [listingView, setListingView] = useState<'list' | 'grid'>('list'),
    [records, setRecords] = useState<Record<string, unknown>[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [finance, setFinance] = useState({ commissionBps: 1000, cancellationHours: 24 });
  async function load() {
    setLoading(true);
    setError('');
    try {
      if (
        ['Calendar', 'Airbnb integration', 'Cleaning Management', 'Check-out', 'Checkout summary', 'Messages', 'Content', 'Configuration'].includes(tab)
      )
        return;
      if (tab === 'Settings') setFinance(await api('/admin/settings'));
      else if (tab === 'Overview') setMetrics(await api('/admin/metrics'));
      else if (tab === 'Listings') setProperties(await api('/admin/properties'));
      else if (tab === 'People') setUsers(await api('/admin/users'));
      else if (tab === 'Today & Upcoming') {
        const [rows, calendarActivity] = await Promise.all([
          api<Booking[]>('/admin/bookings'),
          api<ExternalCalendarActivity[]>('/admin/external-calendar-activity'),
        ]);
        setBookings(rows);
        setExternalCalendarActivity(calendarActivity);
      } else if (tab === 'Reservations' || tab === 'Check-in') setBookings(await api('/admin/bookings'));
      else
        setRecords(
          await api(
            `/admin/${tab === 'Payments' ? 'payments' : tab === 'Payouts' ? 'payouts' : tab === 'Audit log' ? 'audit-logs' : tab === 'Support' ? 'support/tickets' : 'jobs'}`,
          ),
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [tab]);
  async function openCreate(property: Property | null = null) {
    setBusy(true);
    setError('');
    try {
      setHosts(await api('/admin/hosts'));
      setEditingProperty(property);
      setShowCreate(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function review(id: string, decision: string) {
    const note = window.prompt('Review note (optional):', '');
    if (note === null) return;
    setBusy(true);
    try {
      await api(`/admin/properties/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, note }),
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function recordCheckIn(booking: Booking) {
    if (!window.confirm('Mark this confirmed guest as checked in?')) return;
    setBusy(true);
    setError('');
    try {
      await api(`/admin/bookings/${booking.id}/check-in`, { method: 'POST' });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submitGuestReview() {
    if (!guestReviewBooking || guestReviewBody.trim().length < 10) return;
    setBusy(true);
    setError('');
    try {
      await api(`/admin/bookings/${guestReviewBooking.id}/guest-review`, {
        method: 'POST',
        body: JSON.stringify({ rating: guestReviewRating, body: guestReviewBody.trim() }),
      });
      setGuestReviewBooking(null);
      setGuestReviewBody('');
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function deleteProperty(property: Property) {
    const confirmed = window.confirm(
      `Remove “${property.title}” from active listings? Past booking records will remain available for administration and reporting.`,
    );
    if (!confirmed) return;
    setBusy(true);
    setError('');
    try {
      await api(`/admin/properties/${property.id}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function userStatus(u: AdminUser) {
    setBusy(true);
    try {
      await api(`/admin/users/${u.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ active: !u.active }),
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const todayKey = (timezone = 'Africa/Nairobi') => new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const bookingRows = bookings;
  const todayEvents = bookings.flatMap<BookingEvent>((booking) => {
    if (!['CONFIRMED', 'PENDING_PAYMENT', 'PENDING_APPROVAL'].includes(booking.state)) return [];
    const today = todayKey(booking.property.timezone);
    const checkIn = booking.checkIn.slice(0, 10);
    const checkOut = booking.checkOut.slice(0, 10);
    if (checkIn === today) return [{ booking, event: 'check-in' as const, date: checkIn }];
    if (checkOut === today) return [{ booking, event: 'check-out' as const, date: checkOut }];
    if (checkIn < today && checkOut > today) return [{ booking, event: 'staying' as const, date: today }];
    return [];
  });
  const upcomingEvents: BookingEvent[] = bookings
    .filter((booking) => ['CONFIRMED', 'PENDING_PAYMENT', 'PENDING_APPROVAL'].includes(booking.state) && booking.checkIn.slice(0, 10) > todayKey(booking.property.timezone))
    .map((booking) => ({ booking, event: 'check-in' as const, date: booking.checkIn.slice(0, 10) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const dateOnlyCalendarEvents: { claim: ExternalCalendarActivity; date: string; type: 'future' | 'arrival' | 'departure' | 'staying' }[] = [];
  for (const claim of externalCalendarActivity) {
    const today = todayKey(claim.property.timezone);
    const checkIn = claim.checkIn.slice(0, 10);
    const checkOut = claim.checkOut.slice(0, 10);
    if (bookingView === 'Upcoming' && checkIn > today) dateOnlyCalendarEvents.push({ claim, date: checkIn, type: 'future' });
    else if (bookingView === 'Today' && checkIn === today) dateOnlyCalendarEvents.push({ claim, date: checkIn, type: 'arrival' });
    else if (bookingView === 'Today' && checkOut === today) dateOnlyCalendarEvents.push({ claim, date: checkOut, type: 'departure' });
    else if (bookingView === 'Today' && checkIn < today && checkOut > today) dateOnlyCalendarEvents.push({ claim, date: today, type: 'staying' });
  }
  dateOnlyCalendarEvents.sort((a, b) => a.date.localeCompare(b.date));
  function navigateAdmin(destination: string) {
    const aliases: Record<string, string> = {
      'Audit log': 'Reports',
      Documents: 'Users',
      Operations: 'Reports',
    };
    setTab(aliases[destination] || destination);
  }
  return (
    <div className="page-container super-admin admin-host-layout">
      <header className="admin-host-header">
        <a className="admin-host-brand" href="/admin" aria-label="Roam host dashboard">
          <img src="/brand/premium-check-in-gold-emblem.webp" alt="Premium Check-In" />
        </a>
        <nav className="admin-host-primary-nav" aria-label="Host workspace">
          {[
            ['Today', 'Today & Upcoming', CalendarDays],
            ['Calendar', 'Calendar', CalendarDays],
            ['Listings', 'Listings', House],
            ['Pages', 'Content', FileCheck],
            ['Messages', 'Messages', MessageSquare],
          ].filter(([, destination]) => allowed(destination as string)).map(([label, destination, Icon]) => {
            const I = Icon as typeof House;
            const selected = tab === destination || (label === 'Today' && tab === 'Overview');
            return <button key={label as string} className={selected ? 'active' : ''} aria-current={selected ? 'page' : undefined} onClick={() => { setAssignedBooking(undefined); setTab(destination as string); setMenuOpen(false); }}>
              <I size={17} /><span>{label as string}</span>
            </button>;
          })}
        </nav>
        <div className="admin-host-header-actions">
          <a href="/">Switch to travelling</a>
          <button className="admin-host-account" type="button" aria-label="Open administration menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
            {user?.profilePhotoUrl ? <img src={user.profilePhotoUrl} alt="" /> : <span>{(user?.name || 'A').slice(0, 1).toUpperCase()}</span>}
            <Menu size={19} />
          </button>
        </div>
      </header>
      {menuOpen && <>
        <button className="admin-host-menu-dismiss" aria-label="Close menu" onClick={() => setMenuOpen(false)} />
        <nav className="admin-host-menu" aria-label="More administration pages">
          <div className="admin-host-menu-account"><strong>{user?.name || 'Administrator'}</strong><small>{access?.roleName || 'Roam administration'}</small></div>
          {[
            ['Dashboard overview', 'Overview', LayoutDashboard],
            ['Reservations', 'Reservations', ReceiptText],
            ['Check-in', 'Check-in', DoorOpen],
            ['Check-out', 'Check-out', ClipboardCheck],
            ['Checkout summary', 'Checkout summary', FileCheck],
            ['Cleaning management', 'Cleaning Management', Sparkles],
            ['Reports', 'Reports', Download],
            ['Airbnb integration', 'Airbnb integration', Plug],
            ['Website setup', 'Configuration', Settings],
            ['CMS & communications', 'Content', Megaphone],
            ['Agents', 'Agencies', Building2],
            ['Users', 'People', Users],
          ].filter(([, destination]) => allowed(destination as string)).map(([label, destination, Icon]) => {
            const I = Icon as typeof House;
            return <button type="button" key={destination as string} className={tab === destination ? 'active' : ''} onClick={() => { setAssignedBooking(undefined); setTab(destination as string); setMenuOpen(false); }}><I size={17} />{label as string}</button>;
          })}
          <a href="/">View marketplace <ArrowUpRight size={15} /></a>
        </nav>
      </>}
      <div className="admin-host-main">
        <div className={`admin-host-page-heading${tab === 'Today & Upcoming' ? ' compact' : ''}`}>
          <div>
            <h1>{tab === 'Listings' ? 'Your listings' : tab === 'Overview' ? 'Dashboard overview' : tab === 'Today & Upcoming' ? '' : tab === 'People' ? 'Users' : tab === 'Agencies' ? 'Agents' : tab === 'Cleaning Management' ? 'Cleaning management' : tab}</h1>
            {tab !== 'Today & Upcoming' && <p>{tab === 'Listings' ? 'Manage the properties in your marketplace.' : 'Your property operations and reservations in one place.'}</p>}
          </div>
          {tab === 'Listings' && <button className="button" disabled={busy} onClick={() => void openCreate()}><Plus size={17} />Add listing</button>}
        </div>
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          {loading ? (
            <div className="skeleton" />
          ) : !access ? (
            <div className="loading-line">Loading administrator permissions…</div>
          ) : !allowed(tab) ? (
            <div className="notice">Select an authorized area from your workspace navigation.</div>
          ) : tab === 'Overview' ? (
            <AdminOverview navigate={navigateAdmin} />
          ) : tab === 'Audit log' ? (
            <AdminAudit />
          ) : tab === 'Security' ? (
            <AdminSecurity />
          ) : tab === 'Inspection Dashboard' ? (
            <AdminInspections view="Dashboard" canApprove={!!access && (access.superAdmin || access.permissions.includes('inspection:approve'))} />
          ) : tab === 'Pre-check-in' ? (
            <AdminInspections view="Pre-check-in" canApprove={!!access && (access.superAdmin || access.permissions.includes('inspection:approve'))} />
          ) : tab === 'Check-out' ? (
            <AdminInspections view="Check-out" canApprove={!!access && (access.superAdmin || access.permissions.includes('inspection:approve'))} />
          ) : tab === 'Checklist Templates' ? (
            <AdminInspections view="Templates" />
          ) : tab === 'Property Inventory' ? (
            <AdminInspections view="Inventory" />
          ) : tab === 'Cleaning Management' ? (
            <AdminInspections view="Cleaning" />
          ) : tab === 'Damage Reports' ? (
            <AdminInspections view="Damage" />
          ) : tab === 'Maintenance Requests' ? (
            <AdminInspections view="Maintenance" />
            ) : tab === 'Checkout summary' ? (
              <AdminInspections view="History" canApprove={!!access && (access.superAdmin || access.permissions.includes('inspection:approve'))} />
            ) : tab === 'Inspection History' ? (
            <AdminInspections view="History" canApprove={!!access && (access.superAdmin || access.permissions.includes('inspection:approve'))} />
          ) : tab === 'Inspection Reports' ? (
            <AdminInspections view="Reports" />
          ) : tab === 'Agencies' ? (
            <AdminAgencies />
          ) : tab === 'Documents' ? (
            <AdminDocuments />
          ) : tab === 'Integrations' ? (
            <AdminIntegrations />
          ) : tab === 'Content' ? (
            <AdminPublishing />
          ) : tab === 'Access' ? (
            <AdminAccess />
          ) : tab === 'Configuration' ? (
            <AdminGeneralSettings />
          ) : tab === 'Reports' ? (
            <AdminReports />
          ) : tab === 'Listings' ? (
            <AdminListingCollection
              properties={properties}
              search={listingSearch}
              setSearch={setListingSearch}
              view={listingView}
              setView={setListingView}
              busy={busy}
              onEdit={(property) => void openCreate(property)}
              onReview={(property, decision) => void review(property.id, decision)}
              onDelete={(property) => void deleteProperty(property)}
            />
          ) : tab === 'Itineraries' ? (
            <AdminItineraries initialBookingId={assignedBooking} />
          ) : tab === 'Calendar' ? (
            <AdminCalendar />
          ) : tab === 'Airbnb integration' ? (
            <AdminAirbnbCalendars onOpenCalendar={() => setTab('Calendar')} />
          ) : ['Payments', 'Payouts', 'Operations'].includes(tab) ? (
            <AdminFinance key={tab} kind={tab as 'Payments' | 'Payouts' | 'Operations'} />
          ) : tab === 'People' ? (
            <AdminUsers />
          ) : tab === 'Messages' ? (
            <Inbox initialConversationId={focusedConversationId} />
          ) : tab === 'Today & Upcoming' ? (
            <section className="admin-today-bookings">
              <div className="admin-booking-view-tabs" role="tablist" aria-label="Booking dates">
                {(['Today', 'Upcoming', 'Follow-ups'] as const).map((view) => (
                  <button key={view} role="tab" aria-selected={bookingView === view} className={bookingView === view ? 'active' : ''} onClick={() => setBookingView(view)}>
                    {view}{view === 'Today' ? ` · ${todayEvents.length}` : view === 'Upcoming' ? ` · ${upcomingEvents.length}` : ` · ${bookings.filter((b) => b.state === 'COMPLETED' && !b.guestReview).length + bookings.reduce((count, b) => count + (b.reviews?.filter((r) => r.source === 'BOOKING').length || 0), 0)}`}
                  </button>
                ))}
              </div>
              <h2>{bookingView === 'Today' ? `You have ${todayEvents.length} ${todayEvents.length === 1 ? 'reservation' : 'reservations'} today` : bookingView === 'Upcoming' ? `${upcomingEvents.length} upcoming ${upcomingEvents.length === 1 ? 'reservation' : 'reservations'}` : 'Your follow-ups'}</h2>
              {bookingView === 'Follow-ups' ? <div className="admin-followups-grid">
                {bookings.filter((b) => b.state === 'COMPLETED' && !b.guestReview).map((b) => {
                  const guestName = b.contactName || b.guest?.name || 'Guest';
                  const daysSinceCheckout = Math.max(0, Math.floor((Date.now() - new Date(`${b.checkOut.slice(0, 10)}T00:00:00`).getTime()) / 86400000));
                  const daysLeft = Math.max(0, 14 - daysSinceCheckout);
                  return <article className="admin-followup-card" key={`pending-review-${b.id}`}>
                    <div className="admin-followup-copy"><span className="admin-followup-deadline">{daysLeft ? `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left` : 'Review window ended'}</span><h3>Leave {guestName} a review</h3><p>{b.property.title}</p><button className="text-button" onClick={() => { setGuestReviewBooking(b); setGuestReviewRating(5); setGuestReviewBody(''); }}>Write guest review</button></div>
                    <div className="admin-followup-photos">{b.guest?.profilePhotoUrl ? <img className="admin-followup-avatar" src={b.guest.profilePhotoUrl} alt="" /> : <span className="admin-followup-avatar admin-booking-guest-fallback">{guestName.slice(0, 1).toUpperCase()}</span>}{b.property.images?.[0] && <img className="admin-followup-property" src={b.property.images[0]} alt="" />}</div>
                  </article>;
                })}
                {bookings.flatMap((b) => (b.reviews || []).filter((r) => r.source === 'BOOKING').map((review) => ({ booking: b, review }))).map(({ booking: b, review }) => {
                  const guestName = b.contactName || b.guest?.name || review.authorName || 'Guest';
                  return <button className="admin-followup-card admin-followup-review" key={`guest-review-${review.id}`} onClick={() => setSelectedFollowupReview({ guestName, rating: review.rating, body: review.body, property: b.property.title, photo: b.guest?.profilePhotoUrl })}>
                    <span className="admin-followup-stars" aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}<span>{'☆'.repeat(5 - review.rating)}</span></span><div className="admin-followup-copy"><h3>Read {guestName}’s {review.rating}-star review</h3><p>{b.property.title}</p></div>{b.guest?.profilePhotoUrl ? <img className="admin-followup-avatar" src={b.guest.profilePhotoUrl} alt="" /> : <span className="admin-followup-avatar admin-booking-guest-fallback">{guestName.slice(0, 1).toUpperCase()}</span>}
                  </button>;
                })}
                {!bookings.some((b) => (b.state === 'COMPLETED' && !b.guestReview) || b.reviews?.some((r) => r.source === 'BOOKING')) && <div className="admin-booking-empty">No guest review follow-ups right now.</div>}
                {selectedFollowupReview && <div className="admin-review-modal-backdrop" role="presentation" onClick={() => setSelectedFollowupReview(null)}><section className="admin-review-modal" role="dialog" aria-modal="true" aria-label="Guest review" onClick={(event) => event.stopPropagation()}><button className="text-button" onClick={() => setSelectedFollowupReview(null)}>Close</button><div className="admin-review-modal-person">{selectedFollowupReview.photo ? <img src={selectedFollowupReview.photo} alt="" /> : <span>{selectedFollowupReview.guestName.slice(0, 1).toUpperCase()}</span>}<div><strong>{selectedFollowupReview.guestName}</strong><small>{selectedFollowupReview.property}</small></div></div><div className="admin-followup-stars">{'★'.repeat(selectedFollowupReview.rating)}<span>{'☆'.repeat(5 - selectedFollowupReview.rating)}</span></div><p>{selectedFollowupReview.body}</p></section></div>}
                {guestReviewBooking && <div className="admin-review-modal-backdrop" role="presentation" onClick={() => setGuestReviewBooking(null)}><form className="admin-review-modal" role="dialog" aria-modal="true" aria-label="Review guest" onSubmit={(event) => { event.preventDefault(); void submitGuestReview(); }} onClick={(event) => event.stopPropagation()}><button type="button" className="text-button" onClick={() => setGuestReviewBooking(null)}>Close</button><div className="admin-review-modal-person">{guestReviewBooking.guest?.profilePhotoUrl ? <img src={guestReviewBooking.guest.profilePhotoUrl} alt="" /> : <span>{(guestReviewBooking.contactName || guestReviewBooking.guest?.name || 'G').slice(0, 1).toUpperCase()}</span>}<div><strong>{guestReviewBooking.contactName || guestReviewBooking.guest?.name || 'Guest'}</strong><small>{guestReviewBooking.property.title}</small></div></div><label>Rating<select value={guestReviewRating} onChange={(event) => setGuestReviewRating(Number(event.target.value))}>{[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating} {rating === 1 ? 'star' : 'stars'}</option>)}</select></label><label>Review<textarea required minLength={10} maxLength={2000} value={guestReviewBody} onChange={(event) => setGuestReviewBody(event.target.value)} placeholder="Share how the guest cared for your property and communicated during the stay." /></label><button className="button" disabled={busy || guestReviewBody.trim().length < 10}>Submit review</button></form></div>}
              </div> : <>
              <div className="admin-booking-event-list">
                {(bookingView === 'Today' ? todayEvents : upcomingEvents).length ? (bookingView === 'Today' ? todayEvents : upcomingEvents).map(({ booking: b, event, date }) => {
                  const guestName = b.contactName || b.guest?.name || 'Guest';
                  const remainingDays = Math.max(1, Math.ceil((new Date(`${b.checkOut.slice(0, 10)}T00:00:00Z`).getTime() - new Date(`${date}T00:00:00Z`).getTime()) / 86400000));
                  const title = bookingView === 'Upcoming'
                    ? `${guestName}${b.guests > 1 ? `’s group of ${b.guests}` : ''} checks in`
                    : event === 'check-in'
                      ? `${guestName}${b.guests > 1 ? `’s group of ${b.guests}` : ''} checks in`
                      : event === 'check-out'
                        ? `${guestName}${b.guests > 1 ? `’s group of ${b.guests}` : ''} checks out`
                        : `${guestName}${b.guests > 1 ? `’s group of ${b.guests}` : ''} stays for ${remainingDays} more ${remainingDays === 1 ? 'day' : 'days'}`;
                  return <article className="admin-booking-event" key={`${b.id}-${event}`}>
                    <div className="admin-booking-event-time">{bookingView === 'Today' ? 'All day' : new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
                    <div className="admin-booking-event-info"><h3>{title}</h3><p>{b.property.title}</p><span>{bookingView === 'Upcoming' ? `Check-in ${date}` : event === 'check-in' ? `Check-in today · ${b.adults} adults${b.children ? ` · ${b.children} children` : ''}` : event === 'check-out' ? `Check-out today` : `Check-out ${b.checkOut.slice(0, 10)}`}</span>
                      <div className="admin-booking-event-actions">
                        {b.state === 'CONFIRMED' && !b.checkedInAt && event === 'check-in' && <button className="button" disabled={busy} onClick={() => void recordCheckIn(b)}>Mark checked in</button>}
                        {b.state === 'PENDING_APPROVAL' && <button className="text-button" disabled={busy} onClick={async () => { try { await api(`/admin/bookings/${b.id}/approve`, { method: 'POST' }); await load(); } catch (e) { setError((e as Error).message); } }}>Approve reservation</button>}
                      </div>
                    </div>
                    <div className="admin-booking-event-images">
                      {b.guest?.profilePhotoUrl ? <img className="admin-booking-guest-photo" src={b.guest.profilePhotoUrl} alt={`${guestName} profile`} /> : <span className="admin-booking-guest-fallback">{guestName.slice(0, 1).toUpperCase()}</span>}
                      {b.property.images?.[0] && <img className="admin-booking-property-photo" src={b.property.images[0]} alt="" />}
                    </div>
                  </article>;
                }) : <div className="admin-booking-empty">{bookingView === 'Today' ? 'There are no guest arrivals, departures or active stays today.' : 'There are no upcoming reservations.'}</div>}
              </div>
              {!!dateOnlyCalendarEvents.length && <section className="admin-booking-event-list admin-airbnb-activity" aria-label="Airbnb reservation and calendar activity">
                <h3>Airbnb activity · {dateOnlyCalendarEvents.length}</h3>
                <p className="page-subtitle">Authenticated reservation emails can include guest names. iCal-only entries show unavailable dates and do not confirm guest identity or booking status.</p>
                {dateOnlyCalendarEvents.map(({ claim, date, type }) => <article className="admin-booking-event admin-calendar-date-only" key={claim.id}>
                  <div className="admin-booking-event-time">{bookingView === 'Upcoming' ? new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'All day'}</div>
                  <div className="admin-booking-event-info"><h3>{claim.source === 'EMAIL' ? `${claim.guestName || 'Airbnb guest'}${type === 'departure' ? ' checks out' : type === 'staying' ? ' is staying' : ' checks in'}` : type === 'future' || type === 'arrival' ? 'Airbnb calendar block starts' : type === 'departure' ? 'Airbnb calendar block ends' : 'Airbnb calendar block · dates unavailable'}</h3><p>{claim.property.title}</p><span>{claim.checkIn.slice(0, 10)} – {claim.checkOut.slice(0, 10)} · {claim.source === 'EMAIL' ? 'Authenticated Airbnb email import' : 'Guest details unavailable from iCal'}</span></div>
                  <div className="admin-booking-event-images">{claim.property.images[0] && <img className="admin-booking-property-photo" src={claim.property.images[0]} alt="" />}</div>
                </article>)}
              </section>}
              </>}
            </section>
          ) : tab === 'Reservations' || tab === 'Check-in' ? (
            <div className="panel table-wrap">
              {tab === 'Check-in' && <p className="page-subtitle">Today’s arrivals and guests already checked in.</p>}
              <table>
                <thead>
                  <tr>
                    <th>Stay / guest</th>
                    <th>Dates</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {bookingRows.map((b) => (
                    <tr key={b.id}>
                      <td>
                        {b.property.title}
                        <small>{b.contactName || b.guest?.name}</small>
                        {b.contactEmail && <small>{b.contactEmail}</small>}
                        {b.contactPhone && <small>{b.contactPhone}</small>}
                      </td>
                      <td>
                        {b.checkIn.slice(0, 10)}
                        <small>{b.checkOut.slice(0, 10)}</small>
                      </td>
                      <td>{money(b.total, b.currency)}</td>
                      <td>
                        <span className={`badge ${b.state.toLowerCase()}`}>
                          {b.state.replaceAll('_', ' ')}
                        </span>
                        {b.paymentMethod === 'OFFLINE' && <small>Legacy payment record · manual review required</small>}
                        {b.checkedInAt && <small>Checked in {new Date(b.checkedInAt).toLocaleString()}</small>}
                      </td>
                      <td>
                        {['PENDING_PAYMENT', 'PENDING_APPROVAL', 'CONFIRMED', 'COMPLETED'].includes(
                          b.state,
                        ) && (
                          <button
                            className="text-button"
                            onClick={async () => {
                              if (
                                !window.confirm(
                                  'Cancel this reservation and request a full refund? Payout restrictions apply.',
                                )
                              )
                                return;
                              try {
                                await api(`/admin/bookings/${b.id}/refund`, { method: 'POST' });
                                await load();
                              } catch (e) {
                                setError((e as Error).message);
                              }
                            }}
                          >
                            {b.state.startsWith('PENDING')
                              ? 'Cancel reservation'
                              : 'Cancel & refund'}
                          </button>
                        )}
                        <div className="trip-actions" style={{ marginTop: 10 }}>
                          {b.state === 'CONFIRMED' && !b.checkedInAt && (
                            <button className="text-button" disabled={busy} onClick={() => void recordCheckIn(b)}>
                              Mark guest checked in
                            </button>
                          )}
                          <button
                            className="text-button"
                            onClick={() => {
                              setAssignedBooking(b.id);
                              setTab('Itineraries');
                            }}
                          >
                            Create guest itinerary
                          </button>
                          {b.state === 'PENDING_APPROVAL' && (
                            <>
                              <button
                                className="text-button"
                                onClick={async () => {
                                  try {
                                    await api(`/admin/bookings/${b.id}/approve`, {
                                      method: 'POST',
                                    });
                                    await load();
                                  } catch (e) {
                                    setError((e as Error).message);
                                  }
                                }}
                              >
                                Approve request
                              </button>
                              <button
                                className="text-button"
                                onClick={async () => {
                                  try {
                                    await api(`/admin/bookings/${b.id}/decline`, {
                                      method: 'POST',
                                    });
                                    await load();
                                  } catch (e) {
                                    setError((e as Error).message);
                                  }
                                }}
                              >
                                Decline request
                              </button>
                            </>
                          )}
                          {b.state === 'CONFIRMED' &&
                            b.checkOut.slice(0, 10) < new Date().toISOString().slice(0, 10) && (
                              <button
                                className="text-button"
                                onClick={async () => {
                                  try {
                                    await api(`/admin/bookings/${b.id}/complete`, {
                                      method: 'POST',
                                    });
                                    await load();
                                  } catch (e) {
                                    setError((e as Error).message);
                                  }
                                }}
                              >
                                Complete stay
                              </button>
                            )}
                          {['CONFIRMED', 'COMPLETED'].includes(b.state) &&
                            !['PROCESSING', 'PAID'].includes(b.payout?.state || '') && (
                              <button
                                className="text-button"
                                onClick={async () => {
                                  const reason = window.prompt(
                                    b.payoutPaused
                                      ? 'Reason to release the payout hold:'
                                      : 'Reason to hold the payout:',
                                  );
                                  if (!reason) return;
                                  try {
                                    await api(`/admin/bookings/${b.id}/payout-hold`, {
                                      method: 'POST',
                                      body: JSON.stringify({ paused: !b.payoutPaused, reason }),
                                    });
                                    await load();
                                  } catch (e) {
                                    setError((e as Error).message);
                                  }
                                }}
                              >
                                {b.payoutPaused ? 'Release payout hold' : 'Hold payout'}
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : tab === 'Settings' ? (
            <div className="panel">
              <h2>Clear terms, from the start.</h2>
              <p className="page-subtitle">
                Changes apply to newly issued quotes. Existing quotes and reservations keep their
                earnings and cancellation snapshots.
              </p>
              <form
                className="form-stack"
                key={`${finance.commissionBps}:${finance.cancellationHours}`}
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  const data = new FormData(e.currentTarget);
                  try {
                    setFinance(
                      await api('/admin/settings', {
                        method: 'PUT',
                        body: JSON.stringify({
                          commissionBps: Math.round(Number(data.get('commission')) * 100),
                          cancellationHours: Number(data.get('hours')),
                        }),
                      }),
                    );
                    setError('');
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  Host commission (%)
                  <input
                    name="commission"
                    type="number"
                    min="0"
                    max="50"
                    step="0.01"
                    defaultValue={finance.commissionBps / 100}
                    required
                  />
                </label>
                <label>
                  Free cancellation cutoff (hours before stay date, UTC)
                  <input
                    name="hours"
                    type="number"
                    min="0"
                    max="720"
                    defaultValue={finance.cancellationHours}
                    required
                  />
                </label>
                <button className="button" disabled={busy}>
                  Save policy for future quotes
                </button>
              </form>
            </div>
          ) : tab === 'Support' ? (
            <div className="panel">
              <h2>A hand along the way.</h2>
              {!records.length ? (
                <p className="page-subtitle">No support requests yet.</p>
              ) : (
                records.map((r) => (
                  <article className="detail-section" key={String(r.id)}>
                    <span className="badge">{String(r.state)}</span>
                    <h3 style={{ marginTop: 15 }}>{String(r.subject)}</h3>
                    <p>{String(r.body)}</p>
                    {!!r.response && <div className="notice">{String(r.response)}</div>}
                    <button
                      className="text-button"
                      onClick={async () => {
                        const response = window.prompt('Your reply:', String(r.response || ''));
                        if (!response) return;
                        try {
                          await api(`/admin/support/tickets/${r.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ state: 'RESOLVED', response }),
                          });
                          await load();
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      Reply & resolve →
                    </button>
                  </article>
                ))
              )}
            </div>
          ) : (
            <div className="panel table-wrap">
              {!records.length ? (
                <p className="page-subtitle">No records yet.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      {(['Payments', 'Payouts'].includes(tab)
                        ? ['id', 'state', 'amount', 'currency']
                        : tab === 'Audit log'
                          ? ['action', 'resourceId', 'createdAt']
                          : ['type', 'state', 'attempts', 'error']
                      ).map((k) => (
                        <th key={k}>{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((r, i) => (
                      <tr key={String(r.id || i)}>
                        {(['Payments', 'Payouts'].includes(tab)
                          ? ['id', 'state', 'amount', 'currency']
                          : tab === 'Audit log'
                            ? ['action', 'resourceId', 'createdAt']
                            : ['type', 'state', 'attempts', 'error']
                        ).map((k) => (
                          <td key={k}>{String(r[k] ?? '—')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
      </div>
      {showCreate && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={editingProperty ? 'Edit listing' : 'Add listing'}
        >
          <div className="modal">
            <button
              className="modal-close"
              aria-label="Close listing editor"
              onClick={() => setShowCreate(false)}
            >
              <X size={18} />
            </button>
            <ListingForm
              property={editingProperty}
              adminHosts={hosts}
              done={() => {
                setShowCreate(false);
                setTab('Listings');
                if (tab === 'Listings') void load();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function AdminListingCollection({
  properties, search, setSearch, view, setView, busy, onEdit, onReview, onDelete,
}: {
  properties: Property[];
  search: string;
  setSearch: (value: string) => void;
  view: 'list' | 'grid';
  setView: (value: 'list' | 'grid') => void;
  busy: boolean;
  onEdit: (property: Property) => void;
  onReview: (property: Property, decision: string) => void;
  onDelete: (property: Property) => void;
}) {
  const filtered = properties.filter((property) => `${property.title} ${property.area || ''} ${property.city} ${property.country} ${property.host?.name || ''} ${property.buildingType || ''} ${property.status}`.toLowerCase().includes(search.trim().toLowerCase()));
  const typeLabel = (property: Property) => ({ APARTMENT: 'Home', VILLA: 'Villa', TOWNHOUSE: 'Townhouse', CABIN: 'Cabin' } as Record<string, string>)[property.buildingType || 'APARTMENT'] || 'Home';
  const statusLabel = (status: string) => ({ PUBLISHED: 'Listed', SUBMITTED: 'In review', REVISION_REQUESTED: 'Needs changes', SUSPENDED: 'Suspended', ARCHIVED: 'Archived', DRAFT: 'Draft' } as Record<string, string>)[status] || status.replaceAll('_', ' ').toLowerCase();
  function actions(property: Property) {
    return <details className="admin-listing-actions"><summary aria-label={`Manage ${property.title}`} title="Manage listing">•••</summary><div className="admin-listing-actions-menu">
      <button type="button" disabled={busy} onClick={() => onEdit(property)}>Edit listing</button>
      {property.status !== 'ARCHIVED' && <button type="button" disabled={busy} onClick={() => onReview(property, 'ARCHIVED')}>Archive listing</button>}
      {property.status !== 'PUBLISHED' && <button type="button" disabled={busy} onClick={() => onReview(property, 'PUBLISHED')}>Publish listing</button>}
      <button type="button" disabled={busy} onClick={() => onReview(property, property.status === 'PUBLISHED' ? 'SUSPENDED' : 'REVISION_REQUESTED')}>{property.status === 'PUBLISHED' ? 'Suspend listing' : 'Request changes'}</button>
      <button type="button" className="danger-text" disabled={busy} onClick={() => onDelete(property)}>Delete listing</button>
    </div></details>;
  }
  function identity(property: Property) {
    return <span className="admin-listing-identity">
      {property.images?.[0] ? <img src={property.images[0]} alt="" /> : <span className="admin-listing-image-placeholder" />}
      <span><strong>{property.title}</strong>{property.area && <small>{property.area}</small>}</span>
    </span>;
  }
  return <section className="admin-listing-collection">
    <div className="admin-listing-toolbar">
      <div><strong>{filtered.length} {filtered.length === 1 ? 'listing' : 'listings'}</strong><small>Manage the properties in your marketplace.</small></div>
      <div className="admin-listing-tools">
        <label className="admin-listing-search"><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search listings" aria-label="Search listings" /></label>
        <div className="admin-listing-view-toggle" role="group" aria-label="Listing display">
          <button type="button" className={view === 'list' ? 'active' : ''} aria-label="List view" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={18} /></button>
          <button type="button" className={view === 'grid' ? 'active' : ''} aria-label="Grid view" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><Grid2X2 size={18} /></button>
        </div>
      </div>
    </div>
    {!filtered.length ? <div className="panel admin-listing-empty">{search ? 'No listings match your search.' : 'No listings are stored in this environment yet. Production has a separate database; create or migrate the listings there before connecting their Airbnb calendars.'}</div> : view === 'list' ? <div className="panel table-wrap admin-listings-table"><table>
      <thead><tr><th>Listing</th><th>Type</th><th>Location</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{filtered.map((property) => <tr key={property.id}>
        <td>{identity(property)}</td>
        <td>{typeLabel(property)}</td>
        <td>{[property.city, property.country].filter(Boolean).join(', ')}</td>
        <td><span className={`admin-listing-status ${property.status.toLowerCase()}`}><i />{statusLabel(property.status)}</span></td>
        <td>{actions(property)}</td>
      </tr>)}</tbody>
    </table></div> : <div className="admin-listing-grid">{filtered.map((property) => <article className="panel admin-listing-card" key={property.id}>
      {property.images?.[0] ? <img className="admin-listing-card-image" src={property.images[0]} alt={property.title} /> : <div className="admin-listing-card-image admin-listing-image-placeholder" />}
      <div className="admin-listing-card-content"><div><strong>{property.title}</strong><small>{typeLabel(property)} · {[property.city, property.country].filter(Boolean).join(', ')}</small></div><span className={`admin-listing-status ${property.status.toLowerCase()}`}><i />{statusLabel(property.status)}</span></div>
      {actions(property)}
    </article>)}</div>}
  </section>;
}
