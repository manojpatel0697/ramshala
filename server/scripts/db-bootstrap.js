// Runs with the database MASTER user before the app starts (on AWS: systemd ExecStartPre):
//   1. applies migrations (needs table-changing rights),
//   2. creates/updates the limited app user APP_DB_USER that can only read and write rows.
// The app itself then connects as APP_DB_USER and cannot drop or alter tables.
import { pool } from '../src/db.js';
import { migrate } from '../src/migrate.js';

export async function ensureAppRole(db, user, password) {
  if (!/^[a-z_][a-z0-9_]{2,30}$/.test(user)) throw new Error('APP_DB_USER must be a simple lowercase name');
  if (!password || password.length < 16) throw new Error('APP_DB_PASSWORD must be at least 16 characters');
  const exists = (await db.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [user])).rowCount;
  const pw = password.replace(/'/g, "''");
  await db.query(`${exists ? 'ALTER' : 'CREATE'} ROLE ${user} LOGIN PASSWORD '${pw}' NOSUPERUSER NOCREATEDB NOCREATEROLE`);
  const dbName = (await db.query('SELECT current_database() AS d')).rows[0].d;
  await db.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
  await db.query(`GRANT CONNECT ON DATABASE "${dbName}" TO ${user}`);
  await db.query(`GRANT USAGE ON SCHEMA public TO ${user}`);
  await db.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${user}`);
  await db.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${user}`);
  await db.query(`REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM ${user}`);
  await db.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${user}`);
  await db.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${user}`);
}

if (process.argv[1] && process.argv[1].endsWith('db-bootstrap.js')) {
  try {
    await migrate(m => console.log(m));
    if (process.env.APP_DB_USER) { await ensureAppRole(pool, process.env.APP_DB_USER, process.env.APP_DB_PASSWORD); console.log(`app database user ${process.env.APP_DB_USER} ready`); }
  } catch (e) { console.error('db-bootstrap failed:', e.message); process.exitCode = 1; }
  await pool.end();
}
