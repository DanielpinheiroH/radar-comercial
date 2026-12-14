import { z } from 'zod';
export const email = z.string().trim().toLowerCase().email().max(254);
export const nome = z.string().trim().min(1).max(160);
export const password = z.string().min(12, 'Use pelo menos 12 caracteres.').refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'A senha deve ter no máximo 72 bytes em UTF-8.');
export const perfil = z.enum(['ADMIN', 'GESTOR', 'EXECUTIVO', 'CONSULTA']);
export const executivoSchema = z.object({ nome, email, ativo: z.boolean().default(true) }).strict();
export const usuarioSchema = z.object({ nome, email, perfil, executivo_id: z.string().uuid().nullable().default(null), ativo: z.boolean().default(true) }).strict();
const horario = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido.');
export const configFields = z.object({
  email_base_cc: email,
  dia_envio: z.number().int().min(0).max(6),
  horario_envio: horario,
  horario_lembrete: horario,
  horario_encerramento: horario,
  timezone: z.string().min(1).max(100).refine(value => { try { new Intl.DateTimeFormat('pt-BR', { timeZone: value }); return true; } catch { return false; } }, 'Fuso horário inválido.'),
}).strict();
export const configSchema = configFields.refine(value => value.horario_envio < value.horario_lembrete && value.horario_lembrete < value.horario_encerramento, 'Os horários devem seguir a ordem: envio, lembrete e encerramento.');
export const idSchema = z.object({ id: z.string().uuid() });
export const filterSchema = z.object({ busca: z.string().trim().max(160).default(''), ativo: z.enum(['true', 'false']).optional(), perfil: perfil.optional() }).strict();
export class HttpError extends Error { constructor(public statusCode: number, message: string) { super(message); } }
