'use client';
import { useEffect, useState } from 'react';
import { api, errorText } from '../lib/api';
import { Field, Msg } from './Ui';
type Details = { fullName?: string; preferredName?: string | null; languages?: string[]; bio?: string | null; portfolioUrl?: string | null; portfolioPublic?: boolean; email?: string; mobileEnd?: string };
export default function ProfileDetails() {
  const [d, setD] = useState<Details | null>(null); const [langs, setLangs] = useState('');
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  useEffect(() => { api<Details>('/me/details').then((x) => { setD(x); setLangs((x.languages ?? []).join(', ')); }).catch((x) => setErr(errorText(x))); }, []);
  const set = (k: keyof Details, v: string) => setD((p) => ({ ...(p ?? {}), [k]: v }));
  async function save() {
    setErr(''); setOk('');
    try {
      await api('/me/details', { method: 'PUT', json: {
        fullName: d?.fullName, preferredName: d?.preferredName ?? '', bio: d?.bio ?? '',
        portfolioUrl: d?.portfolioUrl ?? '', portfolioPublic: Boolean(d?.portfolioPublic),
        languages: langs.split(',').map((s) => s.trim()).filter(Boolean),
      } });
      setOk('Your details are saved.');
    } catch (x) { setErr(errorText(x)); }
  }
  if (!d && !err) return <div className="mut">Loading your details…</div>;
  return (<>
    <div className="mut">Use the name that appears on your ID, so your verification can be matched to you.</div>
    <Field label="Full name" id="fn" value={d?.fullName ?? ''} onChange={(e) => set('fullName', e.target.value)} />
    <Field label="Name you like to be called (optional)" id="pn" value={d?.preferredName ?? ''} onChange={(e) => set('preferredName', e.target.value)} />
    <Field label="Languages you speak, separated by commas" id="lg" value={langs} onChange={(e) => setLangs(e.target.value)} />
    <div className="field"><label htmlFor="db">About you</label><textarea id="db" maxLength={1000} value={d?.bio ?? ''} onChange={(e) => set('bio', e.target.value)} /></div>
    <div className="field"><label htmlFor="portfolio">Portfolio link (optional)</label><input id="portfolio" type="url" inputMode="url" placeholder="https://your-work.example" maxLength={500} value={d?.portfolioUrl ?? ''} onChange={(e) => set('portfolioUrl', e.target.value)} /><small className="mut">Link to a portfolio you already host. Doogle does not upload or store your work. Use an HTTPS link.</small></div>
    <label style={{ display: 'flex', alignItems: 'center', gap: 9, margin: '12px 0 18px' }}><input type="checkbox" checked={Boolean(d?.portfolioPublic)} onChange={(e) => setD((p) => ({ ...(p ?? {}), portfolioPublic: e.target.checked }))} /> Show this link to job posters viewing my profile</label>
    <div className="mut">Email: {d?.email ?? '—'}. Mobile ending {d?.mobileEnd ?? '—'}. Both were verified when you signed up.</div>
    {err && <Msg kind="error">{err}</Msg>}{ok && <Msg kind="ok">{ok}</Msg>}
    <button className="btn bp" onClick={save}>Save details</button>
  </>);
}
