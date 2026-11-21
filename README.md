# Ramshala

**Tuition, coaching and training centre management** — for school tuitions, exam coaching, computer/IT institutes, spoken English & languages, music/dance/art classes. Marks by voice, attendance in a tap, fee receipts in a click, and parents get answers on WhatsApp about their own child only.
A product of **Theramify Technologies**, Bengaluru · [theramify.in](https://theramify.in)

| URL | What it is |
|---|---|
| `/` | Landing page (features, pricing, FAQ) |
| `/#demo` | Click-through demo with made-up data, saved in the visitor's browser only |
| `/app` | **The real product** — owners and teachers log in; data lives in PostgreSQL on AWS |

## What's in the real app (`/app`)

- **Sign-up:** a centre owner creates the centre with their mobile number → 2-day free trial with every Growth feature.
- **Every kind of institute:** at sign-up the owner picks what they teach (school tuition, exam coaching, computer/IT, languages, music/dance/arts, other). The app then uses the right words (Class vs Course, Teacher vs Trainer, Subject vs Batch name) and defaults.
- **Adult learners:** for computer, language and hobby courses the student can be their own WhatsApp contact — no parent needed.
- **Fee types:** monthly, every 3 months, one-time course fee, or a course fee split into monthly instalments (e.g. ₹9,000 in 3 parts). Course fees are created when the student joins; monthly ones are generated each month.
- **Course completion:** mark a student's course completed and download a certificate of completion (PDF).
- **Any day:** batches can run on Sundays too (weekend batches).
- **Classes are the owner's own:** any class or course name ("Class 6", "8th Std", "PUC 1", "NEET 2027", "Spoken English") with optional sections (A, B, C…) and board. Renaming a class moves its batches, students, fee plan and notices with it. Voice marks and the AI recognise the centre's own class names.
- **Owner:** dashboard, students, marks & exams, attendance, fees & numbered receipts (PDF), enquiries, notices, WhatsApp chats, teachers & timetable, settings, Owner AI, knowledge, audit log, full data export.
- **Teachers:** own login (owner creates it, teacher sets their own password at first login). Speak or type marks and absentees, photo of the marks sheet → data (read on our own server with open-source PaddleOCR), tap attendance. Nothing is saved until the teacher confirms. Teachers only see their own classes — no fees, no parent numbers.
- **Parents:** WhatsApp only. Ramshala answers marks, attendance, fees, timings, tests and notices about **their own child**; asking about another child is refused; unsure questions go to the owner. Unknown numbers become admission enquiries.
- **AI, built in-house (no paid AI API):** a domain "related or not" check, ready-made data answers, and retrieval over the centre's own documents with **pgvector**. Embeddings are made on our own server.
- **Plans enforced on the server:** Starter (no AI; parents get a numbered WhatsApp menu), Plus, Growth, Pro — student/teacher limits, monthly AI and photo-read limits. When a trial or plan ends the centre becomes read-only (view + export still work).
- **Privacy (DPDP):** WhatsApp consent per parent, delete-everything-for-a-student, export, audit log, data in India (AWS Mumbai).

## Layout

```
src/index.html        page skeleton
src/styles/NN-*.css   styles (06-accessibility.css loads last)
src/js/NN-*.js        web app modules, in load order (see docs/ARCHITECTURE.md)
scripts/build.mjs     assembles src/ → public/index.html (committed) + bundles PDF/chart libraries
server/               Node.js API (Express 5, PostgreSQL + pgvector)
  src/routes/owner/   owner features: classes, students, staff, fees, academics, enquiries, knowledge, settings
  src/routes/         auth, teacher work + AI, WhatsApp webhook, admin
  src/services/       AI brain, embeddings, fees, plans, OCR, WhatsApp, storage
  src/migrations/     database schema (numbered, applied once)
  test/unit, test/integration
e2e/                  browser tests (desktop, phone, accessibility)
tests/load/           load test
infra/                AWS CDK stack + infrastructure tests
docs/                 ARCHITECTURE.md, TESTING.md
```

## Run it on your laptop

Needs Node.js 20+. No database install — development uses PGlite (Postgres in WebAssembly, with pgvector).

```bash
npm run setup                 # install everything (root, server, infra)
npm run dev                   # http://localhost:8080/app
npm test                      # lint + unit + API + infrastructure tests
npm run test:all              # + browser (desktop, phone, accessibility) and load tests
```

**Going live?** See [docs/LAUNCH.md](docs/LAUNCH.md) for the launch checklist and handover notes.

See [docs/TESTING.md](docs/TESTING.md) for every kind of test and [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow.

The first `npm run dev` creates a demo centre: owner **98765 43210 / ramshala-demo**, teacher **98450 10001 / teacher-demo**. Delete `server/.devdb` to start fresh.

## Deploy to AWS (Mumbai)

### One-time setup (on your computer)

1. Install **Node.js 20+** and the **AWS CLI v2**.
2. In the AWS console create an IAM user (or use IAM Identity Center) with `AdministratorAccess` for deploying, then run `aws configure` → region `ap-south-1`.
3. Bootstrap CDK once per account/region:
   ```bash
   cd infra && npm install
   npx cdk bootstrap aws://<your-12-digit-account-id>/ap-south-1
   ```

### Deploy

```bash
npm run build                                   # in the repo root, so public/index.html is fresh
cd infra
npx cdk deploy -c alertEmail=manoj@theramify.in
```

Takes about 15–20 minutes the first time (the database is the slow part). At the end CDK prints:

- `AppUrl` → `https://dxxxxxxxx.cloudfront.net/app` — open it and create the first centre.
- `WhatsAppWebhookUrl`, `InstanceId`, `AppSecretName`, `DatabaseEndpoint`, `LogGroup`.

Confirm the SNS e-mail AWS sends you, so alarms and the budget alert reach you.

To ship an update later: commit, `npm run build`, `cd infra && npx cdk deploy`. If the app code changed the server is replaced — expect 3–5 minutes of downtime, so deploy late at night. The database and files are not touched.

### Your own domain (e.g. `app.ramshala.in`)

1. AWS console → **Certificate Manager → region N. Virginia (us-east-1)** → request a public certificate for `app.ramshala.in`, validate it with the CNAME record in GoDaddy DNS.
2. Deploy with the domain: `npx cdk deploy -c domainName=app.ramshala.in -c certificateArn=<arn from step 1> -c alertEmail=...`
3. In GoDaddy DNS add `CNAME app → <CloudFrontDomain output>`.

You can save these in `infra/cdk.json` under `context` so you don't retype them.

### Connect WhatsApp (Meta Cloud API)

1. In Meta for Developers create an app → add **WhatsApp** → add the centre's business number and create a **permanent system-user token**.
2. AWS console → **Secrets Manager → `Ramshala/app`** → *Retrieve secret value → Edit* → add keys:
   `WA_APP_SECRET` (Meta app → Settings → Basic → App secret) and `WA_VERIFY_TOKEN` (any long random text you choose).
3. Restart the app so it picks them up (see *Run a command on the server* below): `sudo systemctl restart ramshala`.
4. Meta → WhatsApp → Configuration → Callback URL = `WhatsAppWebhookUrl`, Verify token = your `WA_VERIFY_TOKEN`, subscribe to **messages**.
5. In Ramshala → Settings → WhatsApp, paste the **Phone number ID** and the token. Parents' messages now get answered and show under WhatsApp chats.

Replies to parents are only sent within WhatsApp's 24-hour window after the parent's last message (no outbound automations in this version).

### Run a command on the server

AWS console → EC2 → the `Ramshala/App` instance → **Connect → Session Manager** (no SSH keys needed). Useful commands:

```bash
sudo systemctl status ramshala            # is it running
sudo tail -n 100 /var/log/ramshala/app.log
sudo systemctl restart ramshala           # after changing the Ramshala/app secret
# Theramify admin: list centres, switch a plan on after payment, extend a trial, reset an owner's password
sudo bash -c 'set -a; . /etc/ramshala.env; cd /opt/ramshala/app/server; node scripts/admin.js list'
sudo bash -c 'set -a; . /etc/ramshala.env; cd /opt/ramshala/app/server; node scripts/admin.js plan <centre-id> growth active 2027-12-31'
sudo bash -c 'set -a; . /etc/ramshala.env; cd /opt/ramshala/app/server; node scripts/admin.js extend-trial <centre-id> 14'
sudo bash -c 'set -a; . /etc/ramshala.env; cd /opt/ramshala/app/server; node scripts/admin.js reset-owner-password 98xxxxxxxx'
# optional: create the Sunrise Tutorials demo centre on the live server for sales demos
sudo bash -c 'set -a; . /etc/ramshala.env; cd /opt/ramshala/app/server; node scripts/seed-demo.js'
```

The same admin actions are also available over HTTPS: `GET /api/admin/centres` and `PATCH /api/admin/centres/<id>` with header `Authorization: Bearer <ADMIN_TOKEN>` (the token is in `/etc/ramshala.env` on the server, or set your own `ADMIN_TOKEN` key in the `Ramshala/app` secret).

### What it costs (approximate, Mumbai, before credits)

| Item | ~USD / month |
|---|---|
| EC2 t4g.medium (app, 4 GB — the photo reader needs ~1 GB) + 20 GB disk | 20 |
| RDS PostgreSQL db.t4g.micro + 20 GB | 15 |
| Public IPv4 address | 4 |
| CloudFront, S3, Secrets Manager, CloudWatch logs | 3–5 |
| **Total** | **about $43–46 (≈ ₹3,800–4,100)** |

There is no NAT gateway or load balancer, which keeps the bill low. AWS Activate credits cover this. Check current prices in the AWS Pricing Calculator; the budget alarm e-mails you at 80% of `monthlyBudgetUsd` (default $50).

### Backups and safety

- RDS automated backups every night (kept 7 days), encrypted storage, deletion protection on. Deleting the stack keeps a final snapshot.
- The database is in private subnets with no internet access; only the app server can reach it.
- The app only accepts traffic from CloudFront (CloudFront IP ranges + a secret header).
- Passwords are bcrypt-hashed; sessions are random tokens in http-only cookies; WhatsApp tokens are encrypted in the database.
- Logs go to CloudWatch (`/Ramshala/app`), kept 3 months. The instance recovers automatically if its AWS host fails.

## Notes and limits of this version

- Voice uses the browser's speech recognition (Chrome / Edge). On other browsers teachers type instead.
- Marks-sheet photos are read on the app server by PaddleOCR v4 (open source, ONNX): the photo is straightened (tilt found by projection profile), text boxes are grouped into rows, and each row gives a name and a score. No outside service, no per-photo charge. On our 4-sheet test set (tilted, blurred, noisy, 87 rows) it read 99% of rows right in 2–4 s per photo; Tesseract read 61%. Unclear rows are flagged for the teacher.
- The AI embeddings are a fast in-house hashing model (384 dimensions, same size as bge-small-en), so a neural embedding model can replace it later without changing the database.
- No online payments (Razorpay) and no outbound WhatsApp automations yet — planned for the next phase.
- English only.

## Vercel

The landing page and `/#demo` still deploy on Vercel exactly as before (`vercel.json`). `/app` needs the server, so use the AWS URL for the real product.

## Design credits

- App layout and design tokens adapted from **TailAdmin** free Tailwind dashboard template (MIT License, © TailAdmin); brand colour changed to Ramshala green.
- Landing page layout adapted from [Landwind](https://github.com/themesberg/landwind) by Themesberg (MIT).
- Charts: ApexCharts (MIT). PDFs: jsPDF + jspdf-autotable (MIT), bundled locally.
- Landing photos in `src/img/` were AI-generated in Canva (illustrative, not real people).

Brand: green `#0B6E4F`, marigold `#F59E0B`. No purple.
