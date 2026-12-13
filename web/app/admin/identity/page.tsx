'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../../lib/api';
import { useMe } from '../../../lib/useMe';
import { Msg } from '../../../components/Ui';
type Row = { id: string; fullName: string | null; idType: string | null; submittedAt: string; hasDocument: boolean };
export default function IdentityQueue() {
  const { me, loading } = useMe(); const [rows, setRows] = useState<Row[] | null>(null); const [notes, setNotes] = useState<Record<string, string>>({}); const [err, setErr] = useState('');
  const load = () => api<{ results: Row[] }>('/admin/identity-queue').then((r) => setRows(r.results)).catch((x) => setErr(errorText(x)));
  useEffect(() => { if (me?.roles?.length) load(); }, [me]);
  async function decide(id: string, decision: 'approved' | 'rejected') {
    setErr('');
    try { await api(`/admin/identity/${id}/decision`, { method: 'POST', json: { decision, note: notes[id] || undefined } }); await load(); }
    catch (x) { setErr(errorText(x)); }
  }
  if (loading) return <main className="wrap">Loading…</main>;
  if (!me?.roles?.length) return <main className="wrap"><div className="card">Staff only. <Link href="/login" style={{ color: '#2339D6', fontWeight: 600 }}>Log in</Link> with a staff account.</div></main>;
  return (<main className="wrap"><div className="card" style={{ maxWidth: 900, margin: '0 auto', padding: 32, display: 'grid', gap: 16 }}>
    <h1 style={{ fontSize: 30 }}>Identity checks waiting for review</h1>
    {err && <Msg kind="error">{err}</Msg>}
    {rows && rows.length === 0 && <div className="mut">Nothing is waiting.</div>}
    {rows?.map((r) => (<div key={r.id} className="card" style={{ padding: 16, display: 'grid', gap: 8 }}>
      <div><strong>{r.fullName ?? 'Unnamed user'}</strong> · {r.idType ?? 'unknown ID type'} · sent {new Date(r.submittedAt).toLocaleString('en-ZA')}</div>
      {!r.hasDocument && <div className="mut">No document is attached. Approve only when a real document has been checked.</div>}
      <input aria-label="Reason (required to reject)" placeholder="Reason (required to reject)" value={notes[r.id] ?? ''} onChange={(e) => setNotes((p) => ({ ...p, [r.id]: e.target.value }))} />
      <div style={{ display: 'flex', gap: 8 }}><button className="btn bp" onClick={() => decide(r.id, 'approved')}>Approve</button><button className="btn bs" onClick={() => decide(r.id, 'rejected')}>Reject</button></div>
    </div>))}
  </div></main>);
}
