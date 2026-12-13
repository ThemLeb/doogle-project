'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { api, errorText } from '../../../lib/api';
import { money } from '../../../lib/reference';
import { useMe } from '../../../lib/useMe';
import { Msg } from '../../../components/Ui';
export default function JobPage() {
  const { id } = useParams<{ id: string }>(); const { me } = useMe();
  const [job, setJob] = useState<any>(null); const [err, setErr] = useState(''); const [intro, setIntro] = useState(''); const [done, setDone] = useState('');
  const [reporting, setReporting] = useState(false); const [reportReason, setReportReason] = useState(''); const [reportDone, setReportDone] = useState('');
  useEffect(() => { api(`/jobs/${id}`).then(setJob).catch((x) => setErr(errorText(x))); }, [id]);
  async function apply() { setErr(''); try { await api(`/jobs/${id}/apply`, { json: { intro } }); setDone('Application sent. The poster will review it.'); } catch (x) { setErr(errorText(x)); } }
  async function report() { setErr(''); try { await api('/reports', { json: { targetType: 'job', targetId: id, reason: reportReason, urgency: 'normal' } }); setReportDone('Report submitted for human review.'); setReporting(false); } catch (x) { setErr(errorText(x)); } }
  if (err && !job) return <main className="wrap"><Msg kind="error">{err}</Msg></main>;
  if (!job) return <main className="wrap">Loading…</main>;
  return (<main className="wrap"><Link href="/jobs" style={{ color: '#2339D6', fontWeight: 600 }}>← Back to results</Link>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.7fr) minmax(280px,1fr)', gap: 24, marginTop: 18 }} className="fgrid">
      <div className="card" style={{ padding: 32 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><span className="tag">{job.category_name}</span>{job.poster_identity_verified && <span className="tag ok">Identity verified</span>}{job.poster_basic_verified && <span className="tag ok">Email and mobile verified</span>}</div>
        <h1 style={{ fontSize: 34, margin: '14px 0 6px' }}>{job.title}</h1><div className="mut">{job.area_label ?? job.province} · approximate area</div>
        <div style={{ margin: '20px 0', fontSize: 22, fontWeight: 700 }}>{job.budget_max ? money(job.budget_max) : 'Negotiable'} <span className="mut" style={{ fontSize: 15, fontWeight: 400 }}>{job.payment_structure}</span></div>
        <p style={{ whiteSpace: 'pre-wrap' }}>{job.description}</p>
        {job.required_skills?.length > 0 && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{job.required_skills.map((s: string) => <span key={s} className="tag">{s}</span>)}</div>}
        <section className="safebox" aria-labelledby="poster-profile-heading" style={{ marginTop: 20 }}>
          <h2 id="poster-profile-heading" style={{ fontSize: 18, marginTop: 0 }}>About the poster</h2>
          <b>{job.poster_display_name || 'Doogle member'}</b>
          {(job.poster_province || job.poster_languages?.length) && <div className="mut" style={{ marginTop: 5 }}>{[job.poster_province, job.poster_languages?.length ? job.poster_languages.join(', ') : null].filter(Boolean).join(' · ')}</div>}
          {job.poster_bio && <p style={{ marginBottom: 6 }}>{job.poster_bio}</p>}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>{job.poster_basic_verified && <span className="tag ok">Email and mobile verified</span>}{job.poster_identity_verified && <span className="tag ok">Identity verified</span>}</div>
          {job.poster_review_count > 0 && <div className="mut" style={{ marginTop: 8 }}>{job.poster_review_count} completed-job {job.poster_review_count === 1 ? 'review' : 'reviews'} · average {([job.poster_communication, job.poster_reliability, job.poster_professionalism, job.poster_quality_of_work, job.poster_punctuality].filter((n: unknown) => typeof n === 'number').reduce((sum: number, n: number) => sum + n, 0) / 5).toFixed(1)} / 5</div>}
          {job.poster_portfolio_url && <a href={job.poster_portfolio_url} target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 8 }}>View poster portfolio ↗</a>}
          <small className="mut" style={{ display: 'block', marginTop: 8 }}>Only details the poster chose to make public are shown. Doogle does not guarantee a user or an arrangement.</small>
        </section>
      </div>
      <div style={{ display: 'grid', gap: 20, alignContent: 'start' }}>
        <div className="card">{!me ? (<><p>Log in to apply.</p><Link className="btn bp" href="/login">Log in</Link></>)
          : me.accountType !== 'job_seeker' ? <p className="mut">Only job seeker accounts can apply.</p>
          : done ? <Msg kind="ok">{done}</Msg>
          : (<><div className="field"><label htmlFor="in">Introduce yourself</label><textarea id="in" value={intro} onChange={(e) => setIntro(e.target.value)} /></div>
              {err && <Msg kind="error">{err}</Msg>}<button className="btn bp" style={{ width: '100%', marginTop: 14 }} onClick={apply}>Apply now</button></>)}</div>
        <div className="warnbox">Never pay to get this job. Doogle will never ask you for money, passwords or codes.</div>
        <div className="safebox">The exact address is shared only with the person chosen.</div>
        {me && <div className="card" style={{ padding: 18 }}><button className="btn bs" onClick={() => setReporting(!reporting)}>{reporting ? 'Cancel report' : 'Report this listing'}</button>{reporting && <div style={{ display: 'grid', gap: 10, marginTop: 12 }}><div className="field"><label htmlFor="report-reason">What is the concern?</label><select id="report-reason" value={reportReason} onChange={(e) => setReportReason(e.target.value)}><option value="">Choose a reason</option><option value="suspected scam">Suspected scam or payment request</option><option value="unsafe or illegal work">Unsafe or illegal work</option><option value="misleading listing">Misleading or inaccurate listing</option><option value="other">Other concern</option></select></div><button className="btn bp" disabled={!reportReason} onClick={report}>Submit report</button></div>}{reportDone && <Msg kind="ok">{reportDone}</Msg>}</div>}
      </div></div></main>);
}
