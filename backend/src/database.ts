import pg from 'pg';
import { env } from './config.js';
export function createPool() {
  // A bounded burst may wait for one of ten connections, below the HTTP client deadline.
  // SQL execution remains limited independently to five seconds.
  return new pg.Pool({ connectionString: env.DATABASE_URL, max: 10, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000, statement_timeout: 5000 });
}
