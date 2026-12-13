'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../lib/api';
import { CITIES } from '../../lib/reference';
import { useMe } from '../../lib/useMe';
import { useReference } from '../../lib/useReference';
import { Field, Msg } from '../../components/Ui';
export default function Post() {
  const { me, loading } = useMe(); const { ref, error: refError, reload } = useReference();
  const [f, setF] = useState({ title: '', description: '', categoryId: 1, paymentStructure: 'fixed', budgetMax: '', durationHours: '', startDate: '', city: 0, areaLabel: '', skillIds: [] as number[] });
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [held, setHeld] = useState('');
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  async function save(publish: boolean) {
    setErr(''); setOk(''); setHeld('');
    try {
      const c = CITIES[f.city]; const paid = ['fixed', 'hourly', 'daily'].includes(f.paymentStructure);
      const r = await api('/jobs', { json: { title: f.title, description: f.description, categoryId: f.categoryId, paymentStructure: f.paymentStructure, ...(paid ? { budgetMax: Number(f.budgetMax) } : {}), ...(f.durationHours ? { estDurationHours: Number(f.durationHours) } : {}),
        ...(f.startDate ? { startDate: f.startDate } : {}), provinceId: c.provinceId, areaLabel: f.areaLabel || c.name, lat: c.lat, lng: c.lng, skillIds: f.skillIds, publish } });
      if (r.heldForReview) setHeld('Your listing was held for a quick safety review before it goes live.' + (r.riskFlags?.length ? ' Reason: ' + r.riskFlags.join(', ').replace(/_/g, ' ') + '.' : ''));
      else setOk(publish ? 'Your job is live. We are notifying suitable people nearby.' : 'Draft saved.');
    } catch (x) { setErr(errorText(x)); }
  }
  if (loading) return <main className="wrap">Loading…</main>;
  if (!me || me.accountType !== 'job_poster') return <main className="wrap"><div className="card">To post a job you need a free <b>job poster</b> account. <Link href="/register" style={{ color: '#2339D6', fontWeight: 600 }}>Join free</Link> or <Link href="/login" style={{ color: '#2339D6', fontWeight: 600 }}>log in</Link>.</div></main>;
  const skills = ref?.skills.filter((s) => s.categoryId === f.categoryId) ?? [];
  return (<main className="wrap"><div className="card" style={{ maxWidth: 720, margin: '0 auto', padding: 32, display: 'grid', gap: 16 }}>
    <h1 style={{ fontSize: 30 }}>Post an odd job</h1>
    {refError && <Msg kind="error">Could not load the categories and skills: {refError}. Make sure the API window is running, then <button type="button" className="btn bs" style={{ minHeight: 32, marginLeft: 8 }} onClick={reload}>try again</button></Msg>}
    {!ref && !refError && <div className="mut">Loading categories and skills…</div>}
    {ref && ref.skills.length === 0 && <Msg kind="warn">No skills were found in the database. The starting data may not have been loaded.</Msg>}
    <Field label="Job title" id="t" value={f.title} onChange={(e) => set('title', e.target.value)} />
    <div className="field"><label htmlFor="c">Category</label><select id="c" value={f.categoryId} onChange={(e) => set('categoryId', Number(e.target.value))}>{ref?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
    <div className="field"><label htmlFor="d">Describe the job (at least 30 characters)</label><textarea id="d" value={f.description} onChange={(e) => set('description', e.target.value)} /></div>
    {skills.length > 0 && <div className="field"><label>Skills needed</label><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{skills.map((s) => (<label key={s.id} className="chip" style={{ fontWeight: 400, margin: 0 }}><input type="checkbox" checked={f.skillIds.includes(s.id)} onChange={(e) => set('skillIds', e.target.checked ? [...f.skillIds, s.id] : f.skillIds.filter((x) => x !== s.id))} /> {s.name}</label>))}</div></div>}
    <div className="field"><label htmlFor="p">How will you pay?</label><select id="p" value={f.paymentStructure} onChange={(e) => set('paymentStructure', e.target.value)}><option value="fixed">Fixed amount</option><option value="hourly">Per hour</option><option value="daily">Per day</option><option value="negotiable">Negotiable</option><option value="volunteer">Unpaid volunteering</option></select></div>
    {['fixed', 'hourly', 'daily'].includes(f.paymentStructure) && <Field label="Amount (R)" id="a" type="number" min="1" value={f.budgetMax} onChange={(e) => set('budgetMax', e.target.value)} />}
    {['fixed', 'hourly', 'daily'].includes(f.paymentStructure) && <Field label="Estimated work hours (helps workers understand the offer)" id="duration" type="number" min="0.5" step="0.5" value={f.durationHours} onChange={(e) => set('durationHours', e.target.value)} />}
    <div className="safebox">Describe the expected hours and total pay clearly. Check current wage requirements for the work and location before publishing; Doogle does not calculate legal minimums.</div>
    <Field label="Start date" id="s" type="date" value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />
    <div className="field"><label htmlFor="ci">Nearest city (the exact address is never shown publicly)</label><select id="ci" value={f.city} onChange={(e) => set('city', Number(e.target.value))}>{CITIES.map((c, i) => <option key={c.name} value={i}>{c.name}</option>)}</select></div>
    <Field label="Suburb or area shown to others (optional)" id="ar" value={f.areaLabel} onChange={(e) => set('areaLabel', e.target.value)} />
    <div className="warnbox">Not allowed: asking workers for fees, deposits, ID copies, bank details or one-time codes. Listings that do are held for review.</div>
    {err && <Msg kind="error">{err}</Msg>}{ok && <Msg kind="ok">{ok}</Msg>}{held && <Msg kind="warn">{held}</Msg>}
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}><button className="btn bs" onClick={() => save(false)}>Save draft</button><button className="btn bp" onClick={() => save(true)}>Publish</button></div>
  </div></main>);
}
