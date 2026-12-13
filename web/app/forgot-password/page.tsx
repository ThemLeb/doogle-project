'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '../../lib/api';
import { Field, Msg } from '../../components/Ui';

export default function ForgotPassword() {
  const [email, setEmail] = useState(''); const [code, setCode] = useState(''); const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false); const [done, setDone] = useState(false); const [error, setError] = useState(''); const [note, setNote] = useState('');
  async function request(e: React.FormEvent) { e.preventDefault(); setError(''); try { const r = await api('/auth/password-reset/request', { json: { email } }); setNote(r.message); setSent(true); } catch (x) { setError(errorText(x)); } }
  async function reset(e: React.FormEvent) { e.preventDefault(); setError(''); try { await api('/auth/password-reset/confirm', { json: { email, code, newPassword: password } }); setDone(true); } catch (x) { setError(errorText(x)); } }
  return <main className="wrap"><section className="card" style={{ maxWidth: 480, margin: '0 auto', padding: 32 }}>
    <h1 style={{ fontSize: 28 }}>Reset your password</h1>
    {done ? <><Msg kind="ok">Password updated. You can now log in with your new password.</Msg><Link className="btn bp" href="/login">Go to login</Link></> : <form onSubmit={sent ? reset : request} style={{ display: 'grid', gap: 14 }}>
      <Field label="Account email" id="reset-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      {sent && <><p className="mut">If an active account exists, a reset code was sent to its email. Codes expire after 10 minutes.</p><Field label="6-digit reset code" id="reset-code" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} required /><Field label="New password (10+ characters, upper and lower case, a number)" id="reset-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></>}
      {note && <Msg kind="warn">{note}</Msg>}{error && <Msg kind="error">{error}</Msg>}
      <button className="btn bp">{sent ? 'Set new password' : 'Send reset code'}</button><Link href="/login" className="mut">Back to login</Link>
    </form>}
  </section></main>;
}
