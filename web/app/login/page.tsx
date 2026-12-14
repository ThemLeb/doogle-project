'use client';
import { useCallback, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../lib/api';
import { Field, Msg } from '../../components/Ui';
import Turnstile from '../../components/Turnstile';
export default function Login() {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [secondFactor, setSecondFactor] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [captchaToken, setCaptchaToken] = useState(''); const [captchaReset, setCaptchaReset] = useState(0);
  const setCaptcha = useCallback((token: string) => setCaptchaToken(token), []);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    const factor = secondFactor.trim();
    try { await api('/auth/login', { json: { email, password, ...(factor ? (/^\d{6}$/.test(factor) ? { totpCode: factor } : { recoveryCode: factor }) : {}), ...(captchaToken ? { captchaToken } : {}) } }); window.location.href = '/dashboard'; } catch (x) { setErr(errorText(x)); setCaptchaReset((n) => n + 1); setBusy(false); }
  }
  return (<main className="wrap"><form onSubmit={submit} className="card" style={{ maxWidth: 440, margin: '0 auto', padding: 36, display: 'grid', gap: 14 }}>
    <h1 style={{ fontSize: 28 }}>Log in</h1>
    <Field label="Email address" id="e" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
    <Field label="Password" id="p" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
    <Field label="Authenticator code or one-time recovery code (staff only)" id="mfa" value={secondFactor} onChange={(e) => setSecondFactor(e.target.value)} autoComplete="one-time-code" />
    <Turnstile onToken={setCaptcha} resetKey={captchaReset} />
    <div style={{ textAlign: 'right' }}><Link href="/forgot-password" className="mut">Forgot your password?</Link></div>
    {err && <Msg kind="error">{err}</Msg>}
    <button className="btn bp" disabled={busy} style={{ minHeight: 52 }}>{busy ? 'Logging in…' : 'Log in'}</button>
    <div className="mut" style={{ textAlign: 'center' }}>New to Doogle? <Link href="/register" style={{ color: '#2339D6', fontWeight: 600 }}>Join free</Link></div>
  </form></main>);
}
