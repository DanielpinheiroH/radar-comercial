import type { Pool } from 'pg';
import { z } from 'zod';
import { email, nome, password, configSchema } from './validation.js';
import { hashPassword, transaction } from './security.js';
import { syncWeeks } from './radar/service.js';

export async function seedExecutivos(pool: Pool, data: unknown) {
  const records = z.array(z.object({ nome, email }).strict()).min(1).parse(data);
  if (new Set(records.map(record => record.email)).size !== records.length) throw new Error('E-mails duplicados no arquivo local.');
  return transaction(pool, async client => {
    await syncWeeks(client);
    let inserted = 0;
    for (const record of records) {
      const result = await client.query('INSERT INTO executivos(nome,email) VALUES($1,$2) ON CONFLICT DO NOTHING', [record.nome, record.email]);
      inserted += result.rowCount ?? 0;
    }
    return { inserted, ignored: records.length - inserted };
  });
}
export async function seedAdmin(pool: Pool, data: unknown) {
  const input = z.object({ nome, email, senha: password }).parse(data);
  const hash = await hashPassword(input.senha);
  return transaction(pool, async client => {
    const result = await client.query("INSERT INTO usuarios(nome,email,senha_hash,perfil) VALUES($1,$2,$3,'ADMIN') ON CONFLICT DO NOTHING", [input.nome, input.email, hash]);
    return { inserted: result.rowCount ?? 0, ignored: result.rowCount ? 0 : 1 };
  });
}
export async function seedConfig(pool: Pool, address: unknown) {
  const input = configSchema.parse({ email_base_cc: address, dia_envio: 5, horario_envio: '09:00', horario_lembrete: '18:00', horario_encerramento: '23:59', timezone: 'America/Sao_Paulo' });
  return transaction(pool, async client => {
    const result = await client.query('INSERT INTO configuracoes(id,email_base_cc,dia_envio,horario_envio,horario_lembrete,horario_encerramento,timezone) VALUES(1,$1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING', [input.email_base_cc, input.dia_envio, input.horario_envio, input.horario_lembrete, input.horario_encerramento, input.timezone]);
    return { inserted: result.rowCount ?? 0, ignored: result.rowCount ? 0 : 1 };
  });
}
