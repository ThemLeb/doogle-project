'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../lib/api';
import { CITIES } from '../../lib/reference';
import { useMe } from '../../lib/useMe';
import { useReference } from '../../lib/useReference';
import { Field, Msg } from '../../components/Ui';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export default function Profile() {
  const { me, loading } = useMe(); const { ref, error: refError, reload } = useReference(); const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [f, setF] = useState({ city: 0, radiusKm: 25, yearsExperience: '', expectedRateMin: '', rateBasis: 'hourly', bio: '', skillIds: [] as number[], categoryIds: [] as number[], days: [] as number[] });
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  const toggle = (k: 'skillIds' | 'categoryIds' | 'days', id: number) => set(k, f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id]);
  async function save() {
    setErr(''); setOk('');
    try {
      const c = CITIES[f.city];
      await api('/me/profile', { method: 'PUT', json: { provinceId: c.provinceId, lat: c.lat, lng: c.lng, radiusKm: f.radiusKm, ...(f.yearsExperience ? { yearsExperience: Number(f.yearsExperience) } : {}),
        ...(f.expectedRateMin ? { expectedRateMin: Number(f.expectedRateMin), rateBasis: f.rateBasis } : {}), ...(f.bio ? { bio: f.bio } : {}), skillIds: f.skillIds, categoryIds: f.categoryIds, availabilityDays: f.days } });
      setOk('Saved. New matching jobs will appear on your dashboard.');
    } catch (x) { setErr(errorText(x)); }
  }
  if (loading) return <main className="wrap">Loading…</main>;
  if (!me) return <main className="wrap"><div className="card">Please <Link href="/login" style={{ color: '#2339D6', fontWeight: 600 }}>log in</Link>.</div></main>;
  return (<main className="wrap"><div className="card" style={{ maxWidth: 720, margin: '0 auto', padding: 32, display: 'grid', gap: 16 }}>
    <h1 style={{ fontSize: 30 }}>Your skills and preferences</h1><div className="mut">Saving replaces your skills, job types and availability with what is selected below.</div>
    {refError && <Msg kind="error">Could not load the skills and job types: {refError}. Make sure the API window is running, then <button type="button" className="btn bs" style={{ minHeight: 32, marginLeft: 8 }} onClick={reload}>try again</button></Msg>}
    {!ref && !refError && <div className="mut">Loading skills and job types…</div>}
    {ref && ref.skills.length === 0 && <Msg kind="warn">No skills were found in the database. The starting data may not have been loaded.</Msg>}
    <div className="field"><label htmlFor="ci">Nearest city</label><select id="ci" value={f.city} onChange={(e) => set('city', Number(e.target.value))}>{CITIES.map((c, i) => <option key={c.name} value={i}>{c.name}</option>)}</select></div>
    <div className="field"><label htmlFor="r">How far will you travel?</label><select id="r" value={f.radiusKm} onChange={(e) => set('radiusKm', Number(e.target.value))}>{[5, 10, 25, 50, 100].map((k) => <option key={k} value={k}>{k} km</option>)}</select></div>
    <div className="field"><label>Skills</label><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{ref?.skills.map((s) => <label key={s.id} className="chip" style={{ fontWeight: 400, margin: 0 }}><input type="checkbox" checked={f.skillIds.includes(s.id)} onChange={() => toggle('skillIds', s.id)} /> {s.name}</label>)}</div></div>
    <div className="field"><label>Job types you prefer</label><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{ref?.categories.map((s) => <label key={s.id} className="chip" style={{ fontWeight: 400, margin: 0 }}><input type="checkbox" checked={f.categoryIds.includes(s.id)} onChange={() => toggle('categoryIds', s.id)} /> {s.name}</label>)}</div></div>
    <div className="field"><label>Days you are free</label><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{DAYS.map((d, i) => <label key={d} className="chip" style={{ fontWeight: 400, margin: 0 }}><input type="checkbox" checked={f.days.includes(i)} onChange={() => toggle('days', i)} /> {d}</label>)}</div></div>
    <Field label="Years of experience" id="y" type="number" min="0" value={f.yearsExperience} onChange={(e) => set('yearsExperience', e.target.value)} />
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}><Field label="Lowest pay you accept (R)" id="e" type="number" min="0" value={f.expectedRateMin} onChange={(e) => set('expectedRateMin', e.target.value)} />
      <div className="field"><label htmlFor="b">Per</label><select id="b" value={f.rateBasis} onChange={(e) => set('rateBasis', e.target.value)}><option value="hourly">hour</option><option value="daily">day</option><option value="fixed">job</option></select></div></div>
    <div className="field"><label htmlFor="bio">A short bio (optional)</label><textarea id="bio" value={f.bio} onChange={(e) => set('bio', e.target.value)} /></div>
    {err && <Msg kind="error">{err}</Msg>}{ok && <Msg kind="ok">{ok}</Msg>}
    <button className="btn bp" onClick={save}>Save</button>
    <Link href="/account/privacy" className="mut">Privacy and data requests</Link>
  </div></main>);
}
