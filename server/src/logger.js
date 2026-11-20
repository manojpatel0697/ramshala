// Structured JSON logs (one line per event) — easy to search in CloudWatch Logs Insights.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
const min = () => LEVELS[process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info')] ?? 20;

function write(level, msg, fields = {}) {
  if (LEVELS[level] < min()) return;
  const line = { t: new Date().toISOString(), level, msg, ...fields };
  if (fields.err instanceof Error) line.err = { message: fields.err.message, stack: fields.err.stack, code: fields.err.code };
  (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(JSON.stringify(line) + '\n');
}
export const logger = {
  debug: (m, f) => write('debug', m, f), info: (m, f) => write('info', m, f),
  warn: (m, f) => write('warn', m, f), error: (m, f) => write('error', m, f),
};
