import { registerAutomation } from './automation/routes.js';
import { registerIndividual } from './radar/individual-routes.js';
import type { AutomationRuntime } from './automation/runtime.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { env } from './config.js';
import { email, password, executivoSchema, usuarioSchema, configSchema, configFields, idSchema, filterSchema, HttpError } from './validation.js';
import { cookieName, hashPassword, hashToken, newToken, verifyPassword, sessionUser, transaction, revokeSessions, protectLastAdmin, userColumns } from './security.js';
import { registerRadar } from './radar/routes.js';
import { registerAnalytics } from './analytics/routes.js';
import { syncWeeks } from './radar/service.js';

const cookieOptions = { httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/api' };
const configColumns = "id, email_base_cc, dia_envio, to_char(horario_envio,'HH24:MI') AS horario_envio, to_char(horario_lembrete,'HH24:MI') AS horario_lembrete, to_char(horario_encerramento,'HH24:MI') AS horario_encerramento, timezone";
const required = <T>(value: T | undefined): T => { if (!value) throw new HttpError(404, 'Registro não encontrado.'); return value; };
const id = (request: FastifyRequest) => idSchema.parse(request.params).id;
const changed = z.object({ ativo: z.boolean() }).strict();
async function checkExecutive(client: PoolClient, executivoId: string | null, role: string) {
  if (role === 'EXECUTIVO' && !executivoId) throw new HttpError(400, 'Selecione um executivo ativo.');
  if (executivoId) {
    const result = await client.query('SELECT ativo FROM executivos WHERE id=$1', [executivoId]);
    if (!result.rows[0]?.ativo) throw new HttpError(400, 'O executivo vinculado deve estar ativo.');
  }
}
export async function registerRoutes(app: FastifyInstance, pool: Pool, runtime: AutomationRuntime) {
  app.decorateRequest('usuario', null);
  app.decorateRequest('sessionHash', null);
  // Custom header + exact Origin allowlist on every mutation, including login/logout.
  app.addHook('onRequest', async request => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      if (!request.headers.origin || !env.CORS_ORIGINS.includes(request.headers.origin) || request.headers['x-radar-csrf'] !== '1') {
        throw new HttpError(403, 'Origem da requisição não autorizada.');
      }
    }
  });
  const authenticate = async (request: FastifyRequest) => {
    const token = request.cookies[cookieName];
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new HttpError(401, 'Autenticação necessária.');
    request.sessionHash = hashToken(token);
    request.usuario = (await sessionUser(pool, request.sessionHash)) ?? null;
    if (!request.usuario) throw new HttpError(401, 'Sessão inválida ou expirada.');
    if(request.usuario.perfil==='CONSULTA'){
      const route=request.routeOptions.url?.replace(/^\/api/,'');
      const allowed=['/auth/me','/dashboard/comercial','/dashboard/executivos','/dashboard/comparativo','/historico/filtros','/apresentacao',
        '/semanas','/semanas/exportar','/semanas/exportar.pdf','/semanas/:id','/semanas/:id/participantes','/semanas/:id/respostas/:respostaId'];
      if(request.method!=='GET'||!route||!allowed.includes(route))throw new HttpError(403,'Acesso não permitido.');
    }
  };
  const admin = async (request: FastifyRequest) => {
    await authenticate(request);
    if (request.usuario?.perfil !== 'ADMIN') throw new HttpError(403, 'Acesso não permitido.');
  };
  app.addHook('onSend', async (_request, reply) => { reply.header('Cache-Control', 'no-store'); });
  // A valid bcrypt hash ensures failed unknown-account logins still perform password work.
  const dummyHash = await hashPassword(newToken());
  app.post('/auth/login', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const input = z.object({ email, senha: z.string().min(1).max(256) }).strict().parse(request.body);
    const found = await pool.query(`SELECT u.id, u.senha_hash, u.ativo, u.executivo_id, e.ativo AS executivo_ativo
      FROM usuarios u LEFT JOIN executivos e ON e.id=u.executivo_id WHERE u.email=$1`, [input.email]);
    const user = found.rows[0];
    const valid = await verifyPassword(input.senha, user?.senha_hash ?? dummyHash);
    if (!valid || !user?.ativo || (user.executivo_id && !user.executivo_ativo)) throw new HttpError(401, 'E-mail ou senha inválidos.');
    const token = newToken();
    const result = await transaction(pool, async client => {
      const current = await client.query(`SELECT u.senha_hash, u.ativo, u.executivo_id, e.ativo AS executivo_ativo FROM usuarios u LEFT JOIN executivos e ON e.id=u.executivo_id WHERE u.id=$1`, [user.id]);
      const latest = current.rows[0];
      if (!latest?.ativo || latest.senha_hash !== user.senha_hash || (latest.executivo_id && !latest.executivo_ativo)) throw new HttpError(401, 'E-mail ou senha inválidos.');
      const previous = request.cookies[cookieName];
      if (previous) await client.query('UPDATE sessoes SET revoked_at=now() WHERE token_hash=$1', [hashToken(previous)]);
      await client.query("INSERT INTO sessoes(usuario_id,token_hash,expires_at) VALUES ($1,$2,now()+($3 * interval '1 hour'))", [user.id, hashToken(token), env.SESSION_HOURS]);
      return sessionUser(client, hashToken(token));
    });
    reply.setCookie(cookieName, token, { ...cookieOptions, maxAge: env.SESSION_HOURS * 3600 });
    return { usuario: result };
  });
  app.get('/auth/me', { preHandler: authenticate }, async request => ({ usuario: request.usuario }));
  app.post('/auth/logout', async (request, reply) => {
    const token = request.cookies[cookieName];
    if (token) await pool.query('UPDATE sessoes SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL', [hashToken(token)]);
    reply.clearCookie(cookieName, cookieOptions);
    return { message: 'Sessão encerrada.' };
  });
  app.post('/auth/change-password', { preHandler: authenticate, config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const input = z.object({ senha_atual: z.string().min(1).max(256), nova_senha: password }).strict().parse(request.body);
    const current = (await pool.query('SELECT senha_hash FROM usuarios WHERE id=$1', [request.usuario!.id])).rows[0];
    if (!await verifyPassword(input.senha_atual, current.senha_hash)) throw new HttpError(400, 'Senha atual incorreta.');
    const hash = await hashPassword(input.nova_senha);
    await transaction(pool, async client => {
      const result = await client.query('UPDATE usuarios SET senha_hash=$1 WHERE id=$2 AND senha_hash=$3 RETURNING id', [hash, request.usuario!.id, current.senha_hash]);
      if (!result.rowCount) throw new HttpError(409, 'A senha foi alterada. Entre novamente.');
      await revokeSessions(client, request.usuario!.id);
    }, request, false);
    reply.clearCookie(cookieName, cookieOptions);
    return { message: 'Senha alterada. Entre novamente.' };
  });
  app.get('/public/executivos', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async () => {
    return (await pool.query('SELECT id,nome FROM executivos WHERE ativo ORDER BY nome,id')).rows;
  });
  app.get('/dashboard', { preHandler: admin }, async () => {
    const result = await pool.query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE ativo)::int AS ativos,
      count(*) FILTER (WHERE NOT ativo)::int AS inativos, (SELECT count(*)::int FROM usuarios) AS usuarios FROM executivos`);
    return result.rows[0];
  });
  app.get('/executivos', { preHandler: admin }, async request => {
    const filter = filterSchema.parse(request.query);
    return (await pool.query('SELECT * FROM executivos WHERE (nome ILIKE $1 OR email ILIKE $1) AND ($2::boolean IS NULL OR ativo=$2) ORDER BY nome,id', [`%${filter.busca}%`, filter.ativo ?? null])).rows;
  });
  app.get('/executivos/:id', { preHandler: admin }, async request => required((await pool.query('SELECT * FROM executivos WHERE id=$1', [id(request)])).rows[0]));
  app.post('/executivos', { preHandler: admin }, async (request, reply) => {
    const input = executivoSchema.parse(request.body);
    const result = await transaction(pool, async client => {
      await syncWeeks(client);
      return (await client.query('INSERT INTO executivos(nome,email,ativo) VALUES($1,$2,$3) RETURNING *', [input.nome, input.email, input.ativo])).rows[0];
    }, request);
    return reply.code(201).send(result);
  });
  const editExecutive = async (request: FastifyRequest, statusOnly: boolean) => {
    const executiveId = id(request);
    const patch = statusOnly ? changed.parse(request.body) : executivoSchema.partial().parse(request.body);
    return transaction(pool, async client => {
      await syncWeeks(client);
      const current = required((await client.query('SELECT * FROM executivos WHERE id=$1', [executiveId])).rows[0]);
      const input = executivoSchema.parse({ nome: current.nome, email: current.email, ativo: current.ativo, ...patch });
      const result = await client.query('UPDATE executivos SET nome=$1,email=$2,ativo=$3 WHERE id=$4 RETURNING *', [input.nome, input.email, input.ativo, executiveId]);
      if (!input.ativo) {
        await client.query('UPDATE sessoes SET revoked_at=now() WHERE usuario_id IN (SELECT id FROM usuarios WHERE executivo_id=$1) AND revoked_at IS NULL', [executiveId]);
        const linkedAdmin = await client.query("SELECT id FROM usuarios WHERE executivo_id=$1 AND perfil='ADMIN' AND ativo", [executiveId]);
        if (linkedAdmin.rowCount) await protectLastAdmin(client);
      }
      return result.rows[0];
    }, request);
  };
  app.patch('/executivos/:id', { preHandler: admin }, request => editExecutive(request, false));
  app.patch('/executivos/:id/status', { preHandler: admin }, request => editExecutive(request, true));
  app.get('/usuarios', { preHandler: admin }, async request => {
    const filter = filterSchema.parse(request.query);
    return (await pool.query(`SELECT ${userColumns} FROM usuarios u LEFT JOIN executivos e ON e.id=u.executivo_id
      WHERE (u.nome ILIKE $1 OR u.email ILIKE $1) AND ($2::boolean IS NULL OR u.ativo=$2) AND ($3::text IS NULL OR u.perfil=$3) ORDER BY u.nome,u.id`, [`%${filter.busca}%`, filter.ativo ?? null, filter.perfil ?? null])).rows;
  });
  app.get('/usuarios/:id', { preHandler: admin }, async request => required((await pool.query(`SELECT ${userColumns} FROM usuarios u LEFT JOIN executivos e ON e.id=u.executivo_id WHERE u.id=$1`, [id(request)])).rows[0]));
  app.post('/usuarios', { preHandler: admin }, async (request, reply) => {
    const input = usuarioSchema.extend({ senha: password }).parse(request.body);
    const hash = await hashPassword(input.senha);
    const result = await transaction(pool, async client => {
      await checkExecutive(client, input.executivo_id, input.perfil);
      return (await client.query('INSERT INTO usuarios(nome,email,perfil,executivo_id,ativo,senha_hash) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,nome,email,perfil,executivo_id,ativo', [input.nome, input.email, input.perfil, input.executivo_id, input.ativo, hash])).rows[0];
    }, request);
    return reply.code(201).send(result);
  });
  const editUser = async (request: FastifyRequest, statusOnly: boolean) => {
    const userId = id(request);
    const patch = statusOnly ? changed.parse(request.body) : usuarioSchema.partial().parse(request.body);
    return transaction(pool, async client => {
      const current = required((await client.query('SELECT nome,email,perfil,executivo_id,ativo FROM usuarios WHERE id=$1', [userId])).rows[0]);
      const input = usuarioSchema.parse({ ...current, ...patch });
      // Editing an inactive user's name is allowed; creating/changing links or reactivating requires an active executive.
      if (input.executivo_id !== current.executivo_id || input.perfil !== current.perfil || (!current.ativo && input.ativo)) await checkExecutive(client, input.executivo_id, input.perfil);
      if (input.perfil === 'EXECUTIVO' && !input.executivo_id) throw new HttpError(400, 'Selecione um executivo ativo.');
      const result = await client.query('UPDATE usuarios SET nome=$1,email=$2,perfil=$3,executivo_id=$4,ativo=$5 WHERE id=$6 RETURNING id,nome,email,perfil,executivo_id,ativo', [input.nome, input.email, input.perfil, input.executivo_id, input.ativo, userId]);
      if (current.perfil === 'ADMIN' && current.ativo && (!input.ativo || input.perfil !== 'ADMIN' || input.executivo_id !== current.executivo_id)) await protectLastAdmin(client);
      if (current.perfil !== input.perfil || current.ativo !== input.ativo || current.executivo_id !== input.executivo_id) await revokeSessions(client, userId);
      return result.rows[0];
    }, request);
  };
  app.patch('/usuarios/:id', { preHandler: admin }, request => editUser(request, false));
  app.patch('/usuarios/:id/status', { preHandler: admin }, request => editUser(request, true));
  app.post('/usuarios/:id/reset-password', { preHandler: admin }, async request => {
    const userId = id(request);
    const input = z.object({ nova_senha: password }).strict().parse(request.body);
    const hash = await hashPassword(input.nova_senha);
    await transaction(pool, async client => {
      required((await client.query('UPDATE usuarios SET senha_hash=$1 WHERE id=$2 RETURNING id', [hash, userId])).rows[0]);
      await revokeSessions(client, userId);
    }, request);
    return { message: 'Senha redefinida e sessões encerradas.' };
  });
  app.get('/configuracoes', { preHandler: admin }, async () => required((await pool.query(`SELECT ${configColumns} FROM configuracoes WHERE id=1`)).rows[0]));
  app.patch('/configuracoes', { preHandler: admin }, async request => {
    const patch = configFields.partial().parse(request.body);
    return transaction(pool, async client => {
      const current = required((await client.query(`SELECT ${configColumns} FROM configuracoes WHERE id=1`)).rows[0]);
      const { id: _id, ...fields } = current;
      void _id;
      const input = configSchema.parse({ ...fields, ...patch });
      await client.query('UPDATE configuracoes SET email_base_cc=$1,dia_envio=$2,horario_envio=$3,horario_lembrete=$4,horario_encerramento=$5,timezone=$6 WHERE id=1', [input.email_base_cc, input.dia_envio, input.horario_envio, input.horario_lembrete, input.horario_encerramento, input.timezone]);
      return (await client.query(`SELECT ${configColumns} FROM configuracoes WHERE id=1`)).rows[0];
    }, request);
  });
  await registerAutomation(app,pool,admin,runtime);
  await registerIndividual(app,pool,runtime);
  await registerRadar(app,pool,{ admin, authenticate });
  await registerAnalytics(app,pool,authenticate);
}
