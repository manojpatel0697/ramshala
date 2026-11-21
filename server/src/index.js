import { purgeOldPhotos } from './services/retention.js';
import { processQueue } from './services/notify.js';
import { config, validateConfig } from './config.js';
import { logger } from './logger.js';
import { migrate } from './migrate.js';
import { pool } from './db.js';
import { createApp } from './app.js';

const problems = validateConfig();
if (problems.length) { problems.forEach(p => logger.error('config', { problem: p })); process.exit(1); }
// On AWS migrations run as the master user in scripts/db-bootstrap.js; the app user cannot change tables.
if (process.env.SKIP_MIGRATIONS !== 'true') await migrate(m => logger.info(m));
// Clean expired sessions now and then.
setInterval(() => pool.query('DELETE FROM sessions WHERE expires_at < now()').catch(() => {}), 6 * 3600 * 1000).unref();
setInterval(() => processQueue().catch(e => logger.warn('alert queue failed', { err: e })), 15 * 60 * 1000).unref();
setInterval(() => purgeOldPhotos().catch(e => logger.warn('photo purge failed', { err: e })), 24 * 3600 * 1000).unref();

const server = createApp().listen(config.port, () => logger.info('listening', { port: config.port, env: config.nodeEnv }));
const stop = () => server.close(() => pool.end().finally(() => process.exit(0)));
process.on('SIGTERM', stop); process.on('SIGINT', stop);
process.on('unhandledRejection', e => logger.error('unhandledRejection', { err: e }));
