// `npm run dev` — starts the API with a local database. Uses DATABASE_URL if set, otherwise a
// PGlite database saved in server/.devdb (seeded with the demo centre on first run).
import { existsSync } from 'node:fs';
import { startPglite } from './pglite.js';

if (!process.env.DATABASE_URL) {
  const first = !existsSync('.devdb');
  const pg = await startPglite({ dataDir: './.devdb' });
  process.env.DATABASE_URL = pg.url;
  process.env.PG_POOL_MAX = '1';
  process.env.SEED_DEMO = first ? '1' : '';
  console.log('Local database: PGlite in server/.devdb');
}
process.env.WA_DRY_RUN ??= '1';
process.env.LOG_LEVEL ??= 'warn';
process.env.ADMIN_TOKEN ??= 'dev-admin-token';
await import('../src/index.js');
if (process.env.SEED_DEMO) { const { seedDemo } = await import('./seed-demo.js'); await seedDemo(); }
