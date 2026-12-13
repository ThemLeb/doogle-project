// BulkSMS JSON REST API (https://api.bulksms.com/v1): HTTP Basic auth with an API token id and secret. Credentials come from the environment only.
export class BulkSmsSender {
  constructor(
    private tokenId: string,
    private tokenSecret: string,
    private fetchFn: typeof fetch = fetch,
    private baseUrl = 'https://api.bulksms.com/v1',
  ) {}
  async sendSms(to: string, text: string): Promise<void> {
    if (!/^\+[0-9]{9,15}$/.test(to)) throw new Error('Invalid destination number');
    const res = await this.fetchFn(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Basic ' + Buffer.from(`${this.tokenId}:${this.tokenSecret}`).toString('base64') },
      body: JSON.stringify({ to, body: text }),
    });
    if (!res.ok) throw new Error(`BulkSMS request failed with status ${res.status}`); // never include the response or credentials in errors
  }
}
