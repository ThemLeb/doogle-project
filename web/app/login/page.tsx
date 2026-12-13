'use client';
import { useCallback, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../lib/api';
import { Field, Msg } from '../../components/Ui';
import Turnstile from '../../components/Turnstile';
import { getPasskey, type WebAuthnRequestOptions } from '../../lib/webauthn';
export default function Login() {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [captchaToken, setCaptchaToken] = useState(''); const [captchaReset, setCaptchaReset] = useState(0); const [challenge, setChallenge] = useState(''); const [authenticatorCode, setAuthenticatorCode] = useState(''); const [enrollmentRequired, setEnrollmentRequired] = useState(false); const [setupSecret, setSetupSecret] = useState(''); const [passkeyAvailable, setPasskeyAvailable] = useState(false); const [passkeyOptions, setPasskeyOptions] = useState<WebAuthnRequestOptions | null>(null);
  const setCaptcha = useCallback((token: string) => setCaptchaToken(token), []);
  async function usePasskey() {
    if (!challenge || !passkeyOptions) return;
    setErr(''); setBusy(true);
    try {
      const credential = await getPasskey(passkeyOptions);
      await api('/auth/webauthn/verify', { json: { loginChallenge: challenge, webauthnChallenge: passkeyOptions.challenge, credential } });
      window.location.href = '/dashboard';
    } catch (x) { setErr(errorText(x)); setBusy(false); }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      if (challenge) { await api(enrollmentRequired ? '/auth/totp/enroll/confirm' : '/auth/totp/verify', { json: { challenge, code: authenticatorCode } }); window.location.href = '/dashboard'; return; }
      const result = await api<{ mfaRequired?: boolean; enrollmentRequired?: boolean; passkeyAvailable?: boolean; challenge?: string }>('/auth/login', { json: { email, password, ...(captchaToken ? { captchaToken } : {}) } });
      if (result.mfaRequired && result.challenge) {
        setEnrollmentRequired(result.enrollmentRequired === true);
        setPasskeyAvailable(result.passkeyAvailable === true);
        if (result.enrollmentRequired) {
          const setup = await api<{ secret: string }>('/auth/totp/enroll', { json: { challenge: result.challenge } });
          setSetupSecret(setup.secret);
        }
        let options: WebAuthnRequestOptions | null = null;
        if (result.passkeyAvailable) {
          try { options = await api<WebAuthnRequestOptions>('/auth/webauthn/options', { method: 'POST', json: { challenge: result.challenge } }); }
          catch { setErr('Passkey sign-in could not start. You can use your authenticator code below.'); }
        }
        setPasskeyOptions(options); setChallenge(result.challenge); setPassword('');
        setBusy(false); return;
      }
      window.location.href = '/dashboard';
    } catch (x) { setErr(errorText(x)); if (!challenge) setCaptchaReset((n) => n + 1); setBusy(false); }
  }
  return (<main className="wrap"><form onSubmit={submit} className="card" style={{ maxWidth: 440, margin: '0 auto', padding: 36, display: 'grid', gap: 14 }}>
    <h1 style={{ fontSize: 28 }}>Log in</h1>
    <Field label="Email address" id="e" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required readOnly={Boolean(challenge)} />
    {!challenge ? <>
      <Field label="Password" id="p" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      <Turnstile onToken={setCaptcha} resetKey={captchaReset} />
      <div style={{ textAlign: 'right' }}><Link href="/forgot-password" className="mut">Forgot your password?</Link></div>
    </> : <>
      {enrollmentRequired && <section className="card" style={{ padding: 16, background: '#F5F7FF' }}><strong>Set up your authenticator app</strong><p className="mut">Add this Doogle account in an authenticator app, then enter the six-digit code it shows. Keep this setup key private.</p><code style={{ display: 'block', overflowWrap: 'anywhere', padding: 10, background: '#fff', borderRadius: 8 }}>{setupSecret || 'Preparing secure setup…'}</code></section>}
      <div className="field"><label htmlFor="authenticator-code">Authenticator code</label><input id="authenticator-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={authenticatorCode} onChange={(e) => setAuthenticatorCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required /><small className="mut">{enrollmentRequired ? 'Enter the code generated after adding the setup key.' : 'Enter the current six-digit code from your authenticator app.'}</small></div>
      </>}
    {err && <Msg kind="error">{err}</Msg>}
    <button className="btn bp" disabled={busy || (Boolean(challenge) && (authenticatorCode.length !== 6 || (enrollmentRequired && !setupSecret)))} style={{ minHeight: 52 }}>{busy ? 'Checking…' : enrollmentRequired ? 'Confirm authenticator and continue' : challenge ? 'Verify and continue' : 'Log in'}</button>
    {challenge && passkeyAvailable && passkeyOptions && <button className="btn bs" type="button" disabled={busy} onClick={() => void usePasskey()}>{busy ? 'Waiting for your passkey…' : 'Use a passkey'}</button>}
    {challenge && <button className="btn bs" type="button" onClick={() => { setChallenge(''); setAuthenticatorCode(''); setEnrollmentRequired(false); setSetupSecret(''); setPasskeyAvailable(false); setPasskeyOptions(null); setErr(''); }}>Cancel security check</button>}
    <div className="mut" style={{ textAlign: 'center' }}>New to Doogle? <Link href="/register" style={{ color: '#2339D6', fontWeight: 600 }}>Join free</Link></div>
  </form></main>);
}
