'use client';
import { useEffect, useState } from 'react';
import { api, money } from '@/lib/client';
type Row = {
  id: string;
  bookingId?: string;
  amount?: number;
  currency?: string;
  state: string;
  type?: string;
  attempts?: number;
  error?: string;
  nextRunAt?: string;
  booking?: { payoutPaused: boolean; payoutPauseReason: string | null };
};
export function AdminFinance({ kind }: { kind: 'Payments' | 'Payouts' | 'Operations' }) {
  const [rows, setRows] = useState<Row[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    try {
      setRows(
        await api(
          `/admin/${kind === 'Payments' ? 'payments' : kind === 'Payouts' ? 'payouts' : 'jobs'}`,
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, [kind]);
  async function action(path: string, body?: unknown) {
    setBusy(true);
    setError('');
    try {
      await api(path, { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) });
      setNotice('Request saved. Background workers will process eligible financial actions.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h2 className="section-title">
        {kind === 'Operations' ? 'Background operations.' : `${kind} & reconciliation.`}
      </h2>
      <p className="page-subtitle">
        {kind === 'Operations'
          ? 'Inspect pending jobs and request retries. Completed and in-flight jobs cannot be restarted manually.'
          : 'Financial state comes from verified provider processing. Retries retain stable operation keys.'}
      </p>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      <button className="button button-outline" disabled={busy} onClick={() => void load()}>
        Refresh records
      </button>
      <div className="panel table-wrap">
        {!rows.length ? (
          <p className="page-subtitle">No records yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Reference</th>
                {kind === 'Operations' ? (
                  <>
                    <th>Type</th>
                    <th>Attempts / next run</th>
                  </>
                ) : (
                  <th>Amount</th>
                )}
                <th>State</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.id.slice(0, 12)}
                    {r.bookingId && <small>Booking {r.bookingId.slice(0, 8)}</small>}
                  </td>
                  {kind === 'Operations' ? (
                    <>
                      <td>{r.type}</td>
                      <td>
                        {r.attempts}
                        {r.nextRunAt && <small>{new Date(r.nextRunAt).toLocaleString()}</small>}
                      </td>
                    </>
                  ) : (
                    <td>{money(r.amount || 0, r.currency || 'AED')}</td>
                  )}
                  <td>
                    <span className="badge">{r.booking?.payoutPaused ? 'ON HOLD' : r.state}</span>
                    {r.error && <small>{r.error}</small>}
                    {r.booking?.payoutPauseReason && <small>{r.booking.payoutPauseReason}</small>}
                  </td>
                  <td>
                    <div className="table-actions">
                      {kind === 'Operations' && r.state === 'PENDING' && (
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => void action(`/admin/jobs/${r.id}/retry`)}
                        >
                          Retry now
                        </button>
                      )}
                      {kind === 'Payments' && (
                        <>
                          <button
                            className="text-button"
                            disabled={busy}
                            onClick={() => void action(`/admin/payments/${r.id}/reconcile`)}
                          >
                            Recheck provider
                          </button>
                          {r.state === 'CAPTURED' && (
                            <button
                              className="text-button"
                              disabled={busy}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    'Cancel the associated reservation and request a full refund?',
                                  )
                                )
                                  void action(`/admin/bookings/${r.bookingId}/refund`);
                              }}
                            >
                              Cancel & refund
                            </button>
                          )}
                        </>
                      )}
                      {kind === 'Payouts' && ['HELD', 'PROCESSING'].includes(r.state) && (
                        <>
                          <button
                            className="text-button"
                            disabled={busy || r.booking?.payoutPaused}
                            onClick={() => void action(`/admin/payouts/${r.id}/retry`)}
                          >
                            Request retry
                          </button>
                          {r.state === 'HELD' && (
                            <button
                              className="text-button"
                              disabled={busy}
                              onClick={() => {
                                const reason = window.prompt(
                                  r.booking?.payoutPaused
                                    ? 'Reason for releasing the payout hold:'
                                    : 'Reason for holding the payout:',
                                );
                                if (reason)
                                  void action(`/admin/bookings/${r.bookingId}/payout-hold`, {
                                    paused: !r.booking?.payoutPaused,
                                    reason,
                                  });
                              }}
                            >
                              {r.booking?.payoutPaused ? 'Release hold' : 'Hold payout'}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
