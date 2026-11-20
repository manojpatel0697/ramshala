// The app's database user can read and write rows but cannot change or drop tables.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp({ seed: false }); });
after(() => app.stop());

test('least-privilege app user', async () => {
  const { ensureAppRole } = await import('../../scripts/db-bootstrap.js');
  const { pool } = await import('../../src/db.js');
  await ensureAppRole(pool, 'ramshala_app', 'a-long-test-password-123');
  await ensureAppRole(pool, 'ramshala_app', 'a-long-test-password-456'); // idempotent: updates password
  const c = await pool.connect();
  const tryAs = async sql => { await c.query('SET ROLE ramshala_app'); try { await c.query(sql); return 'ok'; } catch (e) { return e.code || e.message; } finally { await c.query('RESET ROLE').catch(() => {}); } };
  try {
    assert.equal(await tryAs(`INSERT INTO centres(name) VALUES ('Priv test')`), 'ok');
    assert.equal(await tryAs(`SELECT count(*) FROM centres`), 'ok');
    assert.equal(await tryAs(`DELETE FROM centres WHERE name='Priv test'`), 'ok');
    assert.equal(await tryAs(`DROP TABLE audit_log`), '42501', 'cannot drop tables');
    assert.equal(await tryAs(`ALTER TABLE users ADD COLUMN x int`), '42501', 'cannot alter tables');
    assert.equal(await tryAs(`CREATE TABLE evil(x int)`), '42501', 'cannot create tables');
    assert.equal(await tryAs(`DELETE FROM schema_migrations`), '42501', 'cannot touch migration history');
  } finally { c.release(); }
  await assert.rejects(ensureAppRole(pool, 'Bad Name;', 'x'.repeat(20)));
});
