import pg from 'pg';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { config } from './config.js';

// Return DATE columns as 'YYYY-MM-DD' strings and numerics as JS numbers.
pg.types.setTypeParser(1082, v => v);
pg.types.setTypeParser(1700, v => (v == null ? null : +v));
pg.types.setTypeParser(20, v => (v == null ? null : +v));

const here = dirname(fileURLToPath(import.meta.url));

function sslOptions() {
  if (config.dbSsl === 'rds') {
    const ca = join(here, '..', 'certs', 'rds-global-bundle.pem');
    return existsSync(ca) ? { ca: readFileSync(ca, 'utf8'), rejectUnauthorized: true } : { rejectUnauthorized: false };
  }
  if (config.dbSsl === 'require') return { rejectUnauthorized: false };
  return undefined;
}

export const pool = new pg.Pool({
  connectionString: config.databaseUrl || undefined,
  max: config.dbPoolMax,
  ssl: sslOptions(),
  idleTimeoutMillis: 30000,
});
// Dates like CURRENT_DATE follow Indian time, not the server's UTC clock.
pool.on('connect', c => { c.query(`SET TIME ZONE '${config.timezone.replace(/'/g, '')}'`).catch(() => {}); });

export const q = (text, params) => pool.query(text, params);
export const one = async (text, params) => (await pool.query(text, params)).rows[0] || null;
export const many = async (text, params) => (await pool.query(text, params)).rows;

// Run fn(client) inside a transaction.
export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    c.release();
  }
}
