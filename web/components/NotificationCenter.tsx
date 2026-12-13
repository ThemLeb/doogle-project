'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../lib/api';

type Notification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  data?: { job_id?: string; jobId?: string; conversation_id?: string };
  createdAt: string;
  readAt: string | null;
};

function timeLabel(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function iconFor(type: string) {
  if (type === 'application_accepted') return '✓';
  if (type === 'new_match') return '✳';
  if (type === 'application_received') return '♧';
  if (type === 'new_message') return '✉';
  if (type === 'security_alert') return '⬡';
  return '✦';
}

export default function NotificationCenter({ enabled }: { enabled: boolean }) {
  const [items, setItems] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const unread = items.filter((item) => !item.readAt).length;

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const rows = await api<Notification[]>('/me/notifications');
      setItems(rows);
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [enabled, refresh]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function markRead(id: string) {
    try {
      await api(`/me/notifications/${id}/read`, { method: 'POST', json: {} });
      setItems((current) => current.map((item) => item.id === id ? { ...item, readAt: new Date().toISOString() } : item));
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function openNotification(item: Notification) {
    if (!item.readAt) await markRead(item.id);
    setOpen(false);
    if (item.type === 'new_match') {
      const jobId = item.data?.job_id ?? item.data?.jobId;
      window.location.href = jobId ? `/jobs/${encodeURIComponent(jobId)}` : '/jobs';
    } else if (item.type === 'new_message') {
      const conversationId = item.data?.conversation_id;
      window.location.href = conversationId ? `/messages?conversation=${encodeURIComponent(conversationId)}` : '/messages';
    } else if (['application_accepted', 'application_shortlisted', 'application_declined', 'application_received'].includes(item.type)) {
      window.location.href = '/dashboard';
    }
  }

  async function markAllRead() {
    const unreadItems = items.filter((item) => !item.readAt);
    const results = await Promise.allSettled(unreadItems.map((item) => api(`/me/notifications/${item.id}/read`, { method: 'POST', json: {} })));
    const succeeded = new Set(unreadItems.filter((_, index) => results[index].status === 'fulfilled').map((item) => item.id));
    setItems((current) => current.map((item) => succeeded.has(item.id) ? { ...item, readAt: new Date().toISOString() } : item));
    setError(results.some((result) => result.status === 'rejected') ? 'Some notifications could not be marked read. Try again.' : '');
  }

  if (!enabled) return null;

  return (
    <div className="notification-center">
      <button className="notification-trigger" type="button" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((value) => !value)}>
        <span aria-hidden="true">♧</span>{unread > 0 && <span className="notification-count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && <section className="notification-popover" role="dialog" aria-label="Notifications">
        <header className="notification-head"><div><b>Notifications</b><small>{unread ? `${unread} unread` : 'You’re all caught up'}</small></div>{unread > 0 && <button className="notification-mark" type="button" onClick={() => void markAllRead()}>Mark all read</button>}</header>
        {error && <p className="notification-error" role="alert">{error}</p>}
        <div className="notification-list">
          {items.length === 0 ? <p className="notification-empty">New job matches, application updates and messages will show here.</p> : items.slice(0, 20).map((item) => (
            <button type="button" className={`notification-item${item.readAt ? '' : ' unread'}`} key={item.id} onClick={() => void openNotification(item)}>
              <span className={`notification-icon ${item.type}`} aria-hidden="true">{iconFor(item.type)}</span>
              <span className="notification-copy"><b>{item.title}</b>{item.body && <span>{item.body}</span>}<small>{timeLabel(item.createdAt)}</small></span>
              {!item.readAt && <i className="notification-dot" aria-label="Unread" />}
            </button>
          ))}
        </div>
        <footer className="notification-foot"><Link href="/dashboard" onClick={() => setOpen(false)}>Open dashboard ↗</Link><Link href="/messages" onClick={() => setOpen(false)}>Messages ↗</Link></footer>
      </section>}
    </div>
  );
}
