'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useMe } from '../../lib/useMe';
import ProfileDetails from '../../components/ProfileDetails';
import ProfileSkills from '../../components/ProfileSkills';
import ProfileVerification from '../../components/ProfileVerification';
import SecuritySettings from '../../components/SecuritySettings';
const TABS = [['details', 'Personal details'], ['skills', 'Skills and preferences'], ['verify', 'Verification'], ['security', 'Security']] as const;
export default function Profile() {
  const { me, loading } = useMe(); const [tab, setTab] = useState<(typeof TABS)[number][0]>('details');
  if (loading) return <main className="wrap">Loading…</main>;
  if (!me) return <main className="wrap"><div className="card">Please <Link href="/login" style={{ color: '#2339D6', fontWeight: 600 }}>log in</Link>.</div></main>;
  return (<main className="wrap"><div className="card" style={{ maxWidth: 720, margin: '0 auto', padding: 32, display: 'grid', gap: 16 }}>
    <h1 style={{ fontSize: 30 }}>Your profile</h1>
    <div role="tablist" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} type="button" className={tab === id ? 'btn bp' : 'btn bs'} onClick={() => setTab(id)}>
        {label}{id === 'verify' && me.verification?.identity ? ' ✓' : ''}</button>)}
    </div>
    {tab === 'details' && <ProfileDetails />}
    {tab === 'skills' && <ProfileSkills />}
    {tab === 'verify' && <ProfileVerification />}
    {tab === 'security' && <SecuritySettings isSuperAdmin={me.roles.includes('super_admin')} />}
    <Link href="/account/privacy" className="mut">Privacy and data requests</Link>
  </div></main>);
}
