// Starts the app on a fresh in-memory database with the demo centre — used by browser (E2E) and load tests.
//   PORT=8090 node server/scripts/test-server.js
import { startPglite } from './pglite.js';

const pg = await startPglite({ port: +(process.env.TEST_DB_PORT || 54390) });
Object.assign(process.env, { DATABASE_URL: pg.url, PG_POOL_MAX: '1', WA_DRY_RUN: '1', ADMIN_TOKEN: 'test-admin', LOG_LEVEL: process.env.LOG_LEVEL || 'warn', ALLOW_SIGNUP: 'true' });
process.env.PORT ||= '8090';
await import('../src/index.js');
const { seedDemo } = await import('./seed-demo.js');
const log = console.log; console.log = () => {}; await seedDemo(); console.log = log;
console.log(`test server ready on http://localhost:${process.env.PORT}`);
