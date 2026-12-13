'use client';

import { useEffect, useState } from 'react';
import { api, errorText } from '../lib/api';
import { Field, Msg } from './Ui';

type Status = { enabled: boolean; pending: boolean };
export default function SecuritySettings() {
  const [status, setStatus] = useState<Status>({ enabled: false, pending: false });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  async function refresh() { setStatus(await api<Status>('/me/mfa/totp')); }
  useEffect(() => { refresh().catch((e) => setError(errorText(e))); }, []);
  async function start() {
    setError(''); setNotice(''); setBusy(true);
    try {
      const result = await api<{ secret: string; expiresInSeconds: number }>('/me/mfa/totp/enroll', { method: 'POST', json: { password } });
      setSecret(result.secret); setCode(''); setNotice('Add this setup key to your authenticator app, then verify it below.');
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function confirm() {
    setError(''); setNotice(''); setBusy(true);
    try {
      await api('/me/mfa/totp/confirm', { method: 'POST', json: { code } });
      setSecret(''); setCode(''); setPassword(''); setNotice('Authenticator sign-in is enabled. Keep your authenticator device safe.');
      await refresh();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function disable() {
    setError(''); setNotice(''); setBusy(true);
    try {
      await api('/me/mfa/totp/disable', { method: 'POST', json: { password, code } });
      setPassword(''); setCode(''); setNotice('Authenticator sign-in is disabled.'); await refresh();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  return <section style={{ display: 'grid', gap: 12 }}>
    <p className="mut">Use an authenticator app for a six-digit sign-in code. Doogle encrypts the setup key in its database. This is not a passkey; protect your authenticator device and keep a separate secure recovery method.</p>
    {error && <Msg kind="error">{error}</Msg>}{notice && <Msg kind="ok">{notice}</Msg>}
    {status.enabled ? <>
      <span className="tag ok">Authenticator enabled</span>
      <Field label="Current password" id="mfa-disable-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <Field label="Current authenticator code" id="mfa-disable-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      <button className="btn bs" type="button" disabled={busy || code.length !== 6 || !password} onClick={() => void disable()}>{busy ? 'Working…' : 'Disable authenticator'}</button>
      <small className="mut">Owner accounts must use the audited recovery process to change MFA.</small>
    </> : <>
      {!secret ? <>
        <span className="tag warn">{status.pending ? 'Setup started; verify or start again' : 'Authenticator not enabled'}</span>
        <Field label="Current password" id="mfa-enroll-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className="btn bp" type="button" disabled={busy || !password} onClick={() => void start()}>{busy ? 'Starting…' : 'Set up authenticator'}</button>
      </> : <>
        <div className="safebox"><b>One-time setup key</b><p className="mut">Enter this key in your authenticator app. Keep it private; it will be hidden after setup.</p><code style={{ wordBreak: 'break-all', userSelect: 'all' }}>{secret}</code></div>
        <Field label="Six-digit code from your app" id="mfa-confirm-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <button className="btn bp" type="button" disabled={busy || code.length !== 6} onClick={() => void confirm()}>{busy ? 'Verifying…' : 'Verify and enable'}</button>
      </>}
    </>}
  </section>;
}
