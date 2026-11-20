// Load test: many teachers/owners using the app at once against the test server.
//   npm run test:load            (starts its own test server)
// Fails if p97.5 latency or the error rate goes over the limits below.
import autocannon from 'autocannon';
import { spawn } from 'node:child_process';

const BASE = process.env.BASE_URL || 'http://localhost:8091';
const LIMITS = { p97_5Ms: Number(process.env.P975_MS || 800), errorRate: 0.01 };
const DURATION = Number(process.env.DURATION || 15);

async function waitFor(url, ms = 120000) { const end = Date.now() + ms; while (Date.now() < end) { try { if ((await fetch(url)).ok) return; } catch {} await new Promise(r => setTimeout(r, 500)); } throw new Error('server did not start'); }

let server;
if (!process.env.BASE_URL) {
  server = spawn(process.execPath, ['server/scripts/test-server.js'], { env: { ...process.env, PORT: '8091', TEST_DB_PORT: '54391', LOG_LEVEL: 'error', RATE_API_PER_MIN: '1000000', RATE_AI_PER_MIN: '1000000' }, stdio: 'ignore' });
  await waitFor(BASE + '/api/health');
}
const login = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9876543210', password: 'ramshala-demo' }) });
const cookie = login.headers.get('set-cookie').split(';')[0];
// Lift the monthly AI limit for the test centre (Pro plan) so we measure speed, not the plan limit.
if (!process.env.BASE_URL) {
  const admin = { authorization: 'Bearer test-admin', 'content-type': 'application/json' };
  const centres = await (await fetch(BASE + '/api/admin/centres', { headers: admin })).json();
  await fetch(BASE + '/api/admin/centres/' + centres[0].id, { method: 'PATCH', headers: admin, body: JSON.stringify({ plan: 'pro', sub_status: 'active' }) });
}

const scenarios = [
  { title: 'Owner dashboard data (GET /api/state)', path: '/api/state', method: 'GET' },
  { title: 'Owner AI question (POST /api/ai/owner)', path: '/api/ai/owner', method: 'POST', body: JSON.stringify({ q: 'Who has not paid fees this month?' }) },
  { title: 'Landing page (GET /)', path: '/', method: 'GET' },
];
let failed = false;
for (const s of scenarios) {
  const r = await autocannon({ url: BASE + s.path, method: s.method, body: s.body, headers: { cookie, 'content-type': 'application/json' }, connections: 10, duration: DURATION });
  const total = r.requests.total, errors = r.errors + r.non2xx, rate = total ? errors / total : 1;
  const ok = r.latency.p97_5 <= LIMITS.p97_5Ms && rate <= LIMITS.errorRate;
  if (!ok) failed = true;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${s.title}: ${Math.round(r.requests.average)} req/s, p50 ${r.latency.p50} ms, p97.5 ${r.latency.p97_5} ms, errors ${errors}/${total}`);
}
server?.kill();
console.log(`Limits: p97.5 ≤ ${LIMITS.p97_5Ms} ms, errors ≤ ${LIMITS.errorRate * 100}%. Note: the test database (PGlite) is much slower than RDS, so production numbers are better.`);
process.exit(failed ? 1 : 0);
