'use client';
import { useCallback, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../lib/api';
import { CITIES } from '../../lib/reference';
import { Field, Msg } from '../../components/Ui';
import Turnstile from '../../components/Turnstile';
export default function Register() {
  const [step, setStep] = useState<'form' | 'verify' | 'done'>('form');
  const [err, setErr] = useState(''); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const [type, setType] = useState<'job_seeker' | 'job_poster'>('job_seeker');
  const [f, setF] = useState({ fullName: '', email: '', mobile: '', password: '', city: 0, adult: false, terms: false, marketing: false, operationalNotifications: false });
  const [codes, setCodes] = useState({ email: '', mobile: '' }); const [verified, setVerified] = useState({ email: false, mobile: false });
  const [captchaToken, setCaptchaToken] = useState(''); const [captchaReset, setCaptchaReset] = useState(0); const setCaptcha = useCallback((token: string) => setCaptchaToken(token), []);
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const c = CITIES[f.city];
      const r = await api('/auth/register', { json: { fullName: f.fullName, email: f.email, mobile: f.mobile, password: f.password, accountType: type, provinceId: c.provinceId, lat: c.lat, lng: c.lng,
        adultConfirmed: f.adult, acceptTerms: f.terms, acceptPrivacy: f.terms, marketingConsent: f.marketing, operationalNotifications: f.operationalNotifications, ...(captchaToken ? { captchaToken } : {}) } });
      setNote(r.deliveryFailed ? 'We could not send one of the codes. Use “Send a new code” below.' : ''); setStep('verify');
    } catch (x) { setErr(errorText(x)); setCaptchaReset((n) => n + 1); } finally { setBusy(false); }
  }
  async function verify(channel: 'email' | 'mobile') {
    setErr('');
    try {
      const r = await api('/auth/verify', { json: { email: f.email, channel, code: codes[channel] } });
      const v = { ...verified, [channel]: true }; setVerified(v); if (v.email && v.mobile && r.accountActive) setStep('done');
    } catch (x) { setErr(errorText(x)); }
  }
  async function resend(channel: 'email' | 'mobile') { await api('/auth/resend', { json: { email: f.email, channel } }).catch(() => {}); setNote('If the code was needed, a new one has been sent.'); }
  if (step === 'done') return <main className="wrap"><div className="card" style={{ maxWidth: 520, margin: '0 auto' }}><h1 style={{ fontSize: 30 }}>You’re in!</h1><p className="mut">Your account is verified.</p><Link className="btn bp" href="/login">Log in</Link></div></main>;
  return (
    <main className="wrap"><div className="card" style={{ maxWidth: 520, margin: '0 auto', padding: 36 }}>
      {step === 'form' ? (<form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
        <h1 style={{ fontSize: 28 }}>Create your free account</h1>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button type="button" className={`btn ${type === 'job_seeker' ? 'bp' : 'bs'}`} onClick={() => setType('job_seeker')}>I want work</button>
          <button type="button" className={`btn ${type === 'job_poster' ? 'bp' : 'bs'}`} onClick={() => setType('job_poster')}>I need a job done</button></div>
        <Field label="Full name" id="n" value={f.fullName} onChange={(e) => set('fullName', e.target.value)} required />
        <Field label="Email address" id="e" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} required />
        <Field label="Mobile number" id="m" type="tel" placeholder="082 123 4567" value={f.mobile} onChange={(e) => set('mobile', e.target.value)} required />
        <div className="field"><label htmlFor="c">Nearest city</label><select id="c" value={f.city} onChange={(e) => set('city', Number(e.target.value))}>{CITIES.map((c, i) => <option key={c.name} value={i}>{c.name}</option>)}</select></div>
        <Field label="Password (10+ characters, upper and lower case, a number)" id="p" type="password" value={f.password} onChange={(e) => set('password', e.target.value)} required />
        <label style={{ fontWeight: 400, display: 'flex', gap: 10 }}><input type="checkbox" checked={f.adult} onChange={(e) => set('adult', e.target.checked)} />I am 18 or older</label>
        <label style={{ fontWeight: 400, display: 'flex', gap: 10 }}><input type="checkbox" checked={f.terms} onChange={(e) => set('terms', e.target.checked)} />I accept the Terms and Conditions and the Privacy Policy</label>
        <label style={{ fontWeight: 400, display: 'flex', gap: 10 }}><input type="checkbox" checked={f.marketing} onChange={(e) => set('marketing', e.target.checked)} />Send me tips and news (optional)</label>
        <label style={{ fontWeight: 400, display: 'flex', gap: 10 }}><input type="checkbox" checked={f.operationalNotifications} onChange={(e) => set('operationalNotifications', e.target.checked)} />Email/SMS me about matching jobs and application updates (optional)</label>
        <Turnstile onToken={setCaptcha} resetKey={captchaReset} />
        {err && <Msg kind="error">{err}</Msg>}
        <button className="btn bp" disabled={busy || !f.adult || !f.terms} style={{ minHeight: 52 }}>{busy ? 'Creating…' : 'Create account'}</button>
        <div className="mut" style={{ textAlign: 'center' }}>Already a member? <Link href="/login" style={{ color: '#2339D6', fontWeight: 600 }}>Log in</Link></div>
      </form>) : (<div style={{ display: 'grid', gap: 16 }}>
        <h1 style={{ fontSize: 28 }}>Verify your details</h1><p className="mut" style={{ margin: 0 }}>Enter the 6-digit codes sent to your email and mobile. Doogle will never ask you for these codes.</p>
        {(['email', 'mobile'] as const).map((ch) => (<div key={ch} className="field"><label htmlFor={ch}>{ch === 'email' ? 'Email code' : 'SMS code'}</label>
          <div style={{ display: 'flex', gap: 8 }}><input id={ch} inputMode="numeric" maxLength={6} value={codes[ch]} disabled={verified[ch]} onChange={(e) => setCodes({ ...codes, [ch]: e.target.value })} />
            <button className="btn bp" disabled={verified[ch] || codes[ch].length !== 6} onClick={() => verify(ch)}>{verified[ch] ? 'Verified' : 'Verify'}</button></div>
          {!verified[ch] && <button className="btn bs" style={{ minHeight: 36 }} onClick={() => resend(ch)}>Send a new code</button>}</div>))}
        {note && <Msg kind="warn">{note}</Msg>}{err && <Msg kind="error">{err}</Msg>}
      </div>)}
    </div></main>);
}
