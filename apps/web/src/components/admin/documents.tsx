'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import {
  ControlHeading,
  ErrorNotice,
  Empty,
  Modal,
  Fields,
  SaveForm,
  Badge,
  type Field,
} from './control-ui';
type DocType = {
  id: string;
  name: string;
  ownerType: string;
  required: boolean;
  country: string;
  requiresExpiry: boolean;
  active: boolean;
  version: number;
};
type Doc = {
  id: string;
  originalName: string;
  ownerId: string;
  ownerType: string;
  scanStatus: string;
  status: string;
  expiryDate: string | null;
  rejectionReason: string | null;
  version: number;
  createdAt: string;
  type: DocType;
};
type Owner = { id: string; name: string; ownerType: string };
export function AdminDocuments() {
  const [docs, setDocs] = useState<Doc[]>([]),
    [types, setTypes] = useState<DocType[]>([]),
    [owners, setOwners] = useState<Owner[]>([]),
    [filter, setFilter] = useState('PENDING'),
    [error, setError] = useState(''),
    [formError, setFormError] = useState(''),
    [busy, setBusy] = useState(false),
    [typeEditor, setTypeEditor] = useState<DocType | null | undefined>(),
    [values, setValues] = useState<Record<string, string>>({}),
    [upload, setUpload] = useState(false),
    [file, setFile] = useState<File | null>(null),
    [typeId, setTypeId] = useState(''),
    [ownerId, setOwnerId] = useState(''),
    [issuedDate, setIssuedDate] = useState(''),
    [expiryDate, setExpiryDate] = useState('');
  async function load() {
    try {
      const [d, t, o] = await Promise.all([
        api<Doc[]>('/admin/documents'),
        api<DocType[]>('/admin/document-types'),
        api<Owner[]>('/admin/documents/owners'),
      ]);
      setDocs(d);
      setTypes(t);
      setOwners(o);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const selected = types.find((t) => t.id === typeId);
  async function review(d: Doc, approve: boolean) {
    const reason = window.prompt(approve ? 'Verification note' : 'Reason for rejection');
    if (!reason) return;
    setBusy(true);
    try {
      await api(`/admin/documents/${d.id}/${approve ? 'approve' : 'reject'}`, {
        method: 'POST',
        body: JSON.stringify({ version: d.version, reason }),
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const tf: Field[] = [
    { key: 'name', label: 'Document type name' },
    {
      key: 'ownerType',
      label: 'Document owner type',
      options: ['AGENCY', 'HOST', 'PROPERTY', 'GUEST'].map((value) => ({ value, label: value })),
    },
    {
      key: 'country',
      label: 'Country requirement',
      required: false,
      help: 'Leave empty to require this type in every country.',
    },
  ];
  return (
    <>
      <ControlHeading
        title="Document center"
        description="Private submissions, verification decisions, and expiry oversight."
        action="Upload document"
        onAction={() => {
          setUpload(true);
          setFormError('');
          setFile(null);
        }}
      />
      <ErrorNotice error={error} />
      <div className="control-kpis">
        <div>
          <span>Awaiting review</span>
          <strong>{docs.filter((d) => d.status === 'PENDING').length}</strong>
        </div>
        <div>
          <span>Expired approved documents</span>
          <strong>
            {
              docs.filter(
                (d) =>
                  d.status === 'APPROVED' && d.expiryDate && new Date(d.expiryDate) <= new Date(),
              ).length
            }
          </strong>
        </div>
        <div>
          <span>Active requirements</span>
          <strong>{types.filter((t) => t.active && t.required).length}</strong>
        </div>
      </div>
      <div className="control-toolbar">
        <label>
          Review queue
          <select
            aria-label="Document status filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'ALL'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <button
          className="button secondary"
          onClick={() => {
            setTypeEditor(null);
            setValues({
              ownerType: 'AGENCY',
              required: 'true',
              requiresExpiry: 'true',
              active: 'true',
            });
            setFormError('');
          }}
        >
          Add document type
        </button>
      </div>
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Document</th>
              <th>Owner</th>
              <th>Validity / scan</th>
              <th>Status</th>
              <th>Review</th>
            </tr>
          </thead>
          <tbody>
            {docs
              .filter(
                (d) =>
                  filter === 'ALL' ||
                  (filter === 'EXPIRED'
                    ? d.expiryDate && new Date(d.expiryDate) <= new Date()
                    : d.status === filter),
              )
              .map((d) => (
                <tr key={d.id}>
                  <td>
                    <strong>{d.type.name}</strong>
                    <small>{d.originalName}</small>
                    <small>Submitted {d.createdAt.slice(0, 10)}</small>
                  </td>
                  <td>
                    {owners.find((o) => o.id === d.ownerId)?.name || d.ownerId}
                    <small>{d.ownerType}</small>
                  </td>
                  <td>
                    {d.expiryDate ? d.expiryDate.slice(0, 10) : 'No expiry'}
                    <small>
                      {d.scanStatus === 'CLEAN' ? 'Malware scan passed' : 'Awaiting malware scan'}
                    </small>
                  </td>
                  <td>
                    <Badge value={d.status} />
                    {d.rejectionReason && <small>{d.rejectionReason}</small>}
                  </td>
                  <td>
                    <div className="control-actions">
                      <a className="text-button" href={`/api/v1/admin/documents/${d.id}/download`}>
                        Download privately
                      </a>
                      {d.status === 'PENDING' && d.scanStatus === 'UNSCANNED' && (
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await api(`/admin/documents/${d.id}/scan`, {
                                method: 'POST',
                                body: JSON.stringify({ version: d.version }),
                              });
                              await load();
                            } catch (e) {
                              setError((e as Error).message);
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          Scan document
                        </button>
                      )}
                      {d.status === 'PENDING' && (
                        <>
                          <button
                            className="text-button"
                            disabled={busy || d.scanStatus !== 'CLEAN'}
                            onClick={() => void review(d, true)}
                          >
                            Approve document
                          </button>
                          <button
                            className="text-button"
                            disabled={busy}
                            onClick={() => void review(d, false)}
                          >
                            Reject document
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {!docs.length && (
          <Empty>No documents submitted. Configure requirements, then upload a submission.</Empty>
        )}
      </div>
      <div className="panel">
        <h3>Document requirements</h3>
        <p className="page-subtitle">
          Required agency documents must be current and approved before agency approval.
        </p>
        {types.map((t) => (
          <div className="control-record" key={t.id}>
            <div>
              <strong>{t.name}</strong>
              <small>
                {t.ownerType} · {t.country || 'All countries'} ·{' '}
                {t.required ? 'Required' : 'Optional'} · {t.active ? 'Active' : 'Inactive'}
              </small>
            </div>
            <button
              className="text-button"
              onClick={() => {
                setTypeEditor(t);
                setFormError('');
                setValues(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, String(v)])));
              }}
            >
              Edit requirement
            </button>
          </div>
        ))}
      </div>
      {typeEditor !== undefined && (
        <Modal
          title={typeEditor ? 'Edit document type' : 'Add document type'}
          onClose={() => setTypeEditor(undefined)}
        >
          <SaveForm
            busy={busy}
            error={formError}
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await api(`/admin/document-types${typeEditor ? '/' + typeEditor.id : ''}`, {
                  method: typeEditor ? 'PATCH' : 'POST',
                  body: JSON.stringify({
                    name: values.name,
                    ownerType: values.ownerType,
                    country: values.country || '',
                    required: values.required === 'true',
                    requiresExpiry: values.requiresExpiry === 'true',
                    active: values.active === 'true',
                    ...(typeEditor ? { version: typeEditor.version } : {}),
                  }),
                });
                setTypeEditor(undefined);
                await load();
              } catch (e) {
                setFormError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Fields fields={tf} values={values} setValues={setValues} />
            {[
              ['required', 'Required for verification'],
              ['requiresExpiry', 'Expiry date required'],
              ['active', 'Requirement active'],
            ].map(([key, label]) => (
              <label className="check-label" key={key}>
                <input
                  type="checkbox"
                  checked={values[key] === 'true'}
                  onChange={(e) => setValues({ ...values, [key]: String(e.target.checked) })}
                />
                {label}
              </label>
            ))}
          </SaveForm>
        </Modal>
      )}
      {upload && (
        <Modal title="Upload private document" onClose={() => setUpload(false)}>
          <SaveForm
            label="Submit document"
            busy={busy}
            error={formError}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!file) return;
              setBusy(true);
              try {
                const data = new FormData();
                data.set('typeId', typeId);
                data.set('ownerId', ownerId);
                if (issuedDate) data.set('issuedDate', issuedDate);
                if (expiryDate) data.set('expiryDate', expiryDate);
                data.set('file', file);
                await api('/admin/documents', { method: 'POST', body: data });
                setUpload(false);
                await load();
              } catch (e) {
                setFormError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Document type
              <select
                aria-label="Document type"
                required
                value={typeId}
                onChange={(e) => {
                  setTypeId(e.target.value);
                  setOwnerId('');
                }}
              >
                <option value="">Select a requirement</option>
                {types
                  .filter((t) => t.active)
                  .map((t) => (
                    <option value={t.id} key={t.id}>
                      {t.name} ({t.ownerType})
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Document owner
              <select
                aria-label="Document owner"
                required
                value={ownerId}
                onChange={(e) => setOwnerId(e.target.value)}
              >
                <option value="">Select owner</option>
                {owners
                  .filter((o) => o.ownerType === selected?.ownerType)
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
              </select>
            </label>
            <div className="form-grid">
              <label>
                Issue date
                <input
                  type="date"
                  value={issuedDate}
                  onChange={(e) => setIssuedDate(e.target.value)}
                />
              </label>
              <label>
                Expiry date
                <input
                  type="date"
                  required={selected?.requiresExpiry}
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                />
              </label>
            </div>
            <label>
              Private file
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                required
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
            <p className="page-subtitle">
              PDF, JPEG or PNG, up to 10 MB. Files are served only through authenticated downloads.
              Unscanned documents cannot be approved.
            </p>
          </SaveForm>
        </Modal>
      )}
    </>
  );
}
