import { createHash } from 'node:crypto';
import { readFile,readdir } from 'node:fs/promises';
import type { Pool } from 'pg';
// A deployment with missing or modified migrations must not receive traffic.
export async function ready(pool:Pool){
  const directory=new URL('../../database/migrations/',import.meta.url);
  const expected=(await readdir(directory)).filter(file=>file.endsWith('.sql')).sort();
  const applied=(await pool.query<{filename:string;checksum:string}>('SELECT filename,checksum FROM schema_migrations')).rows;
  if(expected.length!==applied.length)return false;
  for(const file of expected){const checksum=createHash('sha256').update(await readFile(new URL(file,directory))).digest('hex');if(!applied.some(row=>row.filename===file&&row.checksum===checksum))return false;}
  return true;
}
