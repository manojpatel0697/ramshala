# Ramshala architecture

## Big picture

```
Browser (owner / teacher)        WhatsApp (parents, adult learners)
        │ HTTPS                          │ Meta Cloud API webhook
        ▼                                ▼
   CloudFront ── secret header, CloudFront IPs only ──▶ EC2: Node.js app (Express 5)
                                                           ├── PostgreSQL 17 + pgvector (RDS, private subnets)
                                                           ├── S3 (marks-sheet photos, logos)
                                                              (marks-sheet photos read on the app server: PaddleOCR)
```

One Node.js process serves both the web app (`public/`) and the JSON API (`/api`). Everything runs in AWS Mumbai (`ap-south-1`) so data stays in India.

## Layers (server)

| Layer | Folder | Rule |
|---|---|---|
| HTTP | `server/src/app.js`, `middleware.js`, `auth.js` | security headers, request ids, sessions, CSRF check, error → JSON |
| Routes | `server/src/routes/` | validate input with zod, check role and plan, call services, write the audit log |
| Services | `server/src/services/` | business logic with no HTTP: AI brain, fees, plans, OCR, WhatsApp, storage |
| Data | `server/src/db.js`, `migrations/` | parameterised SQL only; every business table has `centre_id` |

Owner routes are split by feature: `routes/owner/{classes,students,staff,fees,academics,enquiries,knowledge,settings}.js`.

### Key decisions

- **Multi-tenant by `centre_id`.** Every query is scoped to the logged-in user's centre; `own()` loads a row only if it belongs to that centre, otherwise 404 (never "forbidden", so IDs from other centres reveal nothing).
- **Sessions, not JWTs.** A random token in an http-only, SameSite=Lax cookie; only its SHA-256 is stored, so sessions can be revoked (logout, password change, teacher removal).
- **AI in-house.** No paid AI API. `services/brain.js` does a domain "related or not" check, answers data questions with ready-made queries, and answers from the centre's documents with pgvector search + re-ranking. Embeddings (`services/embed.js`) are 384-dimensional so a neural model can replace them without a schema change.
- **The same brain for the app and WhatsApp.** Parents are answered only about their own child (or themselves for adult learners); anything unsure is handed to the owner.
- **Plans enforced on the server** (`services/plans.js`): limits on students, teachers and monthly AI/photo use; read-only (but exportable) after a trial or plan ends.
- **Owner-defined classes and institute types.** Nothing assumes "Class 8–10"; computer, language and arts institutes get course wording, adult learners and course fees.
- **Cheap infrastructure.** No NAT gateway or load balancer; a single EC2 instance behind CloudFront, replaced on deploy.

## Front end

`src/index.html` (skeleton) + `src/styles/NN-*.css` + `src/js/NN-*.js` are assembled by `scripts/build.mjs` into one file, `public/index.html`. The JS modules are classic scripts sharing one global scope; the number prefix is the load order.

| Module | Responsibility |
|---|---|
| `01-core` | icons, escaping, money and date helpers |
| `02-state` | `S` (centre data) and `U` (UI state) |
| `03-live` | live mode: API client, login, institute wording, settings/classes cards |
| `04-demo-data` … `08-commit` | demo mode (data in the browser) |
| `09-shell` | navigation, render loop, accessibility pass |
| `10-landing` … `13-parent-view` | screens |
| `14-files-pdf` | receipts, report cards, certificates, CSV |
| `15-actions`, `16-main` | user actions and start-up |

Rendering is "state → HTML string → `innerHTML`". All user text goes through `esc()`; an E2E test checks script injection is shown as text.

## Data model (main tables)

`centres` → `users` (owner/teacher), `classes` (owner-defined, with sections), `batches` (class × subject/batch × teacher × days), `students` ↔ `parents` (via `student_parents`, relation "Self" for adult learners) + `consents`, `attendance`, `exams` → `marks`, `fee_plans` → `fee_dues` → `payments`, `leads`, `messages`, `notices`, `knowledge_docs` → `knowledge_chunks` (vector), `ai_usage`, `audit_log`.
