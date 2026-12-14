import './globals.css';
import type { ReactNode } from 'react';
import Link from 'next/link';
import Nav from '../components/Nav';
export const metadata = { title: 'Doogle: Opportunities find you', description: 'Free, local odd jobs across South Africa.' };
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body><div className="pg"><Nav />{children}
        <footer className="wrap" style={{ paddingTop: 0 }}><div className="mut" style={{ borderTop: '1px solid #E4E8F3', paddingTop: 20, fontSize: 14 }}>Doogle is free for job seekers and job posters. Doogle will never ask you to pay to apply for a job. <Link href="/safety">Safety</Link> · <Link href="/support">Support</Link> · <Link href="/account/privacy">Privacy &amp; data</Link> · <a href="mailto:support@atlastechnologygroup.co.za">support@atlastechnologygroup.co.za</a></div></footer>
      </div></body>
    </html>
  );
}
