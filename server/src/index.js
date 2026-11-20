import { config } from './config.js';
import { migrate } from './migrate.js';
import { pool } from './db.js';
import { createApp } from './app.js';

await migrate();
// Clean expired sessions now and then.
setInterval(() => pool.query('DELETE FROM sessions WHERE expires_at < now()').catch(() => {}), 6 * 3600 * 1000).unref();

const server = createApp().listen(config.port, () => console.log(`Ramshala listening on :${config.port} (${config.nodeEnv})`));
const stop = () => server.close(() => pool.end().finally(() => process.exit(0)));
process.on('SIGTERM', stop); process.on('SIGINT', stop);
