'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../lib/api';
import { useMe } from '../../lib/useMe';
import { Msg } from '../../components/Ui';

type Row = Record<string, any>;
type AuditRow = { id: string; actorId: string; actorRole: string; action: string; entityType: string; entityId: string | null; createdAt: string };
export default function AdminPage() {
  const { me, loading: meLoading } = useMe();
  const roles = me?.roles ?? [];
  const superAdmin = roles.includes('super_admin');
  const canReview = superAdmin || roles.includes('content_moderator');
  const canReviewUsers = superAdmin || ['support_agent','security_admin','verification_officer'].some((r) => roles.includes(r));
  const canReports = superAdmin || ['content_moderator','support_agent','security_admin'].some((r) => roles.includes(r));
  const canSupport = superAdmin || roles.includes('support_agent');
  const canAnalytics = superAdmin || ['commercial_manager','security_admin'].some((r) => roles.includes(r));
  const canAudit = superAdmin || roles.includes('security_admin');
  const [queue, setQueue] = useState<Row[]>([]); const [reports, setReports] = useState<Row[]>([]); const [tickets, setTickets] = useState<Row[]>([]); const [users, setUsers] = useState<Row[]>([]);
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [analytics, setAnalytics] = useState<Row | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const refresh = useCallback(async () => {
    if (!me) return;
    setBusy(true); setError('');
    const jobs: Promise<void>[] = [];
    if (canReview) jobs.push(api<Row[]>('/admin/review-queue').then(setQueue));
    if (canReviewUsers) jobs.push(api<{results:Row[]}>('/admin/users?limit=25').then((r) => setUsers(r.results)));
    if (canReports) jobs.push(api<{results:Row[]}>('/admin/reports?status=open').then((r) => setReports(r.results)));
    if (canSupport) jobs.push(api<{results:Row[]}>('/admin/support-tickets?status=open').then((r) => setTickets(r.results)));
    if (canAnalytics) jobs.push(api<Row>('/admin/analytics').then(setAnalytics));
    if (canAudit) jobs.push(api<{results: AuditRow[]}>('/admin/audit-log?limit=100&page=1').then((r) => setAuditRows(r.results)));
    const results = await Promise.allSettled(jobs);
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) setError(errorText(failed.reason));
    setBusy(false);
  }, [me, canReview, canReviewUsers, canReports, canSupport, canAnalytics, canAudit]);
  useEffect(() => { void refresh(); }, [refresh]);
  async function moderate(id: string, action: 'approve'|'reject'|'suspend') {
    setMessage(''); setError('');
    try { await api(`/admin/listings/${id}/moderate`, { method: 'POST', json: { action, reason: 'Reviewed in staff dashboard' } }); setMessage(`Listing ${({ approve: 'approved', reject: 'rejected', suspend: 'suspended' } as const)[action]}.`); await refresh(); }
    catch (e) { setError(errorText(e)); }
  }
  async function changeUserStatus(id: string, status: 'active'|'suspended') {
    const reason = window.prompt(status === 'suspended' ? 'Why are you blocking this account?' : 'Why are you restoring this account?');
    if (!reason?.trim()) return;
    setMessage(''); setError('');
    try { await api(`/admin/users/${id}/status`, { method: 'POST', json: { status, reason: reason.trim() } }); setMessage('Account status updated.'); await refresh(); }
    catch (e) { setError(errorText(e)); }
  }
  async function changeCase(kind: 'reports'|'support', id: string, status: 'in_review'|'resolved'|'dismissed') {
    setMessage(''); setError('');
    try { await api(`/admin/${kind === 'reports' ? 'reports' : 'support-tickets'}/${id}`, { method: 'PATCH', json: { status } }); setMessage(`${kind === 'reports' ? 'Report' : 'Ticket'} updated.`); await refresh(); }
    catch (e) { setError(errorText(e)); }
  }
  if (meLoading) return <main className="wrap">Loading staff access…</main>;
  if (!me) return <main className="wrap"><div className="card">Please <Link href="/login">log in</Link>.</div></main>;
  if (!roles.length) return <main className="wrap"><div className="card"><h1>Staff area</h1><p>Your account does not have staff access.</p></div></main>;
  return <main className="wrap" style={{ display: 'grid', gap: 20 }}>
    <header style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}><div><p className="eyebrow">STAFF TOOLS</p><h1>Moderation and support</h1><p className="mut">Access follows your assigned staff role. Reviews and status changes are recorded in the audit log.</p></div><button className="btn bs" onClick={() => void refresh()} disabled={busy}>{busy ? 'Refreshing…' : 'Refresh queues'}</button></header>
    {message && <Msg kind="ok">{message}</Msg>}{error && <Msg kind="error">{error}</Msg>}
    {canAnalytics && analytics && <section className="g" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))' }}><div className="card"><b>Applications, 30 days</b><p>{analytics.applicationsLast30Days ?? '—'}</p></div><div className="card"><b>Open support tickets</b><p>{analytics.openSupportTickets ?? '—'}</p></div><div className="card"><b>Listings awaiting review</b><p>{analytics.listingsAwaitingReview ?? '—'}</p></div><div className="card"><b>Open reports</b><p>{(analytics.openReports ?? []).reduce((n: number, r: Row) => n + Number(r.n ?? 0), 0)}</p></div></section>}
    {canReviewUsers && <section className="card" style={{ padding: 24 }}><h2>Account review</h2><p className="mut">Review account status. Blocking suspends access and revokes current sessions; every change requires a reason.</p>{users.length ? <div style={{ display: 'grid', gap: 10 }}>{users.map((user) => <article key={user.id} className="safebox" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}><div><b>{user.fullName || 'Doogle user'}</b><div className="mut">{user.email} · {user.accountType === 'job_poster' ? 'Job poster' : 'Job seeker'} · {user.status}</div></div>{user.status !== 'deleted' && <button className={user.status === 'suspended' ? 'btn bp' : 'btn bs'} type="button" onClick={() => void changeUserStatus(user.id, user.status === 'suspended' ? 'active' : 'suspended')}>{user.status === 'suspended' ? 'Restore access' : 'Block account'}</button>}</article>)}</div> : <p className="mut">No accounts to review.</p>}</section>}
    {canReview && <section className="card" style={{ padding: 24 }}><h2>Listings awaiting review</h2>{queue.length ? <div style={{ display: 'grid', gap: 12 }}>{queue.map((r) => <article key={r.id} className="safebox"><b>{r.title}</b><p className="mut">Risk score {r.riskScore} · {(r.riskFlags ?? []).join(', ') || 'Flagged for review'}</p><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button className="btn bp" onClick={() => void moderate(r.id,'approve')}>Approve</button><button className="btn bs" onClick={() => void moderate(r.id,'reject')}>Reject</button><button className="btn bs" onClick={() => void moderate(r.id,'suspend')}>Suspend</button></div></article>)}</div> : <p className="mut">No listings are waiting in your queue.</p>}</section>}
    {canReports && <section className="card" style={{ padding: 24 }}><h2>Open reports</h2>{reports.length ? <div style={{ display: 'grid', gap: 12 }}>{reports.map((r) => <article key={r.id} className="warnbox"><b>{r.targetType} report · {r.urgency}</b><p>{r.reason}</p>{r.details && <p>{r.details}</p>}<small className="mut">Target: {r.targetId}</small><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}><button className="btn bs" onClick={() => void changeCase('reports',r.id,'in_review')}>Mark in review</button><button className="btn bp" onClick={() => void changeCase('reports',r.id,'resolved')}>Resolve</button><button className="btn bs" onClick={() => void changeCase('reports',r.id,'dismissed')}>Dismiss</button></div></article>)}</div> : <p className="mut">No open reports.</p>}<p className="mut">Message reports include a message ID only; this dashboard does not expose private message contents.</p></section>}
    {canSupport && <section className="card" style={{ padding: 24 }}><h2>Open support tickets</h2>{tickets.length ? <div style={{ display: 'grid', gap: 12 }}>{tickets.map((r) => <article key={r.id} className="safebox"><b>{r.subject}</b><p style={{ whiteSpace: 'pre-wrap' }}>{r.body}</p><small className="mut">Contact: {r.contactEmail ?? 'Signed-in user'} · {r.createdAt ? new Date(r.createdAt).toLocaleString() : ''}</small><div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}><button className="btn bs" onClick={() => void changeCase('support',r.id,'in_review')}>Mark in review</button><button className="btn bp" onClick={() => void changeCase('support',r.id,'resolved')}>Resolve</button><button className="btn bs" onClick={() => void changeCase('support',r.id,'dismissed')}>Dismiss</button></div></article>)}</div> : <p className="mut">No open support tickets.</p>}<p className="mut">Replies are still handled outside Doogle; this tool updates ticket status only.</p></section>}
    {canAudit && <section id="audit" className="card" style={{ padding: 24, overflowX: 'auto' }}><p className="eyebrow">RESTRICTED</p><h2>Audit log</h2><p className="mut">Latest 100 privileged activity records. Actor and affected record IDs are shown for traceability.</p>{auditRows.length ? <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}><thead><tr>{['When', 'Action', 'Staff role', 'Record', 'Actor'].map((label) => <th key={label} style={{ textAlign: 'left', padding: 10, borderBottom: '1px solid #E4E8F3' }}>{label}</th>)}</tr></thead><tbody>{auditRows.map((row) => <tr key={row.id}><td style={{ padding: 10, borderBottom: '1px solid #E4E8F3', whiteSpace: 'nowrap' }}>{new Date(row.createdAt).toLocaleString()}</td><td style={{ padding: 10, borderBottom: '1px solid #E4E8F3' }}><b>{row.action}</b></td><td style={{ padding: 10, borderBottom: '1px solid #E4E8F3' }}>{row.actorRole}</td><td style={{ padding: 10, borderBottom: '1px solid #E4E8F3' }}>{row.entityType}{row.entityId ? ` · ${row.entityId}` : ''}</td><td style={{ padding: 10, borderBottom: '1px solid #E4E8F3', fontFamily: 'monospace' }}>{row.actorId}</td></tr>)}</tbody></table> : <p className="mut">No audit events found.</p>}</section>}
  </main>;
}
