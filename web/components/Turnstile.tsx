'use client';
import { useCallback, useEffect, useRef } from 'react';
declare global { interface Window { turnstile?: { render: (el: HTMLElement, options: { sitekey: string; theme?: string; callback: (token: string) => void; 'expired-callback'?: () => void; 'error-callback'?: () => void }) => string; reset: (id?: string) => void } } }
export default function Turnstile({ onToken, resetKey = 0 }: { onToken: (token: string) => void; resetKey?: number }) {
  const ref = useRef<HTMLDivElement>(null); const id = useRef<string | undefined>(undefined); const sitekey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const token = useCallback((value: string) => onToken(value), [onToken]);
  useEffect(() => {
    if (!sitekey || !ref.current) return;
    let dead = false; const render = () => { if (!dead && window.turnstile && ref.current && !id.current) id.current = window.turnstile.render(ref.current, { sitekey, theme: 'dark', callback: token, 'expired-callback': () => token(''), 'error-callback': () => token('') }); };
    const existing = document.querySelector<HTMLScriptElement>('script[data-doogle-turnstile]');
    if (existing) { existing.addEventListener('load', render); render(); } else { const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true; s.defer = true; s.dataset.doogleTurnstile = 'true'; s.addEventListener('load', render); document.head.appendChild(s); }
    return () => { dead = true; };
  }, [sitekey, token]);
  useEffect(() => { if (resetKey && id.current && window.turnstile) { token(''); window.turnstile.reset(id.current); } }, [resetKey, token]);
  if (!sitekey) return null;
  return <div ref={ref} aria-label="Bot protection" />;
}
