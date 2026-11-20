# Testing

| Kind | What it checks | Where | Command |
|---|---|---|---|
| Lint / static analysis | code errors, unused code, unsafe patterns | whole repo | `npm run lint` |
| Unit | AI brain, voice parser, fees, dates, plans, embeddings, crypto, OCR parsing, WhatsApp parsing, storage | `server/test/unit` | `npm run test:unit` |
| Integration (API) | every route against a real Postgres + pgvector (PGlite): auth, owner features, teachers, AI, WhatsApp webhook, plans, institute types | `server/test/integration` | `npm --prefix server test` |
| Security | tenant isolation, IDs from other centres, CSRF, SQL injection, stored script text, rate limiting, admin token, CloudFront-only access, headers | `server/test/integration/security.test.js`, `auth.test.js` | (part of the above) |
| Database / migrations | schema builds from zero, re-runs are no-ops, constraints reject bad data, every table scoped to a centre | `server/test/integration/migrations.test.js` | (part of the above) |
| Coverage | fails under 80% of lines (currently ~97%) | | `npm run test:coverage` |
| End-to-end (browser) | owner, teacher, computer institute, public demo, XSS — desktop Chrome | `e2e/*.spec.js` | `npm run test:e2e` |
| Mobile | no sideways scrolling on phone screens (Pixel 7) | `e2e/mobile.spec.js` | (part of the above) |
| Accessibility | WCAG 2.1 A/AA with axe-core on every screen, keyboard-only login | `e2e/a11y.spec.js` | (part of the above) |
| Load / performance | 10 concurrent users on dashboard data, Owner AI and the landing page; p97.5 and error-rate limits | `tests/load/load.js` | `npm run test:load` |
| Infrastructure | CDK stack: private encrypted DB, no SSH, CloudFront-only app, S3 locked down, alarms, budget, no wildcard IAM | `infra/test` | `npm run test:infra` |
| Dependency audit | known vulnerabilities in production packages | CI | `npm audit` |

`npm test` runs lint + unit + API + infrastructure tests (about 1 minute). `npm run test:all` adds the browser and load tests.

Browser tests use Playwright's Chromium (`npx playwright install chromium`), or your installed Chrome with `CHROME_PATH=/path/to/chrome`.

All of this runs in GitHub Actions on every push (`.github/workflows/ci.yml`).

## Writing tests

- API tests: `const app = await startApp()` from `server/test/integration/_harness.js` gives a fresh database with the demo centre; `app.client()` keeps its own login cookie like one browser.
- Demo logins: owner `98765 43210 / ramshala-demo`, teacher `98450 10001 / teacher-demo`.
- PGlite closes the connection after a failed SQL statement (real Postgres doesn't); when a test expects a database error, run `SELECT 1` afterwards (see `migrations.test.js`).
