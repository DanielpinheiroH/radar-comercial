import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { isIP } from 'node:net';

if(process.env.RADAR_SKIP_ENV_FILE!=='1') config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  SESSION_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  TRUSTED_PROXIES: z.string().default('').transform(value=>value.split(',').map(item=>item.trim()).filter(Boolean)).pipe(z.array(z.string().refine(value=>isIP(value)!==0,'Use endereços IP exatos de proxies confiáveis.'))),
  PUBLIC_APP_URL: z.string().url().default('http://localhost:5174'),
  DATABASE_URL: z.string().url().refine(value => /^postgres(ql)?:\/\//.test(value)),
  CORS_ORIGINS: z.string().transform(value => value.split(',').map(origin => origin.trim())).pipe(z.array(z.string().url().refine(value => new URL(value).origin === value)).min(1)),
  TZ: z.literal('America/Sao_Paulo').default('America/Sao_Paulo'),
});
const result = schema.safeParse(process.env);
if (!result.success) {
  throw new Error(`Variáveis de ambiente inválidas: ${[...new Set(result.error.issues.map(issue => issue.path.join('.')))].join(', ')}`);
}
export const env = result.data;
if(env.NODE_ENV==='production'){
  const url=new URL(env.PUBLIC_APP_URL);const database=new URL(env.DATABASE_URL);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/'||env.CORS_ORIGINS.some(origin=>origin!==url.origin)||!database.password||database.password.length<16||/replace|example|changeme/i.test(database.password))throw new Error('Configuração de produção inválida: HTTPS, origem única e senha forte do banco são obrigatórios.');
}
process.env.TZ = env.TZ;
