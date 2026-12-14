'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../lib/api';
import { Field, Msg } from '../../components/Ui';
import { useMe } from '../../lib/useMe';

type Ticket = { id: string; subject: string; status: string; createdAt: string };
export default function SupportPage() {
  const { me, loading } = useMe(); const [subject, setSubject] = useState(''); const [body, setBody] = useState(''); const [email, setEmail] = useState('');
  const [tickets, setTickets] = useState<Ticket[]>([]); const [error, setError] = useState(''); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => { if (!me) return; try { setTickets(await api('/me/support')); } catch (e) { setError(errorText(e)); } }, [me]);
  useEffect(() => { void refresh(); }, [refresh]);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setNote(''); setBusy(true);
    try { const r = await api('/support', { json: { subject, body, ...(!me ? { contactEmail: email } : {}) } }); setNote(`Support request sent. Reference: ${r.reference}`); setSubject(''); setBody(''); await refresh(); }
    catch (x) { setError(errorText(x)); } finally { setBusy(false); }
  }
  return <main className="wrap" style={{ display: 'grid', gap: 20 }}><header><p className="eyebrow">DOOGLE HELP</p><h1>Contact support</h1><p className="mut">Describe the issue. Never include your password, banking PIN, or verification code. You can also email <a href="mailto:support@atlastechnologygroup.co.za">support@atlastechnologygroup.co.za</a>.</p></header>
    {!loading && <section className="card" style={{ maxWidth: 720, padding: 24 }}><form onSubmit={submit} style={{ display: 'grid', gap: 14 }}><Field label="Subject" id="support-subject" value={subject} onChange={(e) => setSubject(e.target.value)} required minLength={3} maxLength={150} />{!me && <Field label="Email for a reply" id="support-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}<label className="field">What happened?<textarea value={body} onChange={(e) => setBody(e.target.value)} rows={6} minLength={10} maxLength={4000} required placeholder="Include what you were trying to do and any error message. Do not send codes or passwords." /></label>{error && <Msg kind="error">{error}</Msg>}{note && <Msg kind="ok">{note}</Msg>}<button className="btn bp" disabled={busy}>{busy ? 'Sending…' : 'Send support request'}</button></form></section>}
    {me && <section className="card" style={{ maxWidth: 720, padding: 24 }}><h2>Your requests</h2>{tickets.length ? <ul>{tickets.map((t) => <li key={t.id}><b>{t.subject}</b> · {t.status} · {new Date(t.createdAt).toLocaleDateString()}</li>)}</ul> : <p className="mut">No support requests yet.</p>}</section>}
    <div className="warnbox">Support is not an emergency service. If you are in immediate danger, contact local emergency services.</div><Link className="mut" href="/safety">Read the safety guidance</Link>
  </main>;
}
