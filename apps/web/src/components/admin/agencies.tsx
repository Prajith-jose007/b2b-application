'use client';
import { useEffect, useState } from 'react';
import type { Property } from '@rental/types';
import { api } from '@/lib/client';
import {
  ControlHeading,
  ErrorNotice,
  Empty,
  Modal,
  Fields,
  SaveForm,
  SearchBox,
  Badge,
  type Field,
} from './control-ui';
type Client = {
  id: string;
  name: string;
  scopes: string[];
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};
type Agency = {
  id: string;
  name: string;
  type: string;
  contactName: string;
  email: string;
  phone: string;
  country: string;
  address: string;
  licenseNumber: string;
  taxNumber: string;
  commissionBps: number;
  paymentTerms: string;
  apiEnabled: boolean;
  status: string;
  version: number;
  inventory: { propertyId: string; property: { title: string } }[];
  clients: Client[];
};
const fields: Field[] = [
  { key: 'name', label: 'Agency name' },
  {
    key: 'type',
    label: 'Agency type',
    options: ['TRAVEL_AGENCY', 'INDEPENDENT', 'CORPORATE', 'API_PARTNER'].map((value) => ({
      value,
      label: value.replaceAll('_', ' '),
    })),
  },
  { key: 'contactName', label: 'Contact name' },
  { key: 'email', label: 'Contact email', type: 'email' },
  { key: 'phone', label: 'Phone', required: false },
  { key: 'country', label: 'Country' },
  { key: 'licenseNumber', label: 'License number', required: false },
  { key: 'taxNumber', label: 'Tax number', required: false },
  { key: 'commission', label: 'Commission (%)', type: 'number', min: 0, max: 50 },
  { key: 'address', label: 'Registered address', type: 'textarea', required: false },
  { key: 'paymentTerms', label: 'Payment terms', type: 'textarea', required: false },
];
export function AdminAgencies() {
  const [rows, setRows] = useState<Agency[]>([]),
    [properties, setProperties] = useState<Property[]>([]),
    [search, setSearch] = useState(''),
    [editing, setEditing] = useState<Agency | null | undefined>(),
    [values, setValues] = useState<Record<string, string>>({}),
    [ids, setIds] = useState<string[]>([]),
    [apiEnabled, setApiEnabled] = useState(false),
    [error, setError] = useState(''),
    [formError, setFormError] = useState(''),
    [busy, setBusy] = useState(false),
    [credentials, setCredentials] = useState<Agency | null>(null),
    [secret, setSecret] = useState(''),
    [credentialName, setCredentialName] = useState(''),
    [expiry, setExpiry] = useState('');
  async function load() {
    try {
      setRows(await api('/admin/agents'));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function open(a: Agency | null) {
    setEditing(a);
    setFormError('');
    setValues(
      a
        ? {
            ...Object.fromEntries(
              fields.map((f) => [f.key, String(a[f.key as keyof Agency] ?? '')]),
            ),
            commission: String(a.commissionBps / 100),
          }
        : { type: 'TRAVEL_AGENCY', country: 'United Arab Emirates', commission: '0' },
    );
    setIds(a?.inventory.map((p) => p.propertyId) || []);
    setApiEnabled(a?.apiEnabled || false);
    try {
      setProperties(await api('/admin/properties'));
    } catch (e) {
      setFormError((e as Error).message);
    }
  }
  async function status(a: Agency, status: string) {
    const reason = window.prompt(
      `${status === 'APPROVED' ? 'Approve' : 'Update'} ${a.name}: enter a review note`,
    );
    if (!reason) return;
    setBusy(true);
    try {
      await api(`/admin/agents/${a.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, version: a.version, reason }),
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <ControlHeading
        title="Agents & agencies"
        description="Onboard partners, verify their business, and control inventory access."
        action="Add agency"
        onAction={() => void open(null)}
      />
      <ErrorNotice error={error} />
      <SearchBox value={search} onChange={setSearch} placeholder="Search agencies" />
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Agency</th>
              <th>Contact</th>
              <th>Inventory / commission</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((a) => `${a.name} ${a.email}`.toLowerCase().includes(search.toLowerCase()))
              .map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.name}</strong>
                    <small>
                      {a.type.replaceAll('_', ' ')} · {a.country}
                    </small>
                  </td>
                  <td>
                    {a.contactName}
                    <small>{a.email}</small>
                  </td>
                  <td>
                    {a.inventory.length} properties
                    <small>{a.commissionBps / 100}% commission</small>
                  </td>
                  <td>
                    <Badge value={a.status} />
                  </td>
                  <td>
                    <div className="control-actions">
                      <button className="text-button" onClick={() => void open(a)}>
                        Edit agency
                      </button>
                      <button
                        disabled={busy}
                        className="text-button"
                        onClick={() =>
                          void status(a, a.status === 'APPROVED' ? 'SUSPENDED' : 'APPROVED')
                        }
                      >
                        {a.status === 'APPROVED' ? 'Suspend' : 'Approve agency'}
                      </button>
                      <button
                        className="text-button"
                        onClick={() => {
                          setCredentials(a);
                          setSecret('');
                          setFormError('');
                        }}
                      >
                        API credentials
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {!rows.length && <Empty>No agencies yet. Add a partner to begin onboarding.</Empty>}
      </div>
      {editing !== undefined && (
        <Modal title={editing ? 'Edit agency' : 'Add agency'} onClose={() => setEditing(undefined)}>
          <SaveForm
            busy={busy}
            error={formError}
            label="Save agency"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                const payload = {
                  ...Object.fromEntries(
                    fields
                      .filter((f) => f.key !== 'commission')
                      .map((f) => [f.key, values[f.key] || '']),
                  ),
                  commissionBps: Math.round(Number(values.commission) * 100),
                  propertyIds: ids,
                  apiEnabled,
                  ...(editing ? { version: editing.version } : {}),
                };
                await api(`/admin/agents${editing ? '/' + editing.id : ''}`, {
                  method: editing ? 'PATCH' : 'POST',
                  body: JSON.stringify(payload),
                });
                setEditing(undefined);
                await load();
              } catch (e) {
                setFormError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Fields fields={fields} values={values} setValues={setValues} />
            <label className="check-label">
              <input
                type="checkbox"
                checked={apiEnabled}
                onChange={(e) => setApiEnabled(e.target.checked)}
              />
              Enable agency API access after approval
            </label>
            <fieldset className="inventory-picker">
              <legend>Assigned property inventory</legend>
              <p>Only these published properties are visible through this agency’s API.</p>
              {properties.map((p) => (
                <label className="check-label" key={p.id}>
                  <input
                    type="checkbox"
                    checked={ids.includes(p.id)}
                    onChange={(e) =>
                      setIds(e.target.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id))
                    }
                  />
                  {p.title} · {p.city}
                </label>
              ))}
            </fieldset>
          </SaveForm>
        </Modal>
      )}
      {credentials && (
        <Modal
          title="Agency API credentials"
          onClose={() => {
            setCredentials(null);
            setSecret('');
          }}
        >
          <p>{credentials.name} · Scoped, expiring credentials. Secrets are shown once.</p>
          {credentials.clients.map((c) => (
            <div className="control-record" key={c.id}>
              <strong>{c.name}</strong>
              <small>
                Expires {c.expiresAt.slice(0, 10)} · {c.revokedAt ? 'Revoked' : c.scopes.join(', ')}
              </small>
              {!c.revokedAt && (
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await api(`/admin/api-clients/${c.id}/revoke`, { method: 'POST' });
                      setCredentials({
                        ...credentials,
                        clients: credentials.clients.map((x) =>
                          x.id === c.id ? { ...x, revokedAt: new Date().toISOString() } : x,
                        ),
                      });
                      await load();
                    } catch (e) {
                      setFormError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Revoke credential
                </button>
              )}
            </div>
          ))}
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                const c = await api<Client & { secret: string }>(
                  `/admin/agents/${credentials.id}/api-clients`,
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      name: credentialName,
                      scopes: ['properties:read', 'availability:read'],
                      expiresAt: new Date(expiry + 'T23:59:59Z').toISOString(),
                    }),
                  },
                );
                setSecret(c.secret);
                setCredentials({ ...credentials, clients: [...credentials.clients, c] });
                await load();
                setFormError('');
              } catch (e) {
                setFormError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Credential name
              <input
                required
                minLength={3}
                value={credentialName}
                onChange={(e) => setCredentialName(e.target.value)}
              />
            </label>
            <label>
              Expiry date
              <input
                required
                type="date"
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
              />
            </label>
            <p className="page-subtitle">
              Supported scopes: properties:read and availability:read. Maximum 60 requests per
              minute per credential.
            </p>
            <ErrorNotice error={formError} />
            <button className="button" disabled={busy}>
              Issue credential
            </button>
          </form>
          {secret && (
            <div className="notice">
              <strong>Save this secret now</strong>
              <p>It cannot be retrieved after closing this window.</p>
              <textarea aria-label="One-time API secret" readOnly value={secret} />
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
