import { readFile } from 'node:fs/promises';
import { createPool } from './database.js';
import { seedExecutivos, seedAdmin, seedConfig } from './seeds.js';
const pool = createPool();
const target = process.argv[2];
try {
  if (target === 'executivos' || target === 'all') {
    const data: unknown = JSON.parse(await readFile(new URL('../../database/seeds/executivos.local.json', import.meta.url), 'utf8'));
    console.info('Seed executivos:', await seedExecutivos(pool, data));
  }
  if (target === 'config' || target === 'all') console.info('Seed configurações:', await seedConfig(pool, process.env.EMAIL_BASE_CC));
  if (target === 'admin' || target === 'all') {
    if (!process.env.ADMIN_PASSWORD) {
      console.error('Administrador pendente: defina ADMIN_PASSWORD no .env local (mínimo de 12 caracteres) e execute npm run seed:admin. Nenhuma senha foi gerada.');
      process.exitCode = 1;
    } else console.info('Seed administrador:', await seedAdmin(pool, { nome: process.env.ADMIN_NAME, email: process.env.ADMIN_EMAIL, senha: process.env.ADMIN_PASSWORD }));
  }
  if (!['executivos', 'config', 'admin', 'all'].includes(target ?? '')) throw new Error('Seed desconhecido.');
} catch {
  console.error('Seed não concluído. Verifique variáveis locais, formato dos dados e conexão com o banco.');
  process.exitCode = 1;
} finally { await pool.end(); }
