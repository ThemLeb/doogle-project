'use client';
import { useEffect, useState } from 'react';
import { api, errorText } from '../lib/api';
import { Msg } from './Ui';
type Rec = { state: 'pending' | 'approved' | 'rejected' | 'expired'; idType: string | null; note: string | null; submittedAt: string; reviewedAt: string | null; expiresAt: string | null };
type Status = { uploadsEnabled: boolean; idTypes: string[]; record: Rec | null };
const LABELS: Record<string, string> = {
  sa_id_card: 'South African smart ID card', sa_id_book: 'South African green ID book', passport: 'Passport',
  drivers_licence: "Driver's licence", refugee_or_asylum_document: 'Refugee or asylum-seeker document', other: 'Another official ID',
};
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-ZA') : '');
export default function ProfileVerification() {
  const [st, setSt] = useState<Status | null>(null); const [idType, setIdType] = useState('sa_id_card'); const [consent, setConsent] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const load = () => api<Status>('/me/identity').then(setSt).catch((x) => setErr(errorText(x)));
  useEffect(() => { load(); }, []);
  async function submit() {
    setErr(''); setOk(''); setBusy(true);
    try { await api('/me/identity', { method: 'POST', json: { idType, consent: true } }); setOk('Request received. We will review it and update your status.'); setConsent(false); await load(); }
    catch (x) { setErr(errorText(x)); } finally { setBusy(false); }
  }
  if (!st && !err) return <div className="mut">Loading your verification status…</div>;
  const r = st?.record; const canSubmit = !r || r.state === 'rejected' || r.state === 'expired';
  return (<>
    <div className="mut">A verified badge tells job posters and job seekers that a real person stands behind this account. Only our verification team can see what you submit. Other users only see that you are verified.</div>
    {r?.state === 'approved' && <Msg kind="ok">Identity verified on {day(r.reviewedAt)}{r.expiresAt ? `. Valid until ${day(r.expiresAt)}.` : '.'}</Msg>}
    {r?.state === 'pending' && <Msg kind="warn">Your {LABELS[r.idType ?? 'other']} check was submitted on {day(r.submittedAt)} and is waiting for review.</Msg>}
    {r?.state === 'rejected' && <Msg kind="error">Your last check was not approved{r.note ? `: ${r.note}` : '.'} You can submit again.</Msg>}
    {r?.state === 'expired' && <Msg kind="warn">Your verification has expired. Submit a new one to keep your badge.</Msg>}
    {st && !st.uploadsEnabled && <Msg kind="warn">This is a test site. Document upload is switched off, so do not enter real ID details. Choosing an ID type here only tests the flow.</Msg>}
    {canSubmit && st && (<>
      <div className="field"><label htmlFor="it">Which ID will you use?</label>
        <select id="it" value={idType} onChange={(e) => setIdType(e.target.value)}>{st.idTypes.map((t) => <option key={t} value={t}>{LABELS[t] ?? t}</option>)}</select></div>
      <label className="chip" style={{ fontWeight: 400, margin: 0, alignItems: 'flex-start' }}>
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span> I agree that Doogle may check my identity document to confirm who I am, and keep the result of that check. I understand how my information is handled as described in the privacy policy.</span>
      </label>
      {err && <Msg kind="error">{err}</Msg>}{ok && <Msg kind="ok">{ok}</Msg>}
      <button className="btn bp" disabled={!consent || busy} onClick={submit}>{busy ? 'Sending…' : 'Request verification'}</button>
    </>)}
    {!canSubmit && err && <Msg kind="error">{err}</Msg>}
  </>);
}
