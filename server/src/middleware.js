// Request id + access log. The id is returned in X-Request-Id so a user's error can be traced in the logs.
import { randomUUID } from 'node:crypto';
import { logger } from './logger.js';

export function requestContext(req, res, next) {
  const incoming = req.get('x-request-id') || req.get('x-amz-cf-id');
  req.id = incoming && /^[\w=.-]{8,128}$/.test(incoming) ? incoming : randomUUID();
  res.set('X-Request-Id', req.id);
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    if (req.path === '/api/health') return;
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    logger.info('request', { id: req.id, method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, ms: Math.round(ms), user: req.user?.id, centre: req.user?.centre_id });
  });
  next();
}
