# Working on Ramshala

## Setup

```bash
npm run setup        # installs root, server and infra packages
npm run dev          # builds the web app and starts http://localhost:8080/app with demo data
```

## Workflow

1. Branch from `main` (`feature/…`, `fix/…`).
2. Make the change with a test: unit test for logic in `server/src/services`, API test for routes, Playwright test for screens.
3. `npm run build` if you changed `src/` (CI checks `public/index.html` is up to date).
4. `npm test` (and `npm run test:e2e` for UI changes) must pass.
5. Open a pull request; CI must be green before merging. Deploy with `cd infra && npx cdk deploy`.

## Conventions

- Server: ES modules, `async`/`await`, input validated with zod in routes, SQL always parameterised (`$1`), every query scoped by `centre_id`, business logic in `services/` (no `req`/`res` there).
- Every data change writes an audit-log line.
- New database changes go in a new numbered file in `server/src/migrations/` — never edit a migration that has been deployed.
- Front end: put code in the module that owns the screen; all user text through `esc()`; labels before their inputs (the accessibility pass links them).
- Brand: green `#0B6E4F`, marigold `#F59E0B`. Never purple.
- Commit messages: imperative summary line ("Add instalment fees"), then why.
