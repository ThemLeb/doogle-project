'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from './api';
export type Reference = { provinces: { id: number; name: string }[]; categories: { id: number; name: string }[]; skills: { id: number; name: string; categoryId: number }[] };
/** Loads provinces, categories and skills from the API, and reports why if that fails. */
export function useReference() {
  const [ref, setRef] = useState<Reference | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => { setError(''); api<Reference>('/reference').then(setRef).catch((e) => setError(errorText(e))); }, []);
  useEffect(() => { reload(); }, [reload]);
  return { ref, error, reload };
}
