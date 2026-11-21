// All runtime settings come from environment variables (set by the EC2 user data on AWS, or .env locally).
const env = process.env;
const bool = (v, d = false) => (v == null || v === '' ? d : /^(1|true|yes)$/i.test(v));

export const config = {
  port: +(env.PORT || 8080),
  nodeEnv: env.NODE_ENV || 'development',
  isProd: env.NODE_ENV === 'production',
  // Either DATABASE_URL, or the standard PGHOST / PGUSER / PGPASSWORD / PGDATABASE variables (used on AWS).
  databaseUrl: env.DATABASE_URL || '',
  dbSsl: env.DB_SSL || '',                       // '' | 'rds' (verify with the RDS CA bundle) | 'require'
  dbPoolMax: +(env.PG_POOL_MAX || 10),
  // 32+ random chars. Encrypts stored WhatsApp tokens.
  appSecret: env.APP_SECRET || 'dev-only-secret-change-me-dev-only-secret',
  adminToken: env.ADMIN_TOKEN || '',             // Theramify platform admin API (empty = disabled)
  originVerify: env.ORIGIN_VERIFY || '',         // header CloudFront adds; requests without it are refused
  allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
  publicUrl: env.PUBLIC_URL || 'http://localhost:8080',
  cookieSecure: bool(env.COOKIE_SECURE, env.NODE_ENV === 'production'),
  sessionDays: +(env.SESSION_DAYS || 30),
  allowSignup: bool(env.ALLOW_SIGNUP, true),
  timezone: env.APP_TZ || 'Asia/Kolkata',
  // Storage: 's3' on AWS, 'local' for development
  storage: env.STORAGE || (env.S3_BUCKET ? 's3' : 'local'),
  s3Bucket: env.S3_BUCKET || '',
  awsRegion: env.AWS_REGION || 'ap-south-1',
  localUploadDir: env.LOCAL_UPLOAD_DIR || './.uploads',
  // Marks-sheet photos are read on this server (PaddleOCR). 'none' switches it off.
  ocrProvider: env.OCR_PROVIDER || 'paddle',
  // WhatsApp Cloud API (Meta)
  waVerifyToken: env.WA_VERIFY_TOKEN || '',
  waAppSecret: env.WA_APP_SECRET || '',
  waGraphVersion: env.WA_GRAPH_VERSION || 'v23.0',
  waDryRun: bool(env.WA_DRY_RUN, false),
  waDryRunDelayMs: +(env.WA_DRY_RUN_DELAY_MS || 0), // load tests: pretend each Meta call takes this long
};

/** Refuse to start in production with unsafe or missing settings (fail fast instead of failing later). */
export function validateConfig(c = config) {
  if (!c.isProd) return [];
  const problems = [];
  if (!c.appSecret || c.appSecret.length < 32 || c.appSecret.startsWith('dev-only')) problems.push('APP_SECRET must be a random value of at least 32 characters');
  if (!c.originVerify) problems.push('ORIGIN_VERIFY must be set (the app should only be reachable through CloudFront)');
  if (c.storage === 's3' && !c.s3Bucket) problems.push('S3_BUCKET must be set when STORAGE=s3');
  if (!c.cookieSecure) problems.push('COOKIE_SECURE must be true in production');
  if (!c.databaseUrl && !process.env.PGHOST) problems.push('DATABASE_URL or PGHOST must be set');
  return problems;
}
