// Integration points. Real providers (email, SMS, CAPTCHA) are NOT configured yet: see docs/INTEGRATIONS.md.
export interface Notifier { sendEmail(to: string, subject: string, text: string): Promise<void>; sendSms(to: string, text: string): Promise<void>; }
export type Captcha = (token: string | undefined, ip: string | undefined) => Promise<boolean>;

/** Development only: prints messages instead of sending them. */
export class ConsoleNotifier implements Notifier {
  async sendEmail(to: string, subject: string, text: string) { console.log(`[dev email] to=${to} subject=${subject}\n${text}`); }
  async sendSms(to: string, text: string) { console.log(`[dev sms] to=${to}\n${text}`); }
}
/** Used by tests. */
export class MemoryNotifier implements Notifier {
  outbox: { channel: 'email' | 'sms'; to: string; subject?: string; text: string }[] = [];
  async sendEmail(to: string, subject: string, text: string) { this.outbox.push({ channel: 'email', to, subject, text }); }
  async sendSms(to: string, text: string) { this.outbox.push({ channel: 'sms', to, text }); }
}
export const turnstile = (secret: string): Captcha => async (token, ip) => {
  if (!token) return false;
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
  });
  return ((await r.json()) as { success?: boolean }).success === true;
};
export const allowAllCaptcha: Captcha = async () => true; // never use in production (config refuses to start without a secret)
