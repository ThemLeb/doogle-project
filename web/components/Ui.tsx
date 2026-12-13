import type { InputHTMLAttributes, ReactNode } from 'react';
export const Field = ({ label, id, ...p }: { label: string; id: string } & InputHTMLAttributes<HTMLInputElement>) => (
  <div className="field"><label htmlFor={id}>{label}</label><input id={id} {...p} /></div>
);
export const Msg = ({ kind, children }: { kind: 'error' | 'ok' | 'warn'; children: ReactNode }) => (
  <div role={kind === 'error' ? 'alert' : 'status'} className={kind === 'ok' ? 'safebox' : 'warnbox'} style={kind === 'error' ? { background: '#FDE8E8', color: '#A12222' } : undefined}>{children}</div>
);
