'use client';

import { useState } from 'react';
import { api, errorText } from '../../lib/api';
import { Msg } from '../../components/Ui';

type VerifiedProof = { verified: true; owner: string; role: string; issuedAt: string; expiresAt: string };
export default function VerifyOwner() {
  const [proof, setProof] = useState('');
  const [result, setResult] = useState<VerifiedProof | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function verify(event: React.FormEvent) {
    event.preventDefault(); setError(''); setResult(null); setBusy(true);
    try {
      setResult(await api<VerifiedProof>('/owner-proof/verify', { method: 'POST', json: { proof: proof.trim() } }));
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  return <main className="wrap"><section className="card" style={{ maxWidth: 620, margin: '0 auto', padding: 32, display: 'grid', gap: 14 }}>
    <h1 style={{ fontSize: 28 }}>Verify Doogle ownership</h1>
    <p className="mut">Paste the short-lived proof shared by the owner. Doogle checks its signature, expiry, and current owner status. The proof is not kept in your browser history.</p>
    <form onSubmit={verify} style={{ display: 'grid', gap: 12 }}>
      <label htmlFor="proof-token">Signed ownership proof</label>
      <textarea id="proof-token" value={proof} onChange={(e) => { setProof(e.target.value); setResult(null); }} required minLength={50} maxLength={3000} rows={5} style={{ width: '100%', overflowWrap: 'anywhere' }} />
      <button className="btn bp" disabled={busy || !proof.trim()}>{busy ? 'Checking…' : 'Verify proof'}</button>
    </form>
    {error && <Msg kind="error">{error}</Msg>}
    {result?.verified && <div className="safebox" role="status" style={{ display: 'grid', gap: 6 }}>
      <strong>Ownership verified</strong>
      <span>{result.owner} is the current {result.role}.</span>
      <small className="mut">Valid until {new Date(result.expiresAt).toLocaleString()}.</small>
    </div>}
  </section></main>;
}
