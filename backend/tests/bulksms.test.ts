import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BulkSmsSender } from '../src/bulksms.js';

test('BulkSMS sender posts to the v1 messages endpoint with Basic auth and a JSON body', async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const fake = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response('[]', { status: 201 }); }) as unknown as typeof fetch;
  await new BulkSmsSender('id123', 'secret456', fake).sendSms('+27821112233', 'Doogle code: 123456.');
  assert.equal(seen!.url, 'https://api.bulksms.com/v1/messages');
  assert.equal(seen!.init.method, 'POST');
  const h = seen!.init.headers as Record<string, string>;
  assert.equal(h.authorization, 'Basic ' + Buffer.from('id123:secret456').toString('base64'));
  assert.deepEqual(JSON.parse(seen!.init.body as string), { to: '+27821112233', body: 'Doogle code: 123456.' });
});
test('BulkSMS errors never leak credentials and bad numbers are refused before any request', async () => {
  const fake = (async () => new Response('{"detail":"unauthorized secret456"}', { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(new BulkSmsSender('id123', 'secret456', fake).sendSms('+27821112233', 'x'), (e: Error) => /401/.test(e.message) && !/secret456|id123/.test(e.message));
  let called = false;
  const spy = (async () => { called = true; return new Response('', { status: 201 }); }) as unknown as typeof fetch;
  await assert.rejects(new BulkSmsSender('a', 'b', spy).sendSms('0821112233', 'x'));
  assert.equal(called, false);
});
