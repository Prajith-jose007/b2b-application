'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';

type Cleaner = { id: string; name: string; role: string; whatsappNumber?: string | null };
type CleaningTask = { id: string; property: { title: string }; assignedTo?: { id: string; name: string } | null };
type Attachment = { id: string; originalName: string; mimeType: string };
type ChatMessage = { id: string; direction: string; body: string; status: string; providerError?: string | null; sender?: { name: string } | null; createdAt: string; attachments: Attachment[] };
type InboxMessage = { id: string; senderPhone: string; body: string; direction: string; status: string; createdAt: string; staff?: { id: string; name: string; whatsappNumber?: string | null } | null; attachments: Attachment[] };

export function CleaningWhatsAppCRM({ staff, tasks }: { staff: Cleaner[]; tasks: CleaningTask[] }) {
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [activeTask, setActiveTask] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inbox, setInbox] = useState<InboxMessage[]>([]);
  const [inboxDrafts, setInboxDrafts] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => setNumbers(Object.fromEntries(staff.map((s) => [s.id, s.whatsappNumber || '']))), [staff]);
  async function loadInbox() {
    try { setInbox(await api<InboxMessage[]>('/admin/housekeeping-whatsapp/inbox')); }
    catch (e) { setError((e as Error).message); }
  }
  async function loadMessages(taskId: string) {
    try { setMessages(await api<ChatMessage[]>(`/admin/housekeeping/${taskId}/messages`)); }
    catch (e) { setError((e as Error).message); }
  }
  useEffect(() => {
    void loadInbox();
    const timer = window.setInterval(() => void loadInbox(), 10000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!activeTask) return;
    void loadMessages(activeTask);
    const timer = window.setInterval(() => void loadMessages(activeTask), 8000);
    return () => window.clearInterval(timer);
  }, [activeTask]);

  async function saveNumber(cleaner: Cleaner) {
    setSaving(cleaner.id); setError('');
    try {
      await api(`/admin/housekeeping-staff/${cleaner.id}/whatsapp`, { method: 'PATCH', body: JSON.stringify({ whatsappNumber: numbers[cleaner.id] || '' }) });
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(null); }
  }
  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    if (!activeTask || !draft.trim()) return;
    setSending(true); setError('');
    try {
      await api(`/admin/housekeeping/${activeTask}/messages`, { method: 'POST', body: JSON.stringify({ body: draft.trim() }) });
      setDraft(''); await loadMessages(activeTask);
    } catch (e) { setError((e as Error).message); await loadMessages(activeTask); }
    finally { setSending(false); }
  }
  async function replyToInbox(event: React.FormEvent, message: InboxMessage) {
    event.preventDefault();
    const body = inboxDrafts[message.id]?.trim();
    if (!body) return;
    setSending(true); setError('');
    try {
      await api(`/admin/housekeeping-whatsapp/inbox/${message.id}/reply`, { method: 'POST', body: JSON.stringify({ body }) });
      setInboxDrafts((drafts) => ({ ...drafts, [message.id]: '' }));
      await loadInbox();
    } catch (e) { setError((e as Error).message); await loadInbox(); }
    finally { setSending(false); }
  }
  function attachmentLink(attachment: Attachment) {
    return <a key={attachment.id} href={`/api/v1/admin/housekeeping-whatsapp/attachments/${attachment.id}/download`}>{attachment.originalName} · download</a>;
  }

  return <section className="cleaning-whatsapp-crm">
    <div className="panel">
      <h3>WhatsApp cleaning CRM</h3>
      <p>Add each cleaner’s number in international format. Messages sent here go to their WhatsApp; their replies and media return to this task conversation.</p>
      <p className="cleaning-whatsapp-setup">Connect Twilio WhatsApp on the API with <code>TWILIO_ACCOUNT_SID</code>, <code>TWILIO_AUTH_TOKEN</code>, <code>TWILIO_WHATSAPP_FROM</code>, and the exact public callback URL in <code>TWILIO_CLEANING_WEBHOOK_URL</code>. Set an approved one-variable template in <code>TWILIO_CLEANING_CONTENT_SID</code> to let the system start chats outside WhatsApp’s reply window. Production media also requires private S3 storage and the configured malware scanner.</p>
      {error && <div className="error-notice" role="alert">{error}</div>}
      <div className="cleaning-whatsapp-staff">{staff.map((cleaner) => <div className="cleaning-whatsapp-staff-row" key={cleaner.id}>
        <strong>{cleaner.name}</strong><span>{cleaner.role}</span>
        <input aria-label={`${cleaner.name} WhatsApp number`} value={numbers[cleaner.id] || ''} onChange={(e) => setNumbers((rows) => ({ ...rows, [cleaner.id]: e.target.value }))} placeholder="+2547…" />
        <button className="button secondary" disabled={saving === cleaner.id} onClick={() => void saveNumber(cleaner)}>{saving === cleaner.id ? 'Saving…' : 'Save number'}</button>
      </div>)}</div>
    </div>

    <div className="panel cleaning-whatsapp-inbox">
      <div className="control-heading"><div><h3>Unmatched WhatsApp messages</h3><p>Messages are listed here when the sender has no active cleaning task or is not linked to a cleaner number.</p></div><button className="button secondary" onClick={() => void loadInbox()}>Refresh</button></div>
      {inbox.length ? inbox.map((message) => <article className="cleaning-whatsapp-inbox-item" key={message.id}>
        <strong>{message.direction === 'OUTBOUND' ? 'ROAM system' : message.staff?.name || message.senderPhone}</strong><time>{new Date(message.createdAt).toLocaleString()} · {message.status}</time>
        <p>{message.body || 'Attachment received'}</p><div className="cleaning-whatsapp-attachments">{message.attachments.map(attachmentLink)}</div>
        {message.direction === 'INBOUND' && <form className="cleaning-whatsapp-compose" onSubmit={(event) => void replyToInbox(event, message)}><textarea aria-label="Reply to unmatched cleaner" value={inboxDrafts[message.id] || ''} onChange={(e) => setInboxDrafts((drafts) => ({ ...drafts, [message.id]: e.target.value }))} maxLength={1600} rows={2} placeholder="Reply to this cleaner…" /><button className="button secondary" disabled={sending || !inboxDrafts[message.id]?.trim()}>Reply on WhatsApp</button></form>}
      </article>) : <p className="page-subtitle">No unmatched messages.</p>}
    </div>

    <div className="panel table-wrap">
      <h3>Cleaner conversations</h3>
      {tasks.length ? <table><thead><tr><th>Cleaning task</th><th>Cleaner</th><th>Conversation</th></tr></thead><tbody>{tasks.filter((task) => task.assignedTo).map((task) => <tr key={task.id}>
        <td>{task.property.title}</td><td>{task.assignedTo?.name}</td><td><button className="button secondary" onClick={() => setActiveTask((id) => id === task.id ? null : task.id)}>{activeTask === task.id ? 'Close chat' : 'Open WhatsApp chat'}</button></td>
      </tr>)}</tbody></table> : <p className="page-subtitle">Assign a cleaner to a task to start a WhatsApp conversation.</p>}
      {activeTask && <div className="cleaning-whatsapp-chat">
        <div className="control-heading"><div><h4>{tasks.find((task) => task.id === activeTask)?.property.title}</h4><p>Messages refresh automatically while this chat is open.</p></div><button className="button secondary" onClick={() => void loadMessages(activeTask)}>Refresh</button></div>
        <div className="cleaning-whatsapp-messages">{messages.map((message) => <article className={`cleaning-whatsapp-message ${message.direction.toLowerCase()}`} key={message.id}>
          <div className="cleaning-whatsapp-message-meta"><strong>{message.direction === 'INBOUND' ? message.sender?.name || 'Cleaner' : 'ROAM system'}</strong><time>{new Date(message.createdAt).toLocaleString()}</time><span>{message.status}</span></div>
          {message.body && <p>{message.body}</p>}
          {message.providerError && <p className="cleaning-whatsapp-failure">{message.providerError}</p>}
          <div className="cleaning-whatsapp-attachments">{message.attachments.map(attachmentLink)}</div>
        </article>)}{!messages.length && <p className="page-subtitle">No messages yet. Send a WhatsApp message to start this conversation.</p>}</div>
        <form className="cleaning-whatsapp-compose" onSubmit={sendMessage}><textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1600} rows={3} placeholder="Write to the cleaner…" /><button className="button" disabled={sending || !draft.trim()}>{sending ? 'Sending…' : 'Send WhatsApp'}</button></form>
      </div>}
    </div>
  </section>;
}
