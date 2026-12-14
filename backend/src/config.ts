import { z } from 'zod';
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  SYSTEM_DATABASE_URL: z.string().min(1),
  OTP_SECRET: z.string().min(32, 'OTP_SECRET must be at least 32 characters'),
  MFA_ENCRYPTION_KEY: z.string().regex(/^[a-f0-9]{64}$/i, 'MFA_ENCRYPTION_KEY must be 32 bytes encoded as 64 hexadecimal characters'),
  ALLOWED_ORIGIN: z.string().default('http://localhost:3000'),
  WEB_DIR: z.string().optional(),
  TERMS_VERSION: z.string().default('draft-1'),
  PRIVACY_VERSION: z.string().default('draft-1'),
  TURNSTILE_SECRET: z.string().optional(),
  BULKSMS_TOKEN_ID: z.string().optional(),
  BULKSMS_TOKEN_SECRET: z.string().optional(),
  SMSPORTAL_CLIENT_ID: z.string().optional(),
  SMSPORTAL_API_SECRET: z.string().optional(),
  SMSPORTAL_TEST_MODE: z.enum(['true', 'false']).default('false'),
  AUTH_RATE_MAX: z.coerce.number().default(20),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false'),
});
export type Config = z.infer<typeof schema>;
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => {
  const c = schema.parse(env);
  if (c.NODE_ENV === 'production' && !c.TURNSTILE_SECRET) throw new Error('TURNSTILE_SECRET is required in production');
  return c;
};

