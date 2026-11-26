import { createPool } from './database.js';
const pool = createPool();
try {
  const result = await pool.query('DELETE FROM sessoes WHERE expires_at < now() OR revoked_at IS NOT NULL');
  console.info(`Sessões expiradas ou revogadas removidas: ${result.rowCount ?? 0}`);
} catch { console.error('Não foi possível limpar sessões.'); process.exitCode = 1; }
finally { await pool.end(); }
