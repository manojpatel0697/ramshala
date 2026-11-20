// Starts a throwaway Postgres (PGlite + pgvector), runs migrations, seeds the demo centre and
// starts the API on a random port. Each test file gets its own database.
import { startPglite } from '../../scripts/pglite.js';

export async function startApp({ seed = true, env = {} } = {}) {
  const pg = await startPglite({ port: 20000 + Math.floor(Math.random() * 30000) });
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: pg.url, PG_POOL_MAX: '1', WA_DRY_RUN: '1', WA_APP_SECRET: 'wa-secret', WA_VERIFY_TOKEN: 'verify-me',
    ADMIN_TOKEN: 'admin-secret', OCR_PROVIDER: 'none', STORAGE: 'local', LOCAL_UPLOAD_DIR: '/tmp/ramshala-test-uploads', ...env,
  });
  const { migrate } = await import('../../src/migrate.js');
  const { createApp } = await import('../../src/app.js');
  const db = await import('../../src/db.js');
  await migrate(() => {});
  if (seed) { const { seedDemo } = await import('../../scripts/seed-demo.js'); const log = console.log; console.log = () => {}; await seedDemo(); console.log = log; }
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  return {
    base, q: db.q,
    client: () => client(base),
    admin: (path, init = {}) => fetch(base + '/admin' + path, { ...init, headers: { authorization: 'Bearer admin-secret', 'content-type': 'application/json', ...(init.headers || {}) } }),
    async stop() { server.close(); await db.pool.end(); await pg.stop(); },
  };
}

/** HTTP client that keeps its own session cookie, like one browser. */
export function client(base) {
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json, headers: r.headers };
  };
  return {
    get: p => call('GET', p), post: (p, b = {}, h) => call('POST', p, b, h), patch: (p, b) => call('PATCH', p, b), put: (p, b) => call('PUT', p, b), del: p => call('DELETE', p), call,
    loginOwner: () => call('POST', '/auth/login', { phone: '9876543210', password: 'ramshala-demo' }),
    loginTeacher: () => call('POST', '/auth/login', { phone: '9845010001', password: 'teacher-demo' }),
  };
}
