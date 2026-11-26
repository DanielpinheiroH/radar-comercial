import assert from 'node:assert/strict';
import { test } from 'node:test';
process.env.DATABASE_URL = 'postgresql://test:test@localhost/test';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.LOG_LEVEL = 'silent';
const { buildApp } = await import('../src/app.js');

test('health, CORS, security headers and connection shutdown', async () => {
  let closed = false;
  const app = buildApp({ query: async () => ({ rows: [] }), end: async () => { closed = true; } });
  try {
    const response = await app.inject({ url: '/api/health', headers: { origin: 'http://localhost:5173' } });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { status: 'ok' });
    assert.equal(response.headers['access-control-allow-origin'], 'http://localhost:5173');
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    const blocked = await app.inject({ url: '/api/health', headers: { origin: 'https://untrusted.example' } });
    assert.equal(blocked.headers['access-control-allow-origin'], undefined);
    assert.equal((await app.inject('/api/health/database')).statusCode, 200);
    assert.equal((await app.inject('/missing')).statusCode, 404);
  } finally { await app.close(); }
  assert.equal(closed, true);
});
test('database failure returns 503 without leaking internal details; API stays available', async () => {
  const app = buildApp({ query: async () => { throw new Error('secret connection details'); }, end: async () => {} });
  try {
    const response = await app.inject('/api/health/database');
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), { status: 'unavailable' });
    assert.equal((await app.inject('/api/health')).statusCode, 200);
  } finally { await app.close(); }
});
test('global handler hides internal errors', async () => {
  const app = buildApp({ query: async () => ({}), end: async () => {} });
  app.get('/test-error', async () => { throw new Error('sensitive data'); });
  try {
    const response = await app.inject('/test-error');
    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.json(), { error: 'Erro interno do servidor' });
  } finally { await app.close(); }
});
