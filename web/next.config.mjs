// The browser only talks to this site. /api/* is forwarded to the Doogle API, so cookies stay on one origin (SameSite=Strict works).
import { fileURLToPath } from 'node:url';

const API_URL = process.env.API_URL || (process.env.API_HOSTPORT ? `http://${process.env.API_HOSTPORT}` : 'http://localhost:4001');
const WEB_ROOT = fileURLToPath(new URL('.', import.meta.url));
export default {
  poweredByHeader: false,
  turbopack: { root: WEB_ROOT },
  outputFileTracingRoot: WEB_ROOT,
  async rewrites() { return [{ source: '/api/:path*', destination: `${API_URL}/:path*` }]; },
  async headers() { return [{ source: '/:path*', headers: [
    { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'X-Frame-Options', value: 'DENY' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' }, { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  ] }]; },
};

