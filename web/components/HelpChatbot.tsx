'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';

type Message = { from: 'user' | 'helper'; text: string; links?: { label: string; href: string }[] };

function answer(question: string): Message {
  const q = question.toLowerCase();
  if (/password|log ?in|login|register|sign up|verification code|verify/.test(q)) return { from: 'helper', text: 'For account access, registration, email or mobile verification, and password reset, start from the account page. Never share your password or one-time code with anyone.', links: [{ label: 'Account access', href: '/login' }, { label: 'Contact support', href: '/support' }] };
  if (/profile|portfolio|language|skill|availability/.test(q)) return { from: 'helper', text: 'You can update your profile details and choose whether your external portfolio link is shown to job posters. Only add information you are comfortable sharing.', links: [{ label: 'Edit profile', href: '/profile' }, { label: 'Privacy and data', href: '/account/privacy' }] };
  if (/find work|job|apply|application|seeker/.test(q)) return { from: 'helper', text: 'Browse local opportunities, then review the details and decide whether to apply. Doogle connects users; you choose whether to contact someone and agree to any work.', links: [{ label: 'Find opportunities', href: '/jobs' }, { label: 'Your dashboard', href: '/dashboard' }] };
  if (/post|poster|applicant|hire|task/.test(q)) return { from: 'helper', text: 'Post a task with clear details and review applicants from your dashboard. Doogle helps people connect; you decide whether to contact an applicant and make arrangements.', links: [{ label: 'Post a task', href: '/post' }, { label: 'Your dashboard', href: '/dashboard' }] };
  if (/rating|review/.test(q)) return { from: 'helper', text: 'Reviews are available to eligible participants after a job is marked complete. If you think a review is unfair or inappropriate, report it to support.', links: [{ label: 'Dashboard', href: '/dashboard' }, { label: 'Contact support', href: '/support' }] };
  if (/scam|unsafe|harass|report|block|safety/.test(q)) return { from: 'helper', text: 'Use Doogle’s safety guidance and report the account or interaction through support. You can block another user in your account. This chat is not monitored for emergencies; if you are in immediate danger, contact local emergency services.', links: [{ label: 'Safety guidance', href: '/safety' }, { label: 'Report an issue', href: '/support' }] };
  if (/privacy|delete|data|personal information/.test(q)) return { from: 'helper', text: 'You can review privacy information and submit a data request from the privacy page. Support can help if you cannot access your account.', links: [{ label: 'Privacy and data', href: '/account/privacy' }, { label: 'Contact support', href: '/support' }] };
  return { from: 'helper', text: 'I can point you to Doogle help, but I may not have the answer. Please contact support and describe the issue. Do not send passwords, verification codes, banking PINs, or identity documents in this chat.', links: [{ label: 'Help and support', href: '/support' }, { label: 'Safety guidance', href: '/safety' }] };
}

function HelperAvatar({ size = 34 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 48 48" fill="none" style={{ flex: 'none', filter: 'drop-shadow(0 3px 8px #73f4ef44)' }}>
      <path d="M24 4v5" stroke="#b8ffd0" strokeWidth="3" strokeLinecap="round" />
      <circle cx="24" cy="4" r="3" fill="#ff61bb" />
      <rect x="7" y="11" width="34" height="29" rx="11" fill="url(#doogle-bot-shell)" stroke="#9efff7" strokeWidth="1.5" />
      <path d="M13 11V9a3 3 0 0 1 3-3h16a3 3 0 0 1 3 3v2" fill="#142b38" stroke="#9efff7" strokeWidth="1.5" />
      <rect x="12" y="17" width="24" height="14" rx="7" fill="#08131a" />
      <circle cx="19" cy="24" r="2.4" fill="#73f4ef" />
      <circle cx="29" cy="24" r="2.4" fill="#73f4ef" />
      <path d="M19 34c1.4 1.6 3.1 2.4 5 2.4s3.6-.8 5-2.4" stroke="#d8ff76" strokeWidth="2" strokeLinecap="round" />
      <circle cx="4.5" cy="24" r="2" fill="#ff61bb" />
      <circle cx="43.5" cy="24" r="2" fill="#ff61bb" />
      <defs><linearGradient id="doogle-bot-shell" x1="9" y1="12" x2="39" y2="40" gradientUnits="userSpaceOnUse"><stop stopColor="#73f4ef" /><stop offset="1" stopColor="#b8ffd0" /></linearGradient></defs>
    </svg>
  );
}

export default function HelpChatbot() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<Message[]>([{ from: 'helper', text: 'Hi! I’m Doogle’s automated helper. Ask about profiles, finding or posting work, reviews, privacy, or safety. I can also direct you to a person for help.' }]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: 'nearest' }); }, [messages, open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  function send(event: FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text) return;
    setMessages((current) => [...current, { from: 'user', text }, answer(text)]);
    setInput('');
  }
  return (
    <div style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 1000 }}>
      {open && <section id="doogle-help-chat" role="dialog" aria-label="Doogle automated help" style={{ width: 'min(360px, calc(100vw - 32px))', height: 'min(520px, calc(100dvh - 110px))', marginBottom: 12, background: '#10182a', color: '#eef5ff', border: '1px solid #273651', borderRadius: 18, boxShadow: '0 18px 60px #15234b33', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <header style={{ padding: '14px 16px', background: '#16244a', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}><HelperAvatar size={38} /><span><b>Doogle helper</b><div style={{ fontSize: 12, opacity: .8 }}>Automated · messages stay in this browser</div></span></div>
          <button type="button" aria-label="Close help chat" onClick={() => setOpen(false)} style={{ color: 'inherit', background: 'transparent', border: 0, fontSize: 24, cursor: 'pointer' }}>×</button>
        </header>
        <div aria-live="polite" style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'grid', alignContent: 'start', gap: 10 }}>
          {messages.map((message, index) => <div key={index} style={{ justifySelf: message.from === 'user' ? 'end' : 'start', maxWidth: '90%', background: message.from === 'user' ? '#123039' : '#151f34', color: '#eef5ff', border: '1px solid #ffffff14', borderRadius: 12, padding: 11, whiteSpace: 'pre-wrap' }}>
            <p style={{ margin: 0, fontSize: 14 }}>{message.text}</p>
            {message.links?.map((link) => <div key={link.href}><Link href={link.href} onClick={() => setOpen(false)} style={{ display: 'inline-block', marginTop: 8, color: '#73f4ef', textDecoration: 'underline', fontWeight: 600 }}>{link.label} →</Link></div>)}
          </div>)}
          <div ref={end} />
        </div>
        <form onSubmit={send} style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid #e4e8f3' }}>
          <label htmlFor="doogle-chat-input" className="sr-only">Ask Doogle helper</label>
          <input id="doogle-chat-input" value={input} onChange={(event) => setInput(event.target.value)} maxLength={500} placeholder="What do you need help with?" style={{ minWidth: 0, flex: 1, borderRadius: 10, border: '1px solid #ccd5e6', padding: '10px 12px' }} />
          <button className="btn bp" type="submit" disabled={!input.trim()}>Send</button>
        </form>
      </section>}
      <button type="button" className="btn bp" aria-expanded={open} aria-controls="doogle-help-chat" onClick={() => setOpen((value) => !value)} style={{ borderRadius: 999, boxShadow: '0 8px 24px #17264b33' }}>{open ? <><span aria-hidden="true" style={{ marginRight: 8 }}>×</span>Close help</> : <><HelperAvatar size={30} /><span style={{ marginLeft: 9 }}>Need help?</span></>}</button>
    </div>
  );
}
