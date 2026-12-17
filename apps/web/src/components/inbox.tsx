'use client';
import { io } from 'socket.io-client';
import { useState, useEffect, useRef, useMemo } from 'react';
import type { Conversation, Message } from '@rental/types';
import { useSession } from '@/components/session';
import { api } from '@/lib/client';
import { EmptyState } from '@rental/ui';
import { ArrowLeft, Search, Send, X, CalendarDays, Users, MapPin, MessageCircle } from 'lucide-react';

function renderMessageBody(body: string) {
  return body.split(/(https?:\/\/[^\s]+)/g).map((part, index) => {
    if (!/^https?:\/\//.test(part)) return part;
    try {
      const url = new URL(part);
      return <a key={`${index}:${part}`} href={url.href} target="_blank" rel="noreferrer">{part}</a>;
    } catch { return part; }
  });
}

function initials(name: string) { return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase(); }
function dateLabel(value: string) {
  return new Date(value).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}
function Avatar({ name, photo, className = '' }: { name: string; photo?: string | null; className?: string }) {
  return photo ? <img className={`inbox-avatar ${className}`} src={photo} alt="" /> : <span className={`inbox-avatar inbox-avatar-fallback ${className}`}>{initials(name)}</span>;
}

export function Inbox({ initialConversationId }: { initialConversationId?: string }) {
  const { user } = useSession();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [showDetails, setShowDetails] = useState(true);
  const end = useRef<HTMLDivElement>(null);
  const current = conversations.find((c) => c.id === selected);
  const isAdmin = user?.role === 'ADMIN';
  const otherPerson = (conversation: Conversation) => isAdmin || user?.role === 'HOST' ? conversation.booking.guest : conversation.booking.host;
  const lastMessage = (conversation: Conversation) => conversation.messages?.[0];
  const seenKey = `roam-message-seen:${user?.id ?? 'anonymous'}`;
  const seen = useMemo(() => {
    if (typeof window === 'undefined') return {} as Record<string, string>;
    try { return JSON.parse(localStorage.getItem(seenKey) || '{}') as Record<string, string>; } catch { return {}; }
  }, [seenKey, selected, conversations]);
  const unread = (conversation: Conversation) => {
    const last = lastMessage(conversation);
    return Boolean(last && last.senderId !== user?.id && (!seen[conversation.id] || new Date(last.createdAt) > new Date(seen[conversation.id])));
  };

  useEffect(() => {
    let live = true;
    async function fetchConversations() {
      try {
        const result = await api<Conversation[]>('/conversations');
        if (!live) return;
        setConversations(result);
        setSelected((existing) => initialConversationId && result.some((item) => item.id === initialConversationId)
          ? initialConversationId
          : existing && result.some((item) => item.id === existing) ? existing : result[0]?.id ?? null);
      } catch (e) { if (live) setError((e as Error).message); }
      finally { if (live) setLoading(false); }
    }
    void fetchConversations();
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    setMessages([]);
    async function fetchMessages() {
      try {
        const items = await api<Message[]>(`/conversations/${selected}/messages`);
        if (!live) return;
        setMessages(items);
        const latest = items.at(-1);
        if (latest) {
          try {
            const seenTimes = JSON.parse(localStorage.getItem(seenKey) || '{}') as Record<string, string>;
            seenTimes[selected!] = latest.createdAt;
            localStorage.setItem(seenKey, JSON.stringify(seenTimes));
          } catch { /* Local read state is optional. */ }
        }
      } catch (e) { if (live) setError((e as Error).message); }
    }
    void fetchMessages();
    const socket = io('/messages', { path: '/api/socket.io', addTrailingSlash: false, withCredentials: true });
    socket.on('connect', () => socket.emit('conversation.join', selected));
    socket.on('message.created', () => void fetchMessages());
    const timer = setInterval(() => void fetchMessages(), 5000);
    return () => { socket.disconnect(); live = false; clearInterval(timer); };
  }, [selected, seenKey]);

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length]);

  async function send() {
    if (!body.trim() || !selected) return;
    setBusy(true); setError('');
    try {
      const message = await api<Message>(`/conversations/${selected}/messages`, {
        method: 'POST', body: JSON.stringify({ body, clientMessageId: crypto.randomUUID() }),
      });
      setMessages((items) => [...items, message]);
      setConversations((items) => items.map((item) => item.id === selected ? { ...item, messages: [message] } : item));
      setBody('');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const visibleConversations = conversations.filter((conversation) => {
    const person = otherPerson(conversation);
    const text = `${person.name} ${conversation.booking.property.title} ${conversation.booking.property.city}`.toLowerCase();
    return text.includes(query.toLowerCase()) && (filter === 'all' || unread(conversation));
  });

  if (loading) return <div className="inbox-loading"><span className="skeleton" /></div>;
  if (!conversations.length) return <div className="messages-empty"><EmptyState title="No messages yet"><p>Messages about your reservations will appear here.</p></EmptyState></div>;

  return (
    <section className={`messages-shell ${showDetails ? 'show-reservation' : ''}`} aria-label="Messages">
      <aside className={`messages-inbox ${selected ? 'has-selection' : ''}`}>
        <header className="messages-inbox-header">
          <div className="messages-title-row"><h1>Messages</h1><button className="messages-icon-button" aria-label="Search conversations" onClick={() => document.getElementById('messages-search')?.focus()}><Search size={20} /></button></div>
          <label className="messages-search"><Search size={17} /><input id="messages-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search messages" /></label>
          <div className="messages-filters"><button className={filter === 'all' ? 'selected' : ''} onClick={() => setFilter('all')}>All</button><button className={filter === 'unread' ? 'selected' : ''} onClick={() => setFilter('unread')}>Unread{conversations.some(unread) && <i />}</button></div>
        </header>
        <div className="messages-conversation-list">
          {visibleConversations.length ? visibleConversations.map((conversation) => {
            const person = otherPerson(conversation), last = lastMessage(conversation), hasUnread = unread(conversation);
            return <button key={conversation.id} className={`messages-conversation ${selected === conversation.id ? 'active' : ''}`} onClick={() => setSelected(conversation.id)}>
              <Avatar name={person.name} photo={person.profilePhotoUrl} />
              <span className="messages-conversation-copy"><span className="messages-conversation-meta"><span>{dateLabel(conversation.booking.checkIn)} · {conversation.booking.property.title}</span><time>{last ? new Date(last.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}</time></span><strong>{person.name}</strong><span className="messages-preview">{last?.senderId === user?.id ? 'You: ' : ''}{last?.body ?? 'Start the conversation'}{hasUnread && <i />}</span></span>
            </button>;
          }) : <p className="messages-no-results">{filter === 'unread' ? 'No unread messages.' : 'No conversations match your search.'}</p>}
        </div>
      </aside>

      {current ? <main className={`messages-thread ${selected ? 'thread-visible' : ''}`}>
        <header className="messages-thread-header"><button className="messages-back-button" onClick={() => setSelected(null)} aria-label="Back to messages"><ArrowLeft size={20} /></button><Avatar name={otherPerson(current).name} photo={otherPerson(current).profilePhotoUrl} /><div><strong>{otherPerson(current).name}</strong><span>{current.booking.property.title}</span></div><button className="messages-icon-button messages-details-toggle" onClick={() => setShowDetails((value) => !value)} aria-label={showDetails ? 'Hide reservation details' : 'Show reservation details'}><MessageCircle size={20} /></button></header>
        <div className="messages-thread-property"><img src={current.booking.property.images?.[0] || '/placeholder-property.svg'} alt="" /><div><strong>{current.booking.property.title}</strong><span><MapPin size={14} /> {current.booking.property.city}, {current.booking.property.country}</span></div></div>
        <div className="messages-thread-body">
          {messages.map((message) => <div key={message.id} className={`message-row ${message.senderId === user?.id ? 'outgoing' : ''}`}>
            {message.senderId !== user?.id && <Avatar name={message.sender.name} />}
            <div className="message-content"><span className="message-sender-label">{message.senderId === user?.id ? 'You' : message.sender.name} · {new Date(message.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span><div className="chat-message-bubble">{renderMessageBody(message.body)}</div></div>
          </div>)}
          {!messages.length && <div className="messages-first-note">Say hello, ask a question, or share your arrival plans.</div>}
          <div ref={end} />
        </div>
        <form className="messages-composer" onSubmit={(event) => { event.preventDefault(); void send(); }}><textarea aria-label="Your message" placeholder="Write a message…" value={body} maxLength={4000} onChange={(event) => setBody(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }} /><div className="messages-composer-footer"><span>Press Enter to send · Shift + Enter for a new line</span><button disabled={busy || !body.trim()} aria-label="Send message"><Send size={18} /> Send</button></div></form>
      </main> : <div className="messages-thread-placeholder"><MessageCircle size={34} /><h2>Select a conversation</h2><p>Choose a guest or host to view the messages.</p></div>}

      {current && showDetails && <aside className="messages-reservation">
        <header><h2>Reservation</h2><button className="messages-icon-button messages-details-close" onClick={() => setShowDetails(false)} aria-label="Close reservation details"><X size={20} /></button></header>
        <div className="reservation-person"><Avatar name={otherPerson(current).name} photo={otherPerson(current).profilePhotoUrl} className="large" /><h3>{otherPerson(current).name}</h3><p>{current.booking.property.title}</p></div>
        <div className="reservation-card"><div className="reservation-dates"><div><strong>Check-in</strong><span>{dateLabel(current.booking.checkIn)}</span><small>2:00 PM</small></div><div><strong>Checkout</strong><span>{dateLabel(current.booking.checkOut)}</span><small>10:00 AM</small></div></div><div className="reservation-fact"><Users size={19} /><div><strong>Guests</strong><span>{current.booking.guests} {current.booking.guests === 1 ? 'guest' : 'guests'}</span></div></div><div className="reservation-fact"><CalendarDays size={19} /><div><strong>Reservation status</strong><span>{current.booking.state.replaceAll('_', ' ').toLowerCase()}</span></div></div></div>
        <div className="reservation-card reservation-property"><img src={current.booking.property.images?.[0] || '/placeholder-property.svg'} alt="" /><div><strong>{current.booking.property.title}</strong><span><MapPin size={14} />{current.booking.property.city}, {current.booking.property.country}</span></div></div>
      </aside>}
    </section>
  );
}
