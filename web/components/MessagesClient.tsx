'use client';

import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../lib/api';
import { useMe } from '../lib/useMe';

type Conversation = {
  id: string;
  jobId: string;
  jobTitle: string | null;
  withName: string | null;
  lastMessage: string | null;
  lastAt: string | null;
  unread: number;
};
type Message = { id: string; mine: boolean; body: string; warning: boolean; createdAt: string };

function clock(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

export default function MessagesClient() {
  const { me, loading: authLoading } = useMe();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const selected = conversations.find((conversation) => conversation.id === selectedId);

  const refreshConversations = useCallback(async () => {
    try {
      const rows = await api<Conversation[]>('/conversations');
      setConversations(rows);
      setSelectedId((current) => {
        if (current && rows.some((row) => row.id === current)) return current;
        const requested = typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('conversation') ?? '';
        return (requested && rows.some((row) => row.id === requested) ? requested : rows[0]?.id) ?? '';
      });
      setError('');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || !me) { if (!authLoading) setLoading(false); return; }
    void refreshConversations();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshConversations();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [authLoading, me, refreshConversations]);

  const refreshMessages = useCallback(async (conversationId: string) => {
    const rows = await api<Message[]>(`/conversations/${conversationId}/messages?limit=100`);
    setMessages(rows);
  }, []);

  useEffect(() => {
    if (!me || !selectedId) { setMessages([]); return; }
    let current = true;
    const load = async () => {
      try {
        const rows = await api<Message[]>(`/conversations/${selectedId}/messages?limit=100`);
        if (current) { setMessages(rows); setError(''); }
      } catch (e) {
        if (current) setError(errorText(e));
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 8_000);
    return () => { current = false; window.clearInterval(timer); };
  }, [me, selectedId]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages]);

  function chooseConversation(id: string) {
    setSelectedId(id);
    const url = new URL(window.location.href);
    url.searchParams.set('conversation', id);
    window.history.replaceState({}, '', url);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !selectedId || sending) return;
    setSending(true);
    setError('');
    try {
      await api(`/conversations/${selectedId}/messages`, { method: 'POST', json: { body } });
      setDraft('');
      await Promise.all([refreshMessages(selectedId), refreshConversations()]);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  }

  if (authLoading) return <main className="messages-page"><section className="chat-shell"><p className="chat-empty">Loading your messages…</p></section></main>;
  if (!me) return <main className="messages-page"><section className="chat-welcome"><span className="chat-welcome-icon">✉</span><h2>Sign in to view messages</h2><p>Your Doogle conversations will be waiting here.</p><Link className="btn bp" href="/login">Log in</Link></section></main>;

  return (
    <main className="messages-page">
      <header className="messages-heading"><div><span className="messages-kicker">Doogle conversations</span><h1>Messages <span>in motion.</span></h1><p>Talk about the task, agree on details and keep your conversation in one place.</p></div><div className="messages-secure"><span aria-hidden="true">⬡</span> Private to conversation members</div></header>
      {error && <div className="message-error" role="alert">{error}</div>}
      <section className="chat-shell" aria-label="Messages">
        <aside className="conversation-list">
          <div className="conversation-list-head"><b>Conversations</b><span>{conversations.length}</span></div>
          {loading ? <p className="chat-empty">Loading conversations…</p> : conversations.length === 0 ? <p className="chat-empty">No conversations yet. A job poster can start a chat from an application they received.</p> : conversations.map((conversation) => (
            <button key={conversation.id} className={`conversation-option${selectedId === conversation.id ? ' selected' : ''}`} type="button" onClick={() => chooseConversation(conversation.id)}>
              <span className="conversation-avatar" aria-hidden="true">{(conversation.withName || 'D').slice(0, 1).toUpperCase()}</span>
              <span className="conversation-summary"><b>{conversation.withName || 'Doogle member'}</b><small>{conversation.jobTitle || 'Job conversation'}</small><span>{conversation.lastMessage || 'Start the conversation'}</span></span>
              {Number(conversation.unread) > 0 && <i className="conversation-unread">{conversation.unread}</i>}
            </button>
          ))}
        </aside>
        <div className="chat-main">
          {selected ? <>
            <header className="chat-header"><span className="conversation-avatar">{(selected.withName || 'D').slice(0, 1).toUpperCase()}</span><span><b>{selected.withName || 'Doogle member'}</b><small>About: {selected.jobTitle || 'Job conversation'}</small></span><span className="chat-live"><i /> Private thread</span></header>
            <div className="chat-feed" aria-live="polite">
              <div className="chat-date">Messages about this job stay private to the participants.</div>
              {messages.length === 0 ? <p className="chat-empty">No messages yet. Say hello and discuss the details of the work.</p> : messages.map((message) => (
                <article key={message.id} className={`chat-bubble${message.mine ? ' mine' : ''}`}>
                  {!message.mine && <b>{selected.withName || 'Doogle member'}</b>}
                  <p>{message.body}</p>
                  {message.warning && <small className="chat-warning">Safety reminder: be careful with payment or requests to share sensitive details.</small>}
                  <time>{clock(message.createdAt)}</time>
                </article>
              ))}
              <div ref={bottomRef} />
            </div>
            <form className="chat-composer" onSubmit={send}>
              <label className="sr-only" htmlFor="message-draft">Write a message</label>
              <textarea id="message-draft" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2000} rows={2} placeholder="Write a message…" disabled={sending} />
              <div className="composer-foot"><small>{draft.length}/2000 · Keep personal and payment details safe.</small><button className="btn bp" type="submit" disabled={!draft.trim() || sending}>{sending ? 'Sending…' : 'Send message'} <span aria-hidden="true">↗</span></button></div>
            </form>
          </> : <div className="chat-welcome"><span className="chat-welcome-icon">✉</span><h2>Your conversations</h2><p>Pick a chat to continue, or wait for a poster to start a conversation about your application.</p><div className="safety-note">Doogle conversations are limited to people connected through a real job application.</div></div>}
        </div>
      </section>
    </main>
  );
}
