'use client';
import { useEffect, useState } from 'react';
import { api, money } from '@/lib/client';
import { Empty, ErrorNotice, Refresh } from './control-ui';
import { CleaningWhatsAppCRM } from './cleaning-whatsapp';

type ExternalReservation = { externalEventUid: string | null; checkIn: string; checkOut: string };
type Property = { id: string; title: string; bedrooms: number; category?: string; currency: string; externalReservations?: ExternalReservation[] };
type Inspection = { id: string; kind: string; status: string; result: string; createdAt: string; externalEventUid?: string | null; property: { title: string; currency: string }; inspector?: { name: string } | null; booking?: { id: string } | null; previousCondition?: { templateItemId?: string | null; nameSnapshot: string; status: string }[]; items?: { id: string; templateItemId?: string | null; nameSnapshot: string; categorySnapshot: string; status: string; mandatory: boolean; comments?: string | null }[] };
type Task = { id: string; status: string; priority: string; instructions?: string | null; nextLockboxCode?: string | null; staffAlertSentAt?: string | null; dueAt?: string | null; completionEvidenceKeys: string[]; property: { title: string; lockboxCode?: string }; booking?: { contactName: string | null; checkOut: string } | null; assignedTo?: { id: string; name: string } | null };
type Staff = { id: string; name: string; role: string; whatsappNumber?: string | null };
type CleaningCounts = { needsCleaning: number; inProgress: number; readyForReview: number; cleaned: number };
type Inventory = { id: string; itemName: string; category: string; quantity: number; condition: string; propertyId: string; currency: string; replacementCost?: number | null };
type Damage = { id: string; itemName: string; description: string; severity: string; status: string; currency: string; estimatedRepairCost?: number | null; actualRepairCost?: number | null; property: { title: string; currency: string } };
type Maintenance = { id: string; title: string; category: string; status: string; priority: string; currency: string; estimatedCost?: number | null; actualCost?: number | null; property: { title: string; currency: string } };
type Template = { id: string; name: string; version: number; active: boolean; propertyId?: string | null; propertyCategory?: string | null; bedrooms?: number | null; categories: { name: string; items: { name: string; description?: string | null; instructions?: string | null; expectedQuantity: number; mandatory: boolean; enabled: boolean; bedroomCounts: number[] }[] }[] };

const views = ['Dashboard', 'Pre-check-in', 'Check-out', 'Templates', 'Inventory', 'Cleaning', 'Damage', 'Maintenance', 'History', 'Reports'] as const;
export function AdminInspections({ view = 'Dashboard', canApprove = false }: { view?: (typeof views)[number]; canApprove?: boolean }) {
  const [properties, setProperties] = useState<Property[]>([]);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [cleaningCounts, setCleaningCounts] = useState<CleaningCounts>({ needsCleaning: 0, inProgress: 0, readyForReview: 0, cleaned: 0 });
  const [staff, setStaff] = useState<Staff[]>([]);
  const [inventory, setInventory] = useState<Inventory[]>([]);
  const [damage, setDamage] = useState<Damage[]>([]);
  const [maintenance, setMaintenance] = useState<Maintenance[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [propertyId, setPropertyId] = useState('');
  const [externalEventUid, setExternalEventUid] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true); setError('');
    try {
      if (view === 'Dashboard') {
        const [d, list] = await Promise.all([api<Record<string, number>>('/admin/inspections/dashboard'), api<Inspection[]>('/admin/inspections')]);
        setCounts(d); setInspections(list);
      } else if (view === 'Pre-check-in' || view === 'Check-out' || view === 'History') {
        setInspections(await api<Inspection[]>('/admin/inspections'));
      } else if (view === 'Cleaning') {
        const [taskRows, staffRows, bucketCounts] = await Promise.all([
          api<Task[]>('/admin/housekeeping'),
          api<Staff[]>('/admin/housekeeping-staff'),
          api<CleaningCounts>('/admin/housekeeping/summary'),
        ]);
        setTasks(taskRows); setStaff(staffRows); setCleaningCounts(bucketCounts);
      }
      else if (view === 'Inventory') setInventory(await api<Inventory[]>('/admin/property-inventory'));
      else if (view === 'Damage') setDamage(await api<Damage[]>('/admin/damage-reports'));
      else if (view === 'Maintenance') setMaintenance(await api<Maintenance[]>('/admin/maintenance-requests'));
      else if (view === 'Templates') setTemplates(await api<Template[]>('/admin/inspection-templates'));
      if (['Pre-check-in', 'Check-out', 'History'].includes(view)) setProperties(await api<Property[]>('/admin/inspection-properties'));
      else if (view === 'Inventory') setProperties(await api<Property[]>('/admin/inventory-properties'));
      else if (view === 'Cleaning') setProperties(await api<Property[]>('/admin/housekeeping-properties'));
      else if (view === 'Maintenance') setProperties(await api<Property[]>('/admin/maintenance-properties'));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, [view]);
  const cleaningBuckets = ([
    { label: 'Needs cleaning', countKey: 'needsCleaning', statuses: ['PENDING', 'ASSIGNED', 'RE_CLEAN_REQUIRED'] },
    { label: 'In progress', countKey: 'inProgress', statuses: ['IN_PROGRESS'] },
    { label: 'Ready for review', countKey: 'readyForReview', statuses: ['SUPERVISOR_REVIEW'] },
    { label: 'Cleaned', countKey: 'cleaned', statuses: ['COMPLETED', 'SUPERVISOR_APPROVED'] },
  ] as const).map((bucket) => ({ ...bucket, rows: tasks.filter((task) => (bucket.statuses as readonly string[]).includes(task.status)) }));

  async function createInspection(kind: 'PRE_CHECK_IN' | 'CHECK_OUT') {
    if (!propertyId) return setError('Select a property first.');
    setBusy(true);
    try {
      const row = await api<Inspection>('/admin/inspections', { method: 'POST', body: JSON.stringify({ propertyId, kind, ...(externalEventUid ? { externalEventUid } : {}) }) });
      await load();
      setError(`Inspection ${row.id.slice(0, 8)} created. Open the inspection to complete its checklist.`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function updateItem(inspectionId: string, itemId: string, status: string, currency = 'USD') {
    const costText = ['DAMAGED', 'NOT_WORKING'].includes(status) ? window.prompt(`Estimated repair cost (${currency}, leave blank if unknown)`) : null;
    const repairCost = costText?.trim() ? Math.round(Number(costText) * 100) : undefined;
    if (repairCost !== undefined && (!Number.isFinite(repairCost) || repairCost < 0)) return setError('Enter a valid repair amount.');
    try { await api(`/admin/inspections/${inspectionId}/items/${itemId}`, { method: 'PATCH', body: JSON.stringify({ status, ...(status === 'GOOD' ? {} : { comments: window.prompt('Add inspector notes or issue details') || '' }), ...(repairCost !== undefined ? { repairCost } : {}) }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function submitInspection(id: string) {
    try { await api(`/admin/inspections/${id}/submit`, { method: 'POST', body: JSON.stringify({ markRemainingGood: true }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function approveInspection(id: string, hasIssues: boolean) {
    const authorizeIssues = hasIssues && window.confirm('This inspection found open issues. Authorize the property as ready anyway? This decision will be audited.');
    if (hasIssues && !authorizeIssues) return;
    try { await api(`/admin/inspections/${id}/approve`, { method: 'POST', body: JSON.stringify({ authorizeIssues }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function uploadEvidence(inspectionId: string, itemId: string, file?: File) {
    if (!file) return;
    const form = new FormData(); form.set('file', file);
    try { await api(`/admin/inspections/${inspectionId}/items/${itemId}/attachments`, { method: 'POST', body: form }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function createStarterTemplate() {
    setBusy(true);
    try {
      await api('/admin/inspection-templates/seed-default', { method: 'POST', body: JSON.stringify({}) });
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function editTemplate(template: Template) {
    const name = window.prompt('Template name', template.name);
    if (!name) return;
    const currentCategories = template.categories.map((category) => ({ name: category.name, items: category.items.map(({ name, description, instructions, expectedQuantity, mandatory, enabled, bedroomCounts }) => ({ name, description, instructions, expectedQuantity, mandatory, enabled, bedroomCounts })) }));
    const raw = window.prompt('Checklist categories and items as JSON', JSON.stringify(currentCategories, null, 2));
    if (raw === null) return;
    try {
      await api(`/admin/inspection-templates/${template.id}`, { method: 'PATCH', body: JSON.stringify({ name, propertyId: template.propertyId || undefined, propertyCategory: template.propertyCategory || undefined, bedrooms: template.bedrooms ?? undefined, active: template.active, categories: JSON.parse(raw) }) });
      await load();
    } catch (e) { setError((e as Error).message); }
  }
  async function createCustomTemplate() {
    const name = window.prompt('New checklist template name');
    if (!name) return;
    const propertyCategory = window.prompt('Property category scope (leave blank for any category)') || undefined;
    const bedroomValue = window.prompt('Bedroom count scope (leave blank for any size)');
    const bedrooms = bedroomValue ? Number(bedroomValue) : undefined;
    const raw = window.prompt('Checklist categories and items as JSON', '[{"name":"Custom items","items":[{"name":"Item name","expectedQuantity":1,"mandatory":true,"enabled":true,"bedroomCounts":[]}]}]');
    if (raw === null) return;
    try { await api('/admin/inspection-templates', { method: 'POST', body: JSON.stringify({ name, propertyCategory, bedrooms, categories: JSON.parse(raw) }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function setTaskStatus(id: string, status: string) {
    try { await api(`/admin/housekeeping/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function assignTask(task: Task, assignedToId: string) {
    try { await api(`/admin/housekeeping/${task.id}`, { method: 'PATCH', body: JSON.stringify({ status: task.status, assignedToId: assignedToId || null }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function uploadCleaningEvidence(taskId: string, file?: File) {
    if (!file) return;
    const form = new FormData(); form.set('file', file);
    try { await api(`/admin/housekeeping/${taskId}/attachments`, { method: 'POST', body: form }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function updateDamage(id: string, status: string) {
    try { await api(`/admin/damage-reports/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function recordDamageCost(report: Damage) {
    const costText = window.prompt(`Actual repair cost in ${report.currency} (optional)`, report.actualRepairCost == null ? '' : String(report.actualRepairCost / 100));
    if (costText === null || costText.trim() === '') return;
    const actualRepairCost = Math.round(Number(costText) * 100);
    if (!Number.isFinite(actualRepairCost) || actualRepairCost < 0) return setError('Enter a valid repair amount.');
    try { await api(`/admin/damage-reports/${report.id}`, { method: 'PATCH', body: JSON.stringify({ status: report.status, actualRepairCost }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function addInventory() {
    if (!propertyId) return setError('Select a property first.');
    const itemName = window.prompt('Inventory item name'); if (!itemName) return;
    const quantity = Number(window.prompt('Expected quantity', '1') || '1');
    const currency = properties.find((p) => p.id === propertyId)?.currency || 'USD';
    const costText = window.prompt(`Replacement cost in ${currency} (optional)`);
    const replacementCost = costText?.trim() ? Math.round(Number(costText) * 100) : undefined;
    if (replacementCost !== undefined && (!Number.isFinite(replacementCost) || replacementCost < 0)) return setError('Enter a valid replacement amount.');
    try { await api('/admin/property-inventory', { method: 'POST', body: JSON.stringify({ propertyId, itemName, category: 'General', quantity, replacementCost }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function updateInventory(row: Inventory, patch: Record<string, unknown>) {
    try { await api(`/admin/property-inventory/${row.id}`, { method: 'PATCH', body: JSON.stringify(patch) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function addMaintenance() {
    if (!propertyId) return setError('Select a property first.');
    const title = window.prompt('Maintenance request title'); if (!title) return;
    const description = window.prompt('Describe the issue'); if (!description) return;
    const currency = properties.find((p) => p.id === propertyId)?.currency || 'USD';
    const costText = window.prompt(`Estimated cost in ${currency} (optional)`);
    const estimatedCost = costText?.trim() ? Math.round(Number(costText) * 100) : undefined;
    if (estimatedCost !== undefined && (!Number.isFinite(estimatedCost) || estimatedCost < 0)) return setError('Enter a valid estimated cost.');
    try { await api('/admin/maintenance-requests', { method: 'POST', body: JSON.stringify({ propertyId, category: 'GENERAL', title, description, estimatedCost }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function updateMaintenance(id: string, status: string) {
    const row = maintenance.find((item) => item.id === id);
    const costText = ['RESOLVED', 'CLOSED'].includes(status) && row ? window.prompt(`Actual cost in ${row.currency} (optional)`) : null;
    const actualCost = costText?.trim() ? Math.round(Number(costText) * 100) : undefined;
    if (actualCost !== undefined && (!Number.isFinite(actualCost) || actualCost < 0)) return setError('Enter a valid actual cost.');
    try { await api(`/admin/maintenance-requests/${id}`, { method: 'PATCH', body: JSON.stringify({ status, ...(actualCost !== undefined ? { actualCost } : {}) }) }); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function downloadReport() {
    try {
      const response = await fetch('/api/v1/admin/inspection-reports', { credentials: 'include' });
      if (!response.ok) throw new Error('Inspection report export failed.');
      const url = URL.createObjectURL(await response.blob()), anchor = document.createElement('a');
      anchor.href = url; anchor.download = 'inspection-report.csv'; anchor.click(); URL.revokeObjectURL(url);
    } catch (e) { setError((e as Error).message); }
  }

  return <section className="admin-inspection-module">
    <div className="control-heading"><div><h2>{view === 'Dashboard' ? 'Inspection & housekeeping' : view}</h2><p>Manage checks and service for each whole property. Bedroom count is used to match templates.</p></div><Refresh onClick={() => void load()} /></div>
    <ErrorNotice error={error} />
    {['Pre-check-in', 'Check-out', 'Inventory', 'Cleaning', 'Maintenance'].includes(view) && <div className="inspection-toolbar"><label>Property<select value={propertyId} onChange={(e) => { setPropertyId(e.target.value); setExternalEventUid(''); }}><option value="">Choose property</option>{properties.map((p) => <option key={p.id} value={p.id}>{p.title} · {p.bedrooms} bed · {p.currency}</option>)}</select></label>{(view === 'Pre-check-in' || view === 'Check-out') && <><label>Reservation (optional)<select value={externalEventUid} onChange={(e) => setExternalEventUid(e.target.value)} disabled={!propertyId}><option value="">Property inspection</option>{(properties.find((p) => p.id === propertyId)?.externalReservations || []).map((reservation) => reservation.externalEventUid ? <option key={reservation.externalEventUid} value={reservation.externalEventUid}>Airbnb · {reservation.checkIn.slice(0, 10)} – {reservation.checkOut.slice(0, 10)}</option> : null)}</select></label><button className="button" disabled={busy} onClick={() => void createInspection(view === 'Pre-check-in' ? 'PRE_CHECK_IN' : 'CHECK_OUT')}>Start inspection</button></>}{view === 'Inventory' && <button className="button" onClick={() => void addInventory()}>Add inventory item</button>}{view === 'Maintenance' && <button className="button" onClick={() => void addMaintenance()}>New request</button>}</div>}
    {view === 'Dashboard' && <><div className="overview-metrics">{[['Properties (inspection units)', counts.properties], ['Awaiting inspection', counts.pending], ['Pre-check-in submitted', counts.submitted], ['Check-out inspections pending', counts.checkoutPending], ['Overdue inspections', counts.overdue], ['Cleaning tasks', counts.cleaning], ['Reported damage', counts.damage], ['Under maintenance', counts.underMaintenance], ['Open maintenance requests', counts.maintenance], ['Ready for next guest', counts.ready]].map(([label, value]) => <article className="overview-metric" key={String(label)}><span>{label}</span><strong>{Number(value || 0).toLocaleString()}</strong></article>)}</div><h3>Recent inspections</h3>{inspectionList(inspections, updateItem, submitInspection, uploadEvidence, approveInspection, canApprove)}</>}
    {(view === 'Pre-check-in' || view === 'Check-out' || view === 'History') && <>{view !== 'History' && <p className="page-subtitle">{view === 'Pre-check-in' ? 'Record the property condition before guest arrival.' : 'Record the property condition after guest checkout. Damage reports require evidence and authorized review.'}</p>}{inspectionList(inspections.filter((i) => view === 'History' || i.kind === (view === 'Pre-check-in' ? 'PRE_CHECK_IN' : 'CHECK_OUT')), updateItem, submitInspection, uploadEvidence, approveInspection, canApprove)}</>}
    {view === 'Templates' && <><div className="panel"><p>Templates are stored as versioned database records. An inspection keeps its checklist snapshot when a template changes.</p><div className="table-actions"><button className="button" disabled={busy} onClick={() => void createStarterTemplate()}>Create standard starter checklist</button><button className="button secondary" disabled={busy} onClick={() => void createCustomTemplate()}>Create custom template</button></div><p className="page-subtitle">Item JSON supports descriptions, instructions, expected quantities, mandatory status, enabled status, and applicable bedroom counts.</p></div><div className="inspection-list">{templates.map((t) => <article className="panel" key={t.id}><div className="control-heading"><div><h3>{t.name} · v{t.version}</h3><p>{t.active ? 'Active' : 'Disabled'} · {t.propertyCategory || 'all categories'} · {t.bedrooms == null ? 'any bedroom count' : `${t.bedrooms} bedroom`}</p></div><button className="text-button" onClick={() => void editTemplate(t)}>Edit version</button></div><p>{t.categories.length} categories · {t.categories.reduce((n, c) => n + c.items.length, 0)} checklist items</p></article>)}</div>{!templates.length && <Empty>No templates yet.</Empty>}</>}
    {view === 'Reports' && <div className="panel"><h3>Inspection report export</h3><p>CSV includes property, booking, inspection status, inspector, timestamp, checklist count, and detected issues.</p><button className="button" onClick={() => void downloadReport()}>Download CSV report</button></div>}
    {view === 'Inventory' && <div className="panel table-wrap">{inventory.length ? <table><thead><tr><th>Item</th><th>Category</th><th>Expected</th><th>Condition</th><th>Replacement cost</th><th>Property ID</th></tr></thead><tbody>{inventory.map((i) => <tr key={i.id}><td>{i.itemName}</td><td>{i.category}</td><td><input aria-label={`${i.itemName} expected quantity`} type="number" min="0" value={i.quantity} onChange={(e) => setInventory((rows) => rows.map((row) => row.id === i.id ? { ...row, quantity: Number(e.target.value) } : row))} onBlur={(e) => void updateInventory(i, { quantity: Number(e.target.value) })} /></td><td><select value={i.condition} onChange={(e) => void updateInventory(i, { condition: e.target.value })}>{['GOOD','FAIR','DAMAGED','NOT_WORKING','MISSING'].map((s) => <option key={s}>{s}</option>)}</select></td><td><label>{i.currency}<input aria-label={`Replacement cost in ${i.currency}`} type="number" min="0" step="0.01" defaultValue={i.replacementCost == null ? '' : i.replacementCost / 100} onBlur={(e) => void updateInventory(i, { replacementCost: e.target.value === '' ? null : Math.round(Number(e.target.value) * 100) })} /></label></td><td>{i.propertyId}</td></tr>)}</tbody></table> : <Empty>No inventory items yet.</Empty>}</div>}
    {view === 'Cleaning' && <>
      <p className="page-subtitle">Cleaning tasks appear one day before checkout. Assign a cleaner to email the checkout reminder and next guest lockbox code.</p>
      <div className="cleaning-buckets">
        {cleaningBuckets.map((bucket) => <article className="panel cleaning-bucket" key={bucket.label}>
          <div className="cleaning-bucket-heading"><h3>{bucket.label}</h3><strong>{cleaningCounts[bucket.countKey]}</strong></div>
          {bucket.rows.length ? bucket.rows.map((task) => <div className="cleaning-bucket-item" key={task.id}>
            <strong>{task.property.title}</strong>
            <span>{task.booking?.contactName || 'Guest checkout'}{task.booking?.checkOut ? ` · checkout ${task.booking.checkOut.slice(0, 10)}` : ''}</span>
            <span>{task.nextLockboxCode ? `Set lockbox for next guest: ${task.nextLockboxCode}` : 'Next guest code will be generated when cleaning is completed'}</span>
          </div>) : <p className="page-subtitle">No apartments in this bucket.</p>}
        </article>)}
      </div>
      <div className="panel table-wrap">{tasks.length ? <table><thead><tr><th>Property</th><th>Priority</th><th>Due</th><th>Cleaner instructions</th><th>Next guest code</th><th>Assigned</th><th>Status</th><th>Evidence / action</th></tr></thead><tbody>{tasks.map((t) => <tr key={t.id}><td>{t.property.title}</td><td>{t.priority}</td><td>{t.dueAt ? new Date(t.dueAt).toLocaleString() : '—'}</td><td>{t.instructions || 'Clean after checkout and prepare the apartment for the next guest.'}</td><td>{t.nextLockboxCode || 'Generated after cleaning'}</td><td><select aria-label="Assign cleaning task" value={t.assignedTo?.id || ''} onChange={(e) => void assignTask(t, e.target.value)}><option value="">Unassigned</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.role}</option>)}</select>{t.assignedTo && <small>{t.staffAlertSentAt ? 'Reminder emailed' : 'Reminder queued'}</small>}</td><td>{t.status}</td><td>{t.completionEvidenceKeys.map((id) => <a key={id} href={`/api/v1/admin/inspection-attachments/${id}/download`}>Evidence</a>)}<input aria-label="Upload cleaning completion photo" type="file" accept="image/jpeg,image/png,image/webp,video/mp4" onChange={(e) => void uploadCleaningEvidence(t.id, e.target.files?.[0])} /><select value={t.status} onChange={(e) => void setTaskStatus(t.id, e.target.value)}><option>PENDING</option><option>ASSIGNED</option><option>IN_PROGRESS</option><option>COMPLETED</option><option>SUPERVISOR_REVIEW</option><option>SUPERVISOR_APPROVED</option><option>RE_CLEAN_REQUIRED</option></select></td></tr>)}</tbody></table> : <Empty>No cleaning tasks yet. Checkout reminders appear one day before checkout.</Empty>}</div>
      <CleaningWhatsAppCRM staff={staff} tasks={tasks} />
    </>}
    {view === 'Damage' && <div className="panel table-wrap">{damage.length ? <table><thead><tr><th>Property</th><th>Item</th><th>Severity</th><th>Description</th><th>Estimated</th><th>Actual</th><th>Review status</th></tr></thead><tbody>{damage.map((d) => <tr key={d.id}><td>{d.property.title}</td><td>{d.itemName}</td><td>{d.severity}</td><td>{d.description}</td><td>{d.estimatedRepairCost == null ? '—' : money(d.estimatedRepairCost, d.currency)}</td><td>{d.actualRepairCost == null ? <button className="text-button" onClick={() => void recordDamageCost(d)}>Record cost ({d.currency})</button> : money(d.actualRepairCost, d.currency)}</td><td><select value={d.status} onChange={(e) => void updateDamage(d.id, e.target.value)}>{['REPORTED','UNDER_REVIEW','EVIDENCE_REQUIRED','APPROVED','REJECTED','REPAIR_PENDING','REPAIR_IN_PROGRESS','RESOLVED','CLOSED'].map((s) => <option key={s}>{s}</option>)}</select></td></tr>)}</tbody></table> : <Empty>No damage reports.</Empty>}</div>}
    {view === 'Maintenance' && <div className="panel table-wrap">{maintenance.length ? <table><thead><tr><th>Property</th><th>Request</th><th>Category</th><th>Priority</th><th>Estimated</th><th>Actual</th><th>Status</th></tr></thead><tbody>{maintenance.map((m) => <tr key={m.id}><td>{m.property.title}</td><td>{m.title}</td><td>{m.category}</td><td>{m.priority}</td><td>{m.estimatedCost == null ? '—' : money(m.estimatedCost, m.currency)}</td><td>{m.actualCost == null ? '—' : money(m.actualCost, m.currency)}</td><td><select value={m.status} onChange={(e) => void updateMaintenance(m.id, e.target.value)}>{['OPEN','ASSIGNED','IN_PROGRESS','RESOLVED','CLOSED'].map((s) => <option key={s}>{s}</option>)}</select></td></tr>)}</tbody></table> : <Empty>No maintenance requests.</Empty>}</div>}
  </section>;
}

function inspectionList(rows: Inspection[], updateItem: (inspectionId: string, itemId: string, status: string, currency?: string) => void, submit: (id: string) => void, upload: (inspectionId: string, itemId: string, file?: File) => void, approve: (id: string, hasIssues: boolean) => void, canApprove: boolean) {
  return rows.length ? (
    <div className="inspection-list">
      {rows.map((inspection) => {
        const items = inspection.items || [];
        const previous = new Map((inspection.previousCondition || []).map((item) => [item.templateItemId || item.nameSnapshot, item]));
        return <article className="panel" key={inspection.id}>
          <div className="control-heading"><div><h3>{inspection.property.title} · {inspection.kind.replaceAll('_', ' ')}</h3><p>{inspection.booking?.id ? `Booking ${inspection.booking.id}` : inspection.externalEventUid ? `Airbnb reservation · ${inspection.externalEventUid}` : 'No booking linked'} · {inspection.inspector?.name || 'Unassigned inspector'} · {new Date(inspection.createdAt).toLocaleString()}</p></div><span className="badge">{inspection.status} · {inspection.result}</span></div>
          {inspection.kind === 'CHECK_OUT' && inspection.booking && <div className="inspection-comparison"><strong>Before check-in · After check-out · Difference</strong>{items.map((item) => { const before = previous.get(item.templateItemId || item.nameSnapshot); return <p key={item.id}>{item.nameSnapshot}: {before?.status || 'No pre-check-in record'} → {item.status} {before && before.status !== item.status ? '· Changed' : ''}</p>; })}</div>}
          {items.length ? <div className="inspection-items">{items.map((item) => <div key={item.id}><span>{item.categorySnapshot} · {item.nameSnapshot}{item.mandatory ? ' *' : ''}</span><select aria-label={`Condition for ${item.nameSnapshot}`} value={item.status} disabled={inspection.status === 'SUBMITTED' || inspection.status === 'APPROVED'} onChange={(e) => updateItem(inspection.id, item.id, e.target.value, inspection.property.currency)}><option value="PENDING">Pending</option>{['GOOD','NEEDS_CLEANING','DAMAGED','MISSING','NOT_WORKING','NOT_APPLICABLE'].map((s) => <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>)}</select>{['DRAFT','IN_PROGRESS'].includes(inspection.status) && <label className="inspection-upload">Add evidence<input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" onChange={(e) => upload(inspection.id, item.id, e.target.files?.[0])} /></label>}</div>)}</div> : null}
          {['DRAFT','IN_PROGRESS'].includes(inspection.status) && <button className="button" onClick={() => submit(inspection.id)}>All remaining good · submit inspection</button>}
          {canApprove && inspection.status === 'SUBMITTED' && <button className="button" onClick={() => approve(inspection.id, inspection.result !== 'READY')}>Approve readiness</button>}
        </article>;
      })}
    </div>
  ) : <Empty>No inspections found.</Empty>;
}
