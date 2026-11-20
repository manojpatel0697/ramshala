# Launch checklist & handover

Things that need a decision or an account only the owner (Theramify) can do. Everything else is already set up in code.

## Before going live

- [ ] **Domain** — pick it (e.g. `ramshala.in` or `app.ramshala.in`), buy it at GoDaddy, request an ACM certificate in **us-east-1** for the domain (and `www.` if it is a main domain), then deploy with `-c domainName=… -c certificateArn=…` (`-c wwwRedirect=false` for a sub-domain like `app.…`). Add the CNAME(s) in GoDaddy pointing to the `CloudFrontDomain` output.
- [ ] Set `PUBLIC_URL=https://<domain>` by adding it to the `Ramshala/app` secret, then restart the app (used for canonical links, sitemap and the cross-site check).
- [ ] **Legal pages** (`src/pages/*.html`) — confirm: full postal address for the business, Udyam registration number, Grievance Officer name (drafted as Manoj Patel R), refund rules (drafted: monthly not refundable once started; yearly refundable within 14 days), and have a lawyer review them. Rebuild with `npm run build`.
- [ ] **Launch offer** ("first 50 centres") — make sure you honour it and remove it when the 50 are taken (`OFFER_SEATS` in `src/js/10-landing.js`).
- [ ] **Search** — after the domain is live: add it to Google Search Console, submit `/sitemap.xml`; create or link a Google Business Profile for Theramify Technologies.
- [ ] **Analytics (optional)** — build with `GA4_ID=G-XXXXXXX npm run build`. The cookie banner and consent then switch on automatically; without it, no analytics or banner is used.
- [ ] **Uptime check** — add a free external monitor (e.g. UptimeRobot) on `https://<domain>/api/health` alerting your phone. (AWS already e-mails on server failure, app errors, low disk and budget.)
- [ ] **WhatsApp** — Meta app, number, permanent token, webhook (see README → Connect WhatsApp).
- [ ] **Real devices** — try Safari on an iPhone and Firefox once; automated tests cover Chrome on desktop and an Android-size phone. CI can also run Firefox/WebKit (`npx playwright install firefox webkit`, add projects in `playwright.config.js`).

## Running it

| Task | How |
|---|---|
| Deploy an update | `npm run build && cd infra && npx cdk deploy` (3–5 min downtime when code changes) |
| Switch a plan on after payment | Session Manager → `admin.js plan <centre-id> growth active 2027-12-31` (README) |
| Logs | CloudWatch → Log groups → `/Ramshala/app` (JSON; search `level = "error"`) |
| Backups | RDS: automatic nightly, 7 days (restore = "Restore to point in time"). S3 files: versioned, deleted versions kept 30 days. Owners can export everything from Settings. |
| Secrets | AWS Secrets Manager: `Ramshala/app`, `Ramshala/db`, `Ramshala/db-app`, `Ramshala/origin-verify`. Rotate by editing the value and restarting the app. |
| Tests | `npm test` (fast) · `npm run test:all` (adds browser, accessibility, load) · CI runs on every push |

## Security notes

- The app connects to the database as `ramshala_app`, which can read/write rows but not change tables. Migrations run as the master user only at start-up.
- Git history was scanned for secrets (none found). If a secret is ever committed, rotate it in Secrets Manager first, then remove it from history.
- Report vulnerabilities: see `SECURITY.md`.
