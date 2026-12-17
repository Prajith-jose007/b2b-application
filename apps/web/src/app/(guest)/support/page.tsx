'use client';
import { useState, useEffect, type FormEvent } from 'react';
import { api } from '@/lib/client';
import { Protected } from '@/components/protected';
type Ticket = {
  id: string;
  subject: string;
  body: string;
  state: string;
  response: string | null;
  createdAt: string;
};
export default function Support() {
  return (
    <Protected>
      <Tickets />
    </Protected>
  );
}
function Tickets() {
  const [tickets, setTickets] = useState<Ticket[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function load() {
    try {
      setTickets(await api('/support/tickets'));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    try {
      await api('/support/tickets', {
        method: 'POST',
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      form.reset();
      await load();
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page-container" style={{ maxWidth: 850 }}>
      <div className="eyebrow">WE’RE HERE TO HELP</div>
      <h1 className="page-title">A hand along the way.</h1>
      <p className="page-subtitle">
        Tell us about an account question, a stay, or a dispute. Your request is visible only to you
        and the support team.
      </p>
      <form className="panel form-stack" onSubmit={submit}>
        <label>
          Subject
          <input name="subject" minLength={5} maxLength={150} required />
        </label>
        <label>
          How can we help?
          <textarea name="body" minLength={20} maxLength={5000} required />
        </label>
        <button className="button" disabled={busy}>
          Send support request
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
      {tickets.map((t) => (
        <article className="panel" key={t.id}>
          <span className="badge">{t.state.replaceAll('_', ' ')}</span>
          <h2 style={{ marginTop: 15 }}>{t.subject}</h2>
          <p className="page-subtitle">{t.body}</p>
          {t.response && (
            <div className="notice">
              <strong>From the Roam team</strong>
              <p style={{ margin: '8px 0 0' }}>{t.response}</p>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
