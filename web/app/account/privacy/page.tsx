'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../../lib/api';
import { Msg } from '../../../components/Ui';

type RequestRow = { id: string; kind: string; status: string; createdAt: string };
export default function PrivacyCenter() {
  const [rows, setRows] = useState<RequestRow[]>([]); const [kind, setKind] = useState<'correction'|'deletion'|'complaint'>('correction');
  const [details, setDetails] = useState(''); const [message, setMessage] = useState(''); const [error, setError] = useState('');
  async function refresh() { try { setRows(await api('/me/data-requests')); } catch (e) { setError(errorText(e)); } }
  useEffect(() => { void refresh(); }, []);
  async function submit(e: React.FormEvent) { e.preventDefault(); setError(''); setMessage(''); try { await api('/me/data-requests', { json: { kind, details } }); setMessage('Request recorded. The Doogle team must review and respond to it.'); setDetails(''); await refresh(); } catch (e) { setError(errorText(e)); } }
  async function download() { setError(''); try { const r = await fetch('/api/me/export', { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) throw new Error('Please log in to download your data.'); const blob = await r.blob(); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'doogle-my-data.json'; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); } catch (e) { setError(e instanceof Error ? e.message : 'Download failed'); } }
  return <main className="wrap" style={{ display: 'grid', gap: 20 }}><header><p className="eyebrow">YOUR ACCOUNT</p><h1>Privacy &amp; data</h1><p className="mut">Download a copy of your account data or send a privacy request to the team.</p></header>
    <section className="card" style={{ padding: 24 }}><h2>Get your data</h2><p className="mut">Download the information currently available for your account as a JSON file.</p><button className="btn bp" onClick={download}>Download my data</button></section>
    <section className="card" style={{ padding: 24 }}><h2>Make a request</h2><form onSubmit={submit} style={{ display: 'grid', gap: 12 }}><label className="field">Request type<select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="correction">Correct my information</option><option value="deletion">Request account/data deletion</option><option value="complaint">Privacy complaint</option></select></label><label className="field">Details<textarea maxLength={2000} rows={4} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Tell us what you need. Do not include passwords or verification codes." /></label><button className="btn bp">Submit request</button></form>{message && <Msg kind="ok">{message}</Msg>}{error && <Msg kind="error">{error}</Msg>}<p className="mut">Requests are reviewed by a person. Some records may need to be kept where the law requires it; submitting a deletion request does not delete the account immediately.</p></section>
    <section className="card" style={{ padding: 24 }}><h2>Request history</h2>{rows.length ? <ul>{rows.map((r) => <li key={r.id}>{r.kind} · {r.status} · {new Date(r.createdAt).toLocaleDateString()}</li>)}</ul> : <p className="mut">No requests yet.</p>}</section>
    <Link href="/profile" className="mut">Back to profile</Link>
  </main>;
}
