import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Pool, PoolClient } from 'pg';
import type { FastifyRequest } from 'fastify';
import { HttpError } from './validation.js';
export const hashPassword = (value: string) => bcrypt.hash(value, 12);
export const verifyPassword = (value: string, hash: string) => Buffer.byteLength(value, 'utf8') > 72 ? Promise.resolve(false) : bcrypt.compare(value, hash);
export const hashToken = (value: string) => createHash('sha256').update(value).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export const cookieName = 'radar_session';
export interface User { id: string; nome: string; email: string; perfil: 'CONSULTA' | 'ADMIN' | 'GESTOR' | 'EXECUTIVO'; executivo_id: string | null; executivo_nome: string | null; ativo: boolean }
declare module 'fastify' { interface FastifyRequest { usuario: User | null; sessionHash: string | null } }
export const userColumns = 'u.id, u.nome, u.email, u.perfil, u.executivo_id, u.ativo, e.nome AS executivo_nome';
export async function sessionUser(db: Pool | PoolClient, tokenHash: string) {
  const result = await db.query<User>(`SELECT ${userColumns} FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id
    LEFT JOIN executivos e ON e.id=u.executivo_id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.ativo AND (u.executivo_id IS NULL OR e.ativo)`, [tokenHash]);
  return result.rows[0];
}
export async function transaction<T>(pool: Pool, run: (client: PoolClient) => Promise<T>, request?: FastifyRequest, admin = true): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serialize permission changes, login and seeds; re-check authorization after waiting.
    await client.query('SELECT pg_advisory_xact_lock($1)', [742020]);
    if (request) {
      const user = request.sessionHash ? await sessionUser(client, request.sessionHash) : undefined;
      if (!user) throw new HttpError(401, 'Sessão inválida ou expirada.');
      if (admin && user.perfil !== 'ADMIN') throw new HttpError(403, 'Acesso não permitido.');
      request.usuario = user;
    }
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
export async function revokeSessions(client: PoolClient, userId: string) {
  await client.query('UPDATE sessoes SET revoked_at=now() WHERE usuario_id=$1 AND revoked_at IS NULL', [userId]);
}
export async function protectLastAdmin(client: PoolClient) {
  const result = await client.query(`SELECT count(*)::int AS total FROM usuarios u LEFT JOIN executivos e ON e.id=u.executivo_id
    WHERE u.perfil='ADMIN' AND u.ativo AND (u.executivo_id IS NULL OR e.ativo)`);
  if (result.rows[0].total < 1) throw new HttpError(409, 'É necessário preservar pelo menos um administrador ativo.');
}
