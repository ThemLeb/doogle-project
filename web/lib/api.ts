export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: { field: string; message: string }[]) { super(message); }
}
/** Calls the Doogle API through the site's own /api proxy (same origin, so the session cookie is sent). */
export async function api<T = any>(path: string, opts: { method?: string; json?: unknown } = {}): Promise<T> {
  const res = await fetch('/api' + path, {
    method: opts.method ?? (opts.json !== undefined ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json' },
    body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
    credentials: 'same-origin', cache: 'no-store',
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Something went wrong', data?.details);
  return data as T;
}
export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.details?.length ? e.details.map((d) => `${d.field}: ${d.message}`).join('. ') : e.message;
  return 'Something went wrong. Please try again.';
}
