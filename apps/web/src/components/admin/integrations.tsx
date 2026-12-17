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
type Provider = {
  code: string;
  name: string;
  category: string;
  endpoint: string;
  configured: boolean;
  capabilities: string;
  references: { name: string; configured: boolean }[];
};
type Instance = {
  id: string;
  name: string;
  provider: string;
  environment: string;
  enabled: boolean;
  health: string;
  lastError: string | null;
  lastSuccessAt: string | null;
  version: number;
};
export function AdminIntegrations() {
  const [providers, setProviders] = useState<Provider[]>([]),
    [rows, setRows] = useState<Instance[]>([]),
    [editing, setEditing] = useState<Instance | null | undefined>(),
    [values, setValues] = useState<Record<string, string>>({}),
    [error, setError] = useState(''),
    [formError, setFormError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    try {
      const [p, i] = await Promise.all([
        api<Provider[]>('/admin/providers'),
        api<Instance[]>('/admin/integrations'),
      ]);
      setProviders(p);
      setRows(i);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function action(i: Instance, test: boolean) {
    setBusy(true);
    try {
      await api(`/admin/integrations/${i.id}/${test ? 'test' : 'activate'}`, {
        method: 'POST',
        body: JSON.stringify({ version: i.version, ...(test ? {} : { enabled: !i.enabled }) }),
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const fields: Field[] = [
    { key: 'name', label: 'Integration name' },
    {
      key: 'provider',
      label: 'Supported provider',
      options: providers.map((p) => ({ value: p.code, label: p.name })),
    },
    {
      key: 'environment',
      label: 'Environment',
      options: [
        { value: 'SANDBOX', label: 'Sandbox' },
        { value: 'PRODUCTION', label: 'Production' },
      ],
    },
  ];
  return (
    <>
      <ControlHeading
        title="API integration hub"
        description="Registered adapters, protected credential references, and live connection checks."
        action="Add integration"
        onAction={() => {
          setEditing(null);
          setValues({ provider: 'STRIPE', environment: 'SANDBOX' });
          setFormError('');
        }}
      />
      <ErrorNotice error={error} />
      <div className="provider-grid">
        {providers.map((p) => (
          <article className="panel provider-card" key={p.code}>
            <span className="eyebrow">{p.category}</span>
            <h3>{p.name}</h3>
            <p>{p.capabilities}</p>
            <code>{p.endpoint}</code>
            <ul>
              {p.references.map((r) => (
                <li key={r.name}>
                  <span className={`status-dot ${r.configured ? 'ready' : ''}`} />
                  <code>{r.name}</code>
                  <small>{r.configured ? 'Configured' : 'Missing'}</small>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <div className="panel">
        <h3>Connections</h3>
        {!rows.length && (
          <Empty>No connections registered. Choose a supported adapter to start.</Empty>
        )}
        {rows.map((i) => (
          <div className="integration-record" key={i.id}>
            <div>
              <strong>{i.name}</strong>
              <small>
                {i.provider} · {i.environment}
              </small>
              <small>
                {i.lastSuccessAt
                  ? 'Last success ' + new Date(i.lastSuccessAt).toLocaleString()
                  : 'No successful connection test'}
              </small>
            </div>
            <div>
              <Badge value={i.health} />
              <small>
                {i.enabled ? 'Validated for use' : 'Inactive'}{' '}
                {i.lastError && '· ' + i.lastError.replaceAll('_', ' ')}
              </small>
            </div>
            <div className="control-actions">
              <button className="text-button" disabled={busy} onClick={() => void action(i, true)}>
                Test connection
              </button>
              <button
                className="text-button"
                disabled={busy || (!i.enabled && i.health !== 'HEALTHY')}
                onClick={() => void action(i, false)}
              >
                {i.enabled ? 'Disable registration' : 'Mark ready'}
              </button>
              <button
                className="text-button"
                onClick={() => {
                  setEditing(i);
                  setValues({ name: i.name, provider: i.provider, environment: i.environment });
                  setFormError('');
                }}
              >
                Configure
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="notice">
        <strong>Credentials stay on the server</strong>
        <p>
          This hub uses the configured environment secret references shown above. Secret values are
          never sent to the browser. Adding a new provider protocol requires a server adapter.
          Connection tests do not replace signed-webhook verification. Registration readiness tracks
          setup; existing settlement and notification workers continue using their environment
          configuration.
        </p>
      </div>
      {editing !== undefined && (
        <Modal
          title={editing ? 'Configure integration' : 'Add integration'}
          onClose={() => setEditing(undefined)}
        >
          <SaveForm
            busy={busy}
            error={formError}
            label="Save integration"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await api(`/admin/integrations${editing ? '/' + editing.id : ''}`, {
                  method: editing ? 'PATCH' : 'POST',
                  body: JSON.stringify({
                    ...values,
                    ...(editing ? { version: editing.version } : {}),
                  }),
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
            <p className="page-subtitle">
              Credentials are configured through server secret references. Configuration changes
              require a new successful connection test.
            </p>
          </SaveForm>
        </Modal>
      )}
    </>
  );
}
