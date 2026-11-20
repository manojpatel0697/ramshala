// The schema builds from scratch, re-running migrations is a no-op, and expected tables/indexes exist.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { startApp } from './_harness.js';

let app;
before(async () => { app = await startApp({ seed: false }); });
after(() => app.stop());

test('all migrations applied once, and running again changes nothing', async () => {
  const files = readdirSync(new URL('../../src/migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort();
  const applied = (await app.q('SELECT name FROM schema_migrations ORDER BY name')).rows.map(r => r.name);
  assert.deepEqual(applied, files);
  const { migrate } = await import('../../src/migrate.js'); const logs = [];
  await migrate(m => logs.push(m)); assert.deepEqual(logs, []);
});

test('expected tables, constraints and the vector index exist', async () => {
  const tables = (await app.q(`SELECT table_name FROM information_schema.tables WHERE table_schema='public'`)).rows.map(r => r.table_name);
  for (const t of ['centres', 'users', 'sessions', 'classes', 'batches', 'students', 'parents', 'student_parents', 'consents', 'attendance', 'exams', 'marks', 'fee_plans', 'fee_dues', 'payments', 'leads', 'messages', 'notices', 'knowledge_docs', 'knowledge_chunks', 'uploads', 'ai_usage', 'audit_log'])
    assert.ok(tables.includes(t), `missing table ${t}`);
  const idx = (await app.q(`SELECT indexdef FROM pg_indexes WHERE tablename='knowledge_chunks'`)).rows.map(r => r.indexdef).join(' ');
  assert.match(idx, /hnsw/);
  // every business table is scoped to a centre
  const noCentre = (await app.q(`SELECT table_name FROM information_schema.tables t WHERE table_schema='public' AND table_name NOT IN ('centres','sessions','student_parents','schema_migrations')
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_name=t.table_name AND c.column_name='centre_id')`)).rows;
  assert.deepEqual(noCentre, []);
});

test('database rejects invalid data even if the API missed it', async () => {
  // PGlite (test database) closes the connection after a failed query; real Postgres does not.
  const rejects = async (sql, params, msg) => { await assert.rejects(app.q(sql, params), msg); await app.q('SELECT 1').catch(() => {}); };
  const c = (await app.q(`INSERT INTO centres(name) VALUES ('Constraint Test') RETURNING id`)).rows[0].id;
  await rejects(`INSERT INTO fee_plans(centre_id,cls,name,amount,cycle) VALUES ($1,'X','X',100,'weekly')`, [c]);
  await rejects(`INSERT INTO fee_plans(centre_id,cls,name,amount) VALUES ($1,'Y','Y',-5)`, [c]);
  await rejects(`INSERT INTO centres(name,kind) VALUES ('Bad','astrology')`);
  await app.q(`INSERT INTO classes(centre_id,name,label) VALUES ($1,'A','A')`, [c]);
  await rejects(`INSERT INTO classes(centre_id,name,label) VALUES ($1,'A','A')`, [c], 'duplicate class label');
});
