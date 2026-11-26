import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createPool } from './database.js';

const pool = createPool();
pool.on('error', () => { console.error('Conexão das migrations interrompida.'); });
try {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [742019]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    const directory = new URL('../../database/migrations/', import.meta.url);
    const files = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
    for (const filename of files) {
      if (!/^\d{4,}_[a-z0-9_]+\.sql$/.test(filename)) throw new Error('Nome de migration inválido');
      const sql = await readFile(new URL(filename, directory), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const applied = await client.query<{ checksum: string }>('SELECT checksum FROM schema_migrations WHERE filename = $1', [filename]);
      if (applied.rows[0]) {
        if (applied.rows[0].checksum !== checksum) throw new Error('Migration aplicada foi alterada');
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [filename, checksum]);
        await client.query('COMMIT');
        console.info(`Aplicada: ${filename}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    console.info('Migrations concluídas. Controle de execução atualizado.');
  } finally {
    // Releasing the session also releases its advisory lock.
    client.release(true);
  }
} catch {
  console.error('Falha nas migrations. Verifique conexão, nomes, SQL e integridade dos arquivos aplicados.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
