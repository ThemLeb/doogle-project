'use client';
import { useEffect, useState } from 'react';
import { api } from './api';
export type Me = { id: string; email: string; accountType: 'job_seeker' | 'job_poster' | 'admin'; fullName: string; roles: string[]; verification: { basic: boolean; identity: boolean } };
export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => { api<Me>('/me').then(setMe).catch(() => setMe(null)).finally(() => setLoading(false)); }, []);
  return { me, loading };
}
