'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../lib/api';
import { money } from '../../lib/reference';
import { Msg } from '../../components/Ui';
type Job = { id: string; title: string; categoryName: string; paymentStructure: string; budgetMax: string | null; areaLabel: string | null; province: string; posterIdentityVerified: boolean; requiredSkills: string[] };
export default function Jobs() {
  const [q, setQ] = useState(''); const [jobs, setJobs] = useState<Job[] | null>(null); const [err, setErr] = useState('');
  const load = (term = q) => api<{ results: Job[] }>(`/jobs${term ? `?q=${encodeURIComponent(term)}` : ''}`).then((r) => setJobs(r.results)).catch((x) => setErr(errorText(x)));
  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get('q')?.slice(0, 80) ?? '';
    setQ(initialQuery);
    load(initialQuery);
    /* eslint-disable-next-line */
  }, []);
  return (<main className="wrap">
    <h1 style={{ fontSize: 40, marginBottom: 6 }}>Find opportunities near you</h1><div className="mut" style={{ marginBottom: 24 }}>Free to browse. Log in to see your match scores and apply.</div>
    <form className="card" style={{ padding: 18, display: 'flex', gap: 12, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); load(); }}>
      <input aria-label="Search jobs" style={{ flex: 1, minWidth: 200 }} placeholder="What can you do? e.g. lawn mowing" value={q} onChange={(e) => setQ(e.target.value)} /><button className="btn bp">Search</button></form>
    {err && <Msg kind="error">{err}</Msg>}
    <div className="g stag" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', marginTop: 24 }}>
      {jobs?.map((j) => (<Link key={j.id} href={`/jobs/${j.id}`} className="card" style={{ display: 'block' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="tag">{j.categoryName}</span>{j.posterIdentityVerified && <span className="tag ok">Identity verified</span>}</div>
        <h3 style={{ fontSize: 20, margin: '14px 0 4px' }}>{j.title}</h3><div className="mut">{j.areaLabel ?? j.province}</div>
        <div style={{ margin: '12px 0', fontWeight: 600, fontSize: 18 }}>{j.budgetMax ? money(j.budgetMax) : 'Negotiable'} <span className="mut" style={{ fontWeight: 400, fontSize: 14 }}>· {j.paymentStructure}</span></div>
        {j.requiredSkills.length > 0 && <div className="mut" style={{ fontSize: 14 }}>Skills: {j.requiredSkills.join(', ')}</div>}</Link>))}
      {jobs && jobs.length === 0 && <div className="mut">No jobs found yet. Check back soon, or post one yourself.</div>}
    </div></main>);
}
