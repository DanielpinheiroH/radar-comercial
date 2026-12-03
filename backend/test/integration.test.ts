import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from 'dotenv';
if(process.env.RADAR_SKIP_ENV_FILE!=='1') config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
process.env.LOG_LEVEL = 'silent';
process.env.CORS_ORIGINS = 'http://localhost:5174';
const { buildApp } = await import('../src/app.js');
const { seedExecutivos, seedAdmin, seedConfig } = await import('../src/seeds.js');
const { hashToken } = await import('../src/security.js');
const password = 'Fictitious-test-password-2026';

test('Etapa 02: integração PostgreSQL isolada', { timeout: 180000 }, async t => {
  const url = process.env.TEST_DATABASE_URL;
  assert.ok(url, 'Configure TEST_DATABASE_URL para um banco isolado terminado em _test.');
  assert.match(new URL(url).pathname, /_test$/);
  assert.notEqual(new URL(url).pathname, new URL(process.env.DATABASE_URL!).pathname);
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const bootstrap = new pg.Pool({ connectionString: url });
  await bootstrap.query(`CREATE SCHEMA "${schema}"`);
  await bootstrap.end();
  const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 10 });
  const directory = new URL('../../database/migrations/', import.meta.url);
  for (const name of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()) await pool.query(await readFile(new URL(name, directory), 'utf8'));
  const app = buildApp(pool);
  let ip = 10;
  const request = (method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown, cookie?: string, custom?: Record<string, string>) => app.inject({ method, url: `/api${path}`, remoteAddress: `127.0.1.${ip++ % 240 + 1}`, headers: { origin: 'http://localhost:5174', 'x-radar-csrf': '1', ...(cookie ? { cookie } : {}), ...custom }, ...(body !== undefined ? { payload: body as object } : {}) });
  const login = async (email: string, senha = password) => { const result = await request('POST', '/auth/login', { email, senha }); assert.equal(result.statusCode, 200, result.body); return String(result.headers['set-cookie']).split(';')[0]!; };
  const createUser = async (admin: string, email: string, perfil = 'GESTOR', executivo_id: string | null = null, ativo = true) => {
    const result = await request('POST', '/usuarios', { nome: 'Pessoa de teste', email, perfil, executivo_id, ativo, senha: password }, admin);
    assert.equal(result.statusCode, 201, result.body); return result.json();
  };
  try {
    await t.test('seeds: inserção, idempotência, preservação de dados, status e senha', async () => {
      const data = [{ nome: 'Alfa Teste', email: 'ALFA@example.com' }, { nome: 'Beta Teste', email: 'beta@example.com' }];
      assert.deepEqual(await seedExecutivos(pool, data), { inserted: 2, ignored: 0 });
      await pool.query("UPDATE executivos SET nome='Nome editado',ativo=false WHERE email='alfa@example.com'");
      assert.deepEqual(await seedExecutivos(pool, data), { inserted: 0, ignored: 2 });
      assert.deepEqual((await pool.query("SELECT nome,ativo FROM executivos WHERE email='alfa@example.com'")).rows[0], { nome: 'Nome editado', ativo: false });
      await assert.rejects(seedExecutivos(pool, [...data, data[0]]));
      await assert.rejects(seedExecutivos(pool, [{ nome: '', email: 'invalid' }]));
      assert.equal((await seedAdmin(pool, { nome: 'Admin Teste', email: 'admin@example.com', senha: password })).inserted, 1);
      const before = (await pool.query("SELECT senha_hash FROM usuarios WHERE email='admin@example.com'")).rows[0].senha_hash;
      assert.equal((await seedAdmin(pool, { nome: 'Outro nome', email: 'admin@example.com', senha: 'Different-valid-password' })).ignored, 1);
      assert.equal((await pool.query("SELECT senha_hash FROM usuarios WHERE email='admin@example.com'")).rows[0].senha_hash, before);
      await assert.rejects(seedAdmin(pool, { nome: 'Teste', email: 'short@example.com', senha: 'short' }));
      assert.equal((await seedConfig(pool, 'cc@example.com')).inserted, 1);
      await pool.query("UPDATE configuracoes SET email_base_cc='edited@example.com'");
      assert.equal((await seedConfig(pool, 'cc@example.com')).ignored, 1);
      assert.equal((await pool.query('SELECT email_base_cc FROM configuracoes')).rows[0].email_base_cc, 'edited@example.com');
    });
    let admin = '';
    await t.test('login válido, cookie HttpOnly/SameSite/path e hash da sessão', async () => {
      const result = await request('POST', '/auth/login', { email: 'ADMIN@example.com', senha: password });
      assert.equal(result.statusCode, 200);
      const cookie = String(result.headers['set-cookie']);
      assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Lax/); assert.match(cookie, /Path=\/api/); assert.match(cookie, /Max-Age=/);
      admin = cookie.split(';')[0]!;
      const raw = admin.split('=')[1]!;
      assert.equal((await pool.query('SELECT token_hash FROM sessoes WHERE token_hash=$1', [hashToken(raw)])).rowCount, 1);
      assert.ok(!result.body.includes('senha_hash')); assert.ok(!result.body.includes(raw));
      assert.equal((await request('GET', '/auth/me', undefined, admin)).json().usuario.perfil, 'ADMIN');
    });
    await t.test('login incorreto, desconhecido e usuário inativo retornam erro genérico', async () => {
      await createUser(admin, 'inactive@example.com', 'GESTOR', null, false);
      const responses = await Promise.all([
        request('POST', '/auth/login', { email: 'admin@example.com', senha: 'wrong-password' }),
        request('POST', '/auth/login', { email: 'absent@example.com', senha: password }),
        request('POST', '/auth/login', { email: 'inactive@example.com', senha: password }),
      ]);
      responses.forEach(result => { assert.equal(result.statusCode, 401); assert.equal(result.json().error, 'E-mail ou senha inválidos.'); });
    });
    await t.test('sem autenticação e CSRF ausente/origem hostil bloqueados', async () => {
      for (const path of ['/executivos', '/usuarios', '/configuracoes', '/dashboard', '/auth/me']) assert.equal((await request('GET', path)).statusCode, 401);
      assert.equal((await request('POST', '/executivos', { nome: 'Teste', email: 'csrf@example.com' }, admin, { 'x-radar-csrf': '' })).statusCode, 403);
      assert.equal((await request('POST', '/auth/login', { email: 'admin@example.com', senha: password }, undefined, { origin: 'https://hostile.example' })).statusCode, 403);
      assert.equal((await request('POST', '/auth/logout', undefined, admin, { origin: '' })).statusCode, 403);
      const allowed = await request('GET', '/auth/me', undefined, admin);
      assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
      assert.equal(allowed.headers['x-content-type-options'], 'nosniff');
    });
    let executiveId = '';
    await t.test('executivos: cadastro, normalização, duplicidade, validação e edição', async () => {
      const created = await request('POST', '/executivos', { nome: 'Gamma Teste', email: 'GAMMA@example.com' }, admin);
      assert.equal(created.statusCode, 201, created.body); executiveId = created.json().id;
      assert.equal(created.json().email, 'gamma@example.com');
      assert.equal((await request('POST', '/executivos', { nome: 'Duplicado', email: 'gamma@EXAMPLE.com' }, admin)).statusCode, 409);
      assert.equal((await request('POST', '/executivos', { nome: '', email: 'bad' }, admin)).statusCode, 400);
      const edited = await request('PATCH', `/executivos/${executiveId}`, { nome: 'Gamma Editado' }, admin);
      assert.equal(edited.statusCode, 200); assert.equal(edited.json().nome, 'Gamma Editado');
      assert.equal((await request('GET', `/executivos/${executiveId}`, undefined, admin)).statusCode, 200);
      assert.equal((await request('GET', '/executivos/not-a-uuid', undefined, admin)).statusCode, 400);
      assert.equal((await request('GET', `/executivos/${randomUUID()}`, undefined, admin)).statusCode, 404);
    });
    await t.test('executivos: busca, filtros e endpoint público mínimo ordenado', async () => {
      assert.equal((await request('GET', '/executivos?busca=gamma', undefined, admin)).json().length, 1);
      assert.equal((await request('GET', '/executivos?busca=gamma%40example.com', undefined, admin)).json().length, 1);
      assert.equal((await request('GET', '/executivos?ativo=false', undefined, admin)).json().length, 1);
      assert.equal((await request('GET', '/executivos?busca=%27%20OR%201%3D1--', undefined, admin)).json().length, 0);
      const publicList = (await request('GET', '/public/executivos')).json();
      assert.equal(publicList.length, 2); assert.ok(publicList.every((record: object) => Object.keys(record).sort().join(',') === 'id,nome'));
      assert.deepEqual(publicList.map((record: { nome: string }) => record.nome), ['Beta Teste', 'Gamma Editado']);
    });
    let execUserId = ''; let gestorId = ''; let gestorCookie = ''; let execCookie = '';
    await t.test('usuários: cadastro dos perfis, vínculos e validação', async () => {
      gestorId = (await createUser(admin, 'gestor@example.com')).id;
      execUserId = (await createUser(admin, 'exec@example.com', 'EXECUTIVO', executiveId)).id;
      gestorCookie = await login('gestor@example.com'); execCookie = await login('exec@example.com');
      const base = { nome: 'Usuário', email: 'other@example.com', senha: password };
      assert.equal((await request('POST', '/usuarios', { ...base, perfil: 'INVALID' }, admin)).statusCode, 400);
      assert.equal((await request('POST', '/usuarios', { ...base, perfil: 'EXECUTIVO' }, admin)).statusCode, 400);
      assert.equal((await request('POST', '/usuarios', { ...base, perfil: 'EXECUTIVO', executivo_id: executiveId }, admin)).statusCode, 409);
      const inactiveId = (await pool.query("SELECT id FROM executivos WHERE email='alfa@example.com'")).rows[0].id;
      assert.equal((await request('POST', '/usuarios', { ...base, perfil: 'EXECUTIVO', executivo_id: inactiveId }, admin)).statusCode, 400);
      assert.equal((await request('POST', '/usuarios', { ...base, email: 'GESTOR@example.com', perfil: 'GESTOR' }, admin)).statusCode, 409);
      assert.equal((await request('POST', '/usuarios', { ...base, senha: 'short', perfil: 'GESTOR' }, admin)).statusCode, 400);
      const list = await request('GET', '/usuarios?perfil=GESTOR&ativo=true&busca=gestor', undefined, admin);
      assert.equal(list.json().length, 1); assert.ok(!list.body.includes('senha_hash'));
      assert.equal((await request('GET', `/usuarios/${execUserId}`, undefined, admin)).json().executivo_nome, 'Gamma Editado');
    });
    await t.test('GESTOR e EXECUTIVO não acessam endpoints administrativos', async () => {
      for (const cookie of [gestorCookie, execCookie]) {
        for (const path of ['/executivos', '/usuarios', '/configuracoes', '/dashboard']) assert.equal((await request('GET', path, undefined, cookie)).statusCode, 403);
        assert.equal((await request('POST', '/executivos', { nome: 'Proibido', email: 'forbidden@example.com' }, cookie)).statusCode, 403);
        assert.equal((await request('PATCH', '/configuracoes', { email_base_cc: 'forbidden@example.com' }, cookie)).statusCode, 403);
        assert.equal((await request('POST', `/usuarios/${gestorId}/reset-password`, { nova_senha: password }, cookie)).statusCode, 403);
        assert.equal((await request('GET', '/auth/me', undefined, cookie)).statusCode, 200);
      }
    });
    await t.test('inativação de executivo bloqueia login e revoga sessões; reativação preserva status do usuário', async () => {
      assert.equal((await request('PATCH', `/executivos/${executiveId}/status`, { ativo: false }, admin)).statusCode, 200);
      assert.equal((await request('GET', '/auth/me', undefined, execCookie)).statusCode, 401);
      assert.equal((await request('POST', '/auth/login', { email: 'exec@example.com', senha: password })).statusCode, 401);
      assert.ok(!(await request('GET', '/public/executivos')).json().some((item: { id: string }) => item.id === executiveId));
      assert.equal((await request('PATCH', `/usuarios/${execUserId}/status`, { ativo: false }, admin)).statusCode, 200);
      assert.equal((await request('PATCH', `/usuarios/${execUserId}/status`, { ativo: true }, admin)).statusCode, 400);
      assert.equal((await request('PATCH', `/executivos/${executiveId}/status`, { ativo: true }, admin)).statusCode, 200);
      assert.equal((await request('GET', `/usuarios/${execUserId}`, undefined, admin)).json().ativo, false);
      assert.equal((await request('PATCH', `/usuarios/${execUserId}/status`, { ativo: true }, admin)).statusCode, 200);
      execCookie = await login('exec@example.com');
    });
    await t.test('logout revoga no banco e impede reuso', async () => {
      const cookie = await login('gestor@example.com');
      const result = await request('POST', '/auth/logout', undefined, cookie);
      assert.equal(result.statusCode, 200); assert.match(String(result.headers['set-cookie']), /Expires=/);
      assert.equal((await request('GET', '/auth/me', undefined, cookie)).statusCode, 401);
      assert.ok((await pool.query('SELECT revoked_at FROM sessoes WHERE token_hash=$1', [hashToken(cookie.split('=')[1]!)])).rows[0].revoked_at);
    });
    await t.test('sessões expiradas e revogadas são rejeitadas', async () => {
      const expired = await login('gestor@example.com');
      await pool.query("UPDATE sessoes SET created_at=now()-interval '2 days',expires_at=now()-interval '1 day' WHERE token_hash=$1", [hashToken(expired.split('=')[1]!)]);
      assert.equal((await request('GET', '/auth/me', undefined, expired)).statusCode, 401);
      const revoked = await login('gestor@example.com');
      await pool.query('UPDATE sessoes SET revoked_at=now() WHERE token_hash=$1', [hashToken(revoked.split('=')[1]!)]);
      assert.equal((await request('GET', '/auth/me', undefined, revoked)).statusCode, 401);
    });
    await t.test('mudança de perfil e inativação invalidam sessões', async () => {
      assert.equal((await request('PATCH', `/usuarios/${execUserId}`, { perfil: 'GESTOR', executivo_id: null }, admin)).statusCode, 200);
      assert.equal((await request('GET', '/auth/me', undefined, execCookie)).statusCode, 401);
      assert.equal((await request('PATCH', `/usuarios/${gestorId}/status`, { ativo: false }, admin)).statusCode, 200);
      assert.equal((await request('GET', '/auth/me', undefined, gestorCookie)).statusCode, 401);
      assert.equal((await request('PATCH', `/usuarios/${gestorId}/status`, { ativo: true }, admin)).statusCode, 200);
      assert.equal((await request('PATCH', `/usuarios/${gestorId}`, { nome: 'Nome atualizado', email: 'gestor@example.com' }, admin)).statusCode, 200);
    });
    await t.test('troca de senha exige senha atual e invalida todas as sessões', async () => {
      const first = await login('gestor@example.com'); const second = await login('gestor@example.com');
      assert.equal((await request('POST', '/auth/change-password', { senha_atual: 'wrong', nova_senha: 'New-password-test-2026' }, first)).statusCode, 400);
      assert.equal((await request('POST', '/auth/change-password', { senha_atual: password, nova_senha: 'short' }, first)).statusCode, 400);
      assert.equal((await request('POST', '/auth/change-password', { senha_atual: password, nova_senha: 'New-password-test-2026' }, first)).statusCode, 200);
      for (const cookie of [first, second]) assert.equal((await request('GET', '/auth/me', undefined, cookie)).statusCode, 401);
      assert.equal((await request('POST', '/auth/login', { email: 'gestor@example.com', senha: password })).statusCode, 401);
      gestorCookie = await login('gestor@example.com', 'New-password-test-2026');
    });
    await t.test('redefinição administrativa de senha invalida sessões', async () => {
      assert.equal((await request('POST', `/usuarios/${gestorId}/reset-password`, { nova_senha: password }, admin)).statusCode, 200);
      assert.equal((await request('GET', '/auth/me', undefined, gestorCookie)).statusCode, 401);
      gestorCookie = await login('gestor@example.com');
    });
    await t.test('configurações: consulta, edição parcial, horários, fuso e persistência', async () => {
      const current = await request('GET', '/configuracoes', undefined, admin);
      assert.equal(current.statusCode, 200); assert.equal(current.json().dia_envio, 5);
      const patched = await request('PATCH', '/configuracoes', { email_base_cc: 'NEW@example.com', horario_envio: '08:30', horario_lembrete: '17:00', horario_encerramento: '22:59', timezone: 'America/Manaus' }, admin);
      assert.equal(patched.statusCode, 200, patched.body);
      const after = (await request('GET', '/configuracoes', undefined, admin)).json();
      assert.equal(after.email_base_cc, 'new@example.com'); assert.equal(after.horario_envio, '08:30'); assert.equal(after.timezone, 'America/Manaus');
      for (const input of [{ horario_envio: '25:00' }, { horario_envio: '18:00' }, { horario_lembrete: '23:59' }, { timezone: 'Invalid/Zone' }, { dia_envio: 7 }, { email_base_cc: 'invalid' }]) assert.equal((await request('PATCH', '/configuracoes', input, admin)).statusCode, 400);
    });
    await t.test('dashboard contém contagens reais', async () => {
      const stats = (await request('GET', '/dashboard', undefined, admin)).json();
      assert.equal(stats.total, 3); assert.equal(stats.ativos, 2); assert.equal(stats.inativos, 1);
      assert.equal(stats.usuarios, (await pool.query('SELECT count(*)::int AS count FROM usuarios')).rows[0].count);
    });
    await t.test('rate limit de login e endpoint público', async () => {
      let response;
      for (let i = 0; i < 11; i++) response = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '192.0.2.1', headers: { origin: 'http://localhost:5174', 'x-radar-csrf': '1' }, payload: { email: 'nobody@example.com', senha: 'incorrect' } });
      assert.equal(response!.statusCode, 429);
      for (let i = 0; i < 61; i++) response = await app.inject({ url: '/api/public/executivos', remoteAddress: '192.0.2.2' });
      assert.equal(response!.statusCode, 429);
    });
    await t.test('último administrador: inativação e mudança de perfil bloqueadas', async () => {
      const adminId = (await request('GET', '/auth/me', undefined, admin)).json().usuario.id;
      assert.equal((await request('PATCH', `/usuarios/${adminId}/status`, { ativo: false }, admin)).statusCode, 409);
      assert.equal((await request('PATCH', `/usuarios/${adminId}`, { perfil: 'GESTOR' }, admin)).statusCode, 409);
      assert.equal((await request('GET', '/auth/me', undefined, admin)).statusCode, 200);
    });
    await t.test('último administrador preservado em operações concorrentes', async () => {
      const firstId = (await request('GET', '/auth/me', undefined, admin)).json().usuario.id;
      const second = await createUser(admin, 'admin2@example.com', 'ADMIN'); const secondCookie = await login('admin2@example.com');
      const results = await Promise.all([
        request('PATCH', `/usuarios/${firstId}/status`, { ativo: false }, admin),
        request('PATCH', `/usuarios/${second.id}/status`, { ativo: false }, secondCookie),
      ]);
      assert.deepEqual(results.map(result => result.statusCode).sort(), [200, 409]);
      assert.equal((await pool.query("SELECT count(*)::int AS total FROM usuarios WHERE perfil='ADMIN' AND ativo")).rows[0].total, 1);
    });
  } finally {
    await app.close();
    // Keep this isolated schema for inspection. Never truncate or drop production data.
  }
});
