'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../../lib/api';
import { useMe } from '../../../lib/useMe';
import { Field, Msg } from '../../../components/Ui';

type Setup = { secret: string; otpauthUrl: string };
export default function AdminSecurityPage() {
  const { me, loading } = useMe();
  const [setup, setSetup] = useState<Setup | null>(null); const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]); const [error, setError] = useState(''); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const call = async (path: string, body?: unknown) => {
    setError(''); setNote(''); setBusy(true);
    try { const result = await api<{ secret?: string; otpauthUrl?: string; recoveryCodes?: string[]; message?: string }>(path, { method: 'POST', json: body ?? {} });
      if (result.secret && result.otpauthUrl) setSetup({ secret: result.secret, otpauthUrl: result.otpauthUrl });
      if (result.recoveryCodes) setRecoveryCodes(result.recoveryCodes);
      if (result.message) setNote(result.message);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  if (loading) return <main className="wrap">Loading…</main>;
  if (!me) return <main className="wrap"><div className="card">Please <Link href="/login">log in</Link>.</div></main>;
  if (!me.roles.includes('super_admin')) return <main className="wrap"><div className="card">Super-admin access required.</div></main>;
  return <main className="wrap" style={{ display: 'grid', gap: 18, maxWidth: 760 }}>
    <header><p className="eyebrow">RESTRICTED ADMIN</p><h1>Authenticator and recovery</h1><p className="mut">Your personal account email is used for password recovery. Email is not a second factor. Super-admin sign-ins require an authenticator code or a one-time recovery code.</p></header>
    {error && <Msg kind="error">{error}</Msg>}{note && <Msg kind="ok">{note}</Msg>}
    <section className="card" style={{ padding: 24, display: 'grid', gap: 14 }}>
      <h2>Set up or replace your authenticator</h2><p className="mut">This action requires a recent super-admin login with your current authenticator or a recovery code.</p>
      <button className="btn bs" disabled={busy} onClick={() => void call('/auth/admin-mfa/setup')}>Create setup secret</button>
      {setup && <div className="safebox"><p>Add this secret to an authenticator app for the Doogle account:</p><p><b>Secret:</b> <code>{setup.secret}</code></p><p className="mut">You can also enter the provisioning URI in an authenticator app: <code style={{ overflowWrap: 'anywhere' }}>{setup.otpauthUrl}</code></p>
        <form onSubmit={(e) => { e.preventDefault(); void call('/auth/admin-mfa/confirm', { code }); }} style={{ display: 'grid', gap: 12 }}><Field label="Current six-digit authenticator code" id="totp-confirm" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required /><button className="btn bp" disabled={busy}>Confirm authenticator</button></form></div>}
      {recoveryCodes.length > 0 && <div className="warnbox"><b>Save these one-time recovery codes now.</b><p>Email recovery can reset your password but cannot replace this second factor.</p><pre style={{ whiteSpace: 'pre-wrap' }}>{recoveryCodes.join('\n')}</pre><Link href="/login">Log in again with your new authenticator</Link></div>}
      {!setup && <button className="btn bs" disabled={busy} onClick={() => void call('/auth/admin-mfa/recovery-codes')}>Rotate recovery codes</button>}
    </section>
  </main>;
}
