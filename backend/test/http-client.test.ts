import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiUrl, createHttpClient, ApiError, NETWORK_ERROR, LOGIN_ERROR, INTERNAL_ERROR } from '../../frontend/src/http.js';

test('API prefix appears once for relative and production URLs', () => {
  assert.equal(apiUrl('/api/', '/auth/login'), '/api/auth/login');
  assert.equal(apiUrl('/api', '/api/auth/login'), '/api/auth/login');
  assert.equal(apiUrl('https://api.example.com/api/', '/auth/me'), 'https://api.example.com/api/auth/me');
});
test('client includes cookies and CSRF header without changing origin', async () => {
  const client = createHttpClient('/api', () => {}, async (url, options) => {
    assert.equal(url, '/api/auth/login');
    assert.equal(options?.credentials, 'include');
    assert.equal(new Headers(options?.headers).get('x-radar-csrf'), '1');
    assert.equal(new Headers(options?.headers).get('content-type'), 'application/json');
    assert.equal(new Headers(options?.headers).get('origin'), null);
    return Response.json({ ok: true });
  });
  assert.deepEqual(await client('/auth/login', { method: 'POST', body: '{}' }), { ok: true });
});
test('network failures and timeouts never expose technical messages', async () => {
  for (const failure of [new TypeError('Failed to fetch'), new DOMException('Timeout', 'TimeoutError')]) {
    const client = createHttpClient('/api', () => {}, async () => { throw failure; });
    await assert.rejects(client('/auth/me'), error => error instanceof ApiError && error.message === NETWORK_ERROR);
  }
});
test('invalid credentials, session expiry, proxy failure and internal errors use Portuguese', async () => {
  let expired = 0;
  const client = (status: number) => createHttpClient('/api', () => { expired++; }, async () => new Response('technical response', { status }));
  await assert.rejects(client(401)('/auth/login'), { message: LOGIN_ERROR });
  assert.equal(expired, 0);
  await assert.rejects(client(401)('/auth/me'), { message: 'Sua sessão expirou. Entre novamente.' });
  assert.equal(expired, 1);
  for (const status of [502, 503, 504]) await assert.rejects(client(status)('/auth/login'), { message: NETWORK_ERROR });
  await assert.rejects(client(500)('/auth/login'), { message: INTERNAL_ERROR });
  await assert.rejects(client(200)('/auth/login'), { message: INTERNAL_ERROR });
});
test('validation and permission feedback from API is preserved', async () => {
  const client = createHttpClient('/api', () => {}, async () => Response.json({ error: 'Acesso não permitido.' }, { status: 403 }));
  await assert.rejects(client('/usuarios'), { message: 'Acesso não permitido.' });
});
