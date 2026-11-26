import { createAutomation, type AutomationOptions } from './automation/runtime.js';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import type { Pool } from 'pg';
import { HttpError } from './validation.js';
import { registerRoutes } from './routes.js';
import { env } from './config.js';
import { createPool } from './database.js';
import { ready } from './readiness.js';

export interface Database { query: (sql: string) => Promise<unknown>; end: () => Promise<void> }
export function buildApp(database?: Database, options: AutomationOptions = {}) {
  const app = Fastify({ trustProxy:env.TRUSTED_PROXIES.length?env.TRUSTED_PROXIES:false,requestTimeout:30000,bodyLimit:1024*1024, logger: { level: env.LOG_LEVEL, redact: ['req.headers.authorization', 'req.headers.cookie'], serializers: { req: (req) => ({ method: req.method, url: req.url?.split('?')[0] }) } } });
  const pool = database ?? createPool();
  if ('on' in pool && typeof pool.on === 'function') {
    pool.on('error', () => app.log.error({ event: 'database_pool_error' }, 'Conexão com banco interrompida'));
  }
  app.register(cors, { origin: env.CORS_ORIGINS, methods: ['GET', 'POST', 'PATCH', 'OPTIONS'], credentials: true, allowedHeaders: ['Content-Type', 'X-Radar-CSRF'] });
  app.register(helmet, { referrerPolicy: { policy: 'no-referrer' },strictTransportSecurity:false });
  app.addHook('onSend',async(_request,reply)=>{reply.header('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');});
  app.register(cookie);
  app.register(rateLimit, { global: false });
  app.addHook('onClose', async () => { await pool.end(); });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) return reply.code(400).send({ error: 'Dados inválidos. Verifique os campos.', fields: error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message })) });
    if (error instanceof HttpError) {if([401,403].includes(error.statusCode))request.log.warn({event:'access_denied',status:error.statusCode,requestId:request.id},'Acesso negado');return reply.code(error.statusCode).send({ error: error.message });}
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') return reply.code(409).send({ error: 'E-mail ou vínculo com executivo já cadastrado.' });
    if (error && typeof error === 'object' && 'code' in error && ['23503', '23514'].includes(String(error.code))) return reply.code(400).send({ error: 'Dados ou vínculo inválidos.' });
    request.log.error({ event: 'request_error', requestId: request.id }, 'Falha ao processar requisição');
    const code = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
    const status = typeof code === 'number' && code >= 400 && code < 500 ? code : 500;
    reply.code(status).send({ error: status === 500 ? 'Erro interno do servidor' : 'Requisição inválida' });
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'Rota não encontrada' }));
  app.register(async api => {
    api.get('/health', async () => ({ status: 'ok' }));
    api.get('/health/ready',async(_request,reply)=>{
      reply.header('Cache-Control','no-store');try{if(!('connect' in pool)||!await ready(pool as Pool))throw new Error();return {status:'ready'};}catch{return reply.code(503).send({status:'unavailable'});}
    });
    api.get('/health/database', async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      try {
        await pool.query('SELECT 1');
        return { status: 'ok' };
      } catch {
        app.log.warn({ event: 'database_health_failed' }, 'Banco indisponível');
        return reply.code(503).send({ status: 'unavailable' });
      }
    });
  }, { prefix: '/api' });
  // Existing health tests inject a minimal database; production and integration tests use a real Pool.
  if ('connect' in pool) {
    const runtime=createAutomation(pool as Pool,{...options,onEvent:options.onEvent??(event=>{if(event.event.endsWith('failed'))app.log.error(event,'Falha no ciclo de automação');else app.log.info(event,'Ciclo de automação concluído');})});
    app.register(async api => registerRoutes(api,pool as Pool,runtime),{prefix:'/api'});
    if(options.startScheduler)app.addHook('onReady',async()=>{runtime.start();});
    app.addHook('preClose',async()=>{await runtime.stop();});
  }
  return app;
}
