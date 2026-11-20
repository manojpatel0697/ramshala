# Ramshala

**Tuition centre management** — marks by voice, attendance in a tap, fee receipts in a click, and parents get answers on WhatsApp about their own child only.
A product of **Theramify Technologies**, Bengaluru · [theramify.in](https://theramify.in)

## What's inside

- **Landing page** (`/`) — product site with features, how it works, trust & privacy.
- **Live demo** (`/#demo`) — pick Owner, Teacher or Parent. Opens with a made-up demo centre (Sunrise Tutorials, Bengaluru: 42 students, 12 batches, fees since June).
- **Owner:** dashboard, students, marks & exams, attendance, fees & receipts, enquiries, notices, teachers & timetable, settings & backup, Owner AI, knowledge, audit log.
- **Teacher:** speak marks (browser speech recognition), photo of marks sheet → data, tap attendance — teacher confirms before saving.
- **Parent:** WhatsApp-style chat; answers only about their own child.
- **PDFs:** fee receipts, fee paid sheet, pending list, report cards, attendance register. CSV export.

## Data

This version has no server: data lives in the browser's local storage on each device. Use **Settings & Backup** to download/restore a backup. **Settings → Start empty for real use** clears the demo data.

## Run / build

```bash
npm run build   # src/app.html + centre logo → public/index.html
npm start       # http://localhost:3000
```

## Deploy (Vercel)

Import the repo → Framework preset **Other** → Deploy. `vercel.json` sets the build, output (`public`) and security headers.

## Layout

```
src/app.html        app + landing (HTML/CSS/JS), {{LOGO}} placeholders for the demo centre's logo
src/assets/brand/   demo centre logo (Sunrise Tutorials, fictional) used on receipts and the WhatsApp preview
scripts/build.mjs   inlines assets → public/index.html
public/index.html   built single-file app
```

Brand: green `#0B6E4F`, marigold `#F59E0B`, fonts Plus Jakarta Sans + Inter. No purple.

## Design credits

- App layout and design tokens adapted from **TailAdmin** free Tailwind dashboard template (MIT License, © TailAdmin) — sidebar, header, metric cards, tables; brand colour changed to Ramshala green.
- Landing page layout adapted from [Landwind](https://github.com/themesberg/landwind) by Themesberg (MIT).
- Charts: ApexCharts (MIT). PDFs: jsPDF + jspdf-autotable (MIT). Font: Outfit (Google Fonts, OFL).
- Landing photos in `src/img/` were AI-generated in Canva (illustrative, not real people). Replace with the full-size Canva exports — same file names: `hero.jpg`, `tests.jpg`, `fees.jpg`, `parent.jpg`.
