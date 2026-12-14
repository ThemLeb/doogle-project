'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '../lib/api';
import { useMe } from '../lib/useMe';
import NotificationCenter from './NotificationCenter';
export function Brand({ size = 30 }: { size?: number }) {
  return <Link className="brand" href="/" style={{ fontSize: size }}><i style={{ width: size * 1.45, height: size * 1.45, fontSize: size * 0.85 }}>D</i><span>Doogle</span></Link>;
}
export default function Nav() {
  const { me } = useMe(); const router = useRouter();
  return (
    <header className="top">
      <Brand />
      <nav><Link href="/jobs">Find opportunities</Link><Link href="/post">Post a job</Link>{me && <Link href="/profile">Profile</Link>}{me && <Link href="/messages">Messages</Link>}<Link href="/#how">How it works</Link>{me?.roles?.length ? <Link href="/admin">Staff</Link> : null}{me?.roles?.includes('super_admin') ? <Link href="/admin/security">Admin security</Link> : null}</nav>
      <div className="top-actions">
        {me && <NotificationCenter enabled={Boolean(me)} />}
        {me ? (<><Link className="btn bs messages-quick" href="/messages">Messages</Link><Link className="btn bs" href="/dashboard">Dashboard</Link><button className="btn bp" onClick={async () => { await api('/auth/logout', { method: 'POST', json: {} }); router.push('/'); router.refresh(); location.reload(); }}>Log out</button></>)
          : (<><Link className="btn bs" href="/login">Log in</Link><Link className="btn bp" href="/register">Join free</Link></>)}
      </div>
    </header>
  );
}
