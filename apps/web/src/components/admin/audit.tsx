'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { ControlHeading, ErrorNotice, Empty, SearchBox } from './control-ui';
type Log = {
  id: string;
  actorId: string;
  resourceId: string;
  action: string;
  createdAt: string;
  detail: unknown;
};
export function AdminAudit() {
  const [rows, setRows] = useState<Log[]>([]),
    [search, setSearch] = useState(''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [cursor, setCursor] = useState<string | null>(null),
    [active, setActive] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function load(more = false) {
    setBusy(true);
    try {
      const filters = more
        ? active
        : new URLSearchParams(
            Object.fromEntries(Object.entries({ search, from, to }).filter(([, v]) => v)),
          ).toString();
      const r = await api.page<Log>(
        '/admin/audit-logs?' + filters + (more && cursor ? '&cursor=' + cursor : ''),
      );
      setRows((old) => (more ? [...old, ...r.data] : r.data));
      setCursor(r.page.nextCursor);
      if (!more) setActive(filters);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <>
      <ControlHeading
        title="Audit trail"
        description="Search immutable records of administrative and financial actions."
      />
      <form
        className="control-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <SearchBox value={search} onChange={setSearch} placeholder="Search action or resource" />
        <label>
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          Through
          <input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button className="button" disabled={busy}>
          Search audit log
        </button>
      </form>
      <ErrorNotice error={error} />
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Action</th>
              <th>Actor / resource</th>
              <th>Recorded detail</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.createdAt).toLocaleString()}</td>
                <td>
                  <strong>{r.action.replaceAll('_', ' ')}</strong>
                </td>
                <td>
                  <small>Actor: {r.actorId}</small>
                  <small>Resource: {r.resourceId}</small>
                </td>
                <td>
                  {r.detail != null && (
                    <details>
                      <summary>View detail</summary>
                      <pre className="audit-detail">{JSON.stringify(r.detail, null, 2)}</pre>
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty>No audit records match these filters.</Empty>}
      </div>
      {cursor && (
        <button className="button secondary" disabled={busy} onClick={() => void load(true)}>
          Load more audit records
        </button>
      )}
    </>
  );
}
