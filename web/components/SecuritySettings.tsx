'use client';

import { useEffect, useState } from 'react';
import { api, errorText } from '../lib/api';
import { Field, Msg } from './Ui';
import { createPasskey, getPasskey, type WebAuthnCreationOptions, type WebAuthnRequestOptions } from '../lib/webauthn';

type Status = { enabled: boolean; pending: boolean };
type Passkey = { id: string; name: string; createdAt: string; lastUsedAt: string | null };
export default function SecuritySettings({ isSuperAdmin = false }: { isSuperAdmin?: boolean }) {
  const [status, setStatus] = useState<Status>({ enabled: false, pending: false });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [passkeyName, setPasskeyName] = useState('Doogle passkey');
  const [registrationOptions, setRegistrationOptions] = useState<WebAuthnCreationOptions | null>(null);
  const [ownerProofOptions, setOwnerProofOptions] = useState<WebAuthnRequestOptions | null>(null);
  const [ownerProofToken, setOwnerProofToken] = useState('');
  const [ownerProofExpiresAt, setOwnerProofExpiresAt] = useState('');
  async function refresh() { setStatus(await api<Status>('/me/mfa/totp')); }
  async function refreshPasskeys() { if (isSuperAdmin) setPasskeys(await api<Passkey[]>('/me/mfa/passkeys')); }
  useEffect(() => { refresh().catch((e) => setError(errorText(e))); if (isSuperAdmin) refreshPasskeys().catch((e) => setError(errorText(e))); }, [isSuperAdmin]);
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
  async function preparePasskey() {
    setError(''); setNotice(''); setBusy(true);
    try {
      const options = await api<WebAuthnCreationOptions>('/me/mfa/passkeys/register/options', { method: 'POST', json: {} });
      setRegistrationOptions(options); setNotice('Setup is ready. Select Create passkey to open your device prompt.');
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function registerPasskey() {
    if (!registrationOptions) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const credential = await createPasskey(registrationOptions);
      await api('/me/mfa/passkeys/register/verify', { method: 'POST', json: { challenge: registrationOptions.challenge, credential, name: passkeyName } });
      setRegistrationOptions(null);
      setNotice('Passkey added. Store access to this credential safely and keep your authenticator fallback available.');
      await refreshPasskeys();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function prepareOwnerProof() {
    setError(''); setNotice(''); setOwnerProofToken(''); setBusy(true);
    try {
      const options = await api<WebAuthnRequestOptions>('/me/owner-proof/options', { method: 'POST', json: {} });
      setOwnerProofOptions(options); setNotice('Confirm with your passkey to issue a five-minute ownership proof.');
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function revealOwnerProof() {
    if (!ownerProofOptions) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const credential = await getPasskey(ownerProofOptions);
      const result = await api<{ proof: string; expiresAt: string }>('/me/owner-proof', { method: 'POST', json: { challenge: ownerProofOptions.challenge, credential } });
      setOwnerProofOptions(null); setOwnerProofToken(result.proof); setOwnerProofExpiresAt(result.expiresAt);
      setNotice('Ownership proof created. It expires in five minutes and is visible only in this page session.');
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  async function copyOwnerProof() {
    try { await navigator.clipboard.writeText(ownerProofToken); setNotice('Proof copied. Share it only with the person who requested verification.'); }
    catch { setNotice('Copy is unavailable in this browser. Select and copy the proof manually.'); }
  }
  async function revokePasskey(id: string) {
    if (!window.confirm('Remove this passkey from your owner account?')) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      await api('/me/mfa/passkeys/' + id, { method: 'DELETE' });
      setNotice('Passkey removed.'); await refreshPasskeys();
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
    {isSuperAdmin && <div className="safebox" style={{ display: 'grid', gap: 10 }}>
      <div><b>Owner passkeys</b><p className="mut">Passkeys verify the Doogle origin and require device user verification. Register at least two independent passkeys and keep TOTP available as a fallback.</p></div>
      {passkeys.map((key) => <div key={key.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span><b>{key.name}</b><small className="mut" style={{ display: 'block' }}>Added {new Date(key.createdAt).toLocaleDateString()}</small></span>
        <button className="btn bs" type="button" disabled={busy} onClick={() => void revokePasskey(key.id)}>Remove</button>
      </div>)}
      <Field label="Name for this passkey" id="owner-passkey-name" value={passkeyName} onChange={(e) => setPasskeyName(e.target.value.slice(0, 80))} />
      {!registrationOptions
        ? <button className="btn bp" type="button" disabled={busy || !status.enabled || !passkeyName.trim()} onClick={() => void preparePasskey()}>{busy ? 'Preparing…' : 'Prepare passkey'}</button>
        : <><button className="btn bp" type="button" disabled={busy || !passkeyName.trim()} onClick={() => void registerPasskey()}>{busy ? 'Waiting for your device…' : 'Create passkey'}</button><button className="btn bs" type="button" disabled={busy} onClick={() => setRegistrationOptions(null)}>Cancel setup</button></>}
      {!status.enabled && <small className="mut">Enable your authenticator before adding a passkey.</small>}
    </div>}
    {isSuperAdmin && <div className="safebox" style={{ display: 'grid', gap: 10 }}>
      <div><b>Show ownership on demand</b><p className="mut">Your ownership is not shown during normal use. When requested, confirm with a registered passkey to create a signed proof valid for five minutes. The proof contains your name and owner role, not your email or account ID.</p></div>
      {!ownerProofOptions
        ? <button className="btn bs" type="button" disabled={busy || !passkeys.length} onClick={() => void prepareOwnerProof()}>{busy ? 'Preparing…' : 'Prepare ownership proof'}</button>
        : <><button className="btn bp" type="button" disabled={busy} onClick={() => void revealOwnerProof()}>{busy ? 'Waiting for your passkey…' : 'Confirm and show owner proof'}</button><button className="btn bs" type="button" disabled={busy} onClick={() => setOwnerProofOptions(null)}>Cancel</button></>}
      {!passkeys.length && <small className="mut">Register an owner passkey before requesting proof.</small>}
      {ownerProofToken && <><label htmlFor="owner-proof-token">Short-lived signed proof (expires {new Date(ownerProofExpiresAt).toLocaleTimeString()})</label><textarea id="owner-proof-token" readOnly value={ownerProofToken} rows={4} style={{ width: '100%', overflowWrap: 'anywhere' }} /><button className="btn bs" type="button" onClick={() => void copyOwnerProof()}>Copy proof</button><a href="/verify-owner" className="mut">Open Doogle’s public proof verifier</a></>}
    </div>}
    {status.enabled ? <>
      <span className="tag ok">Authenticator enabled</span>
      {!isSuperAdmin ? <>
        <Field label="Current password" id="mfa-disable-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Field label="Current authenticator code" id="mfa-disable-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <button className="btn bs" type="button" disabled={busy || code.length !== 6 || !password} onClick={() => void disable()}>{busy ? 'Working…' : 'Disable authenticator'}</button>
      </> : <small className="mut">Owner authenticator changes require the audited recovery process.</small>}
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
