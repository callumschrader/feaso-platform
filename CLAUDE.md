# CLAUDE.md — Feasibility Platform (JAC Projects)

@AGENTS.md

Multi-user development feasibility platform for NSW. v1 covers **duplex (dual occupancy)** and **townhouses**. Class 2 apartments and industrial/self-storage come later, so the calculation engine stays **modular per development type**.

Specs live in `/docs`. Read them before starting a work package:
`requirements.md`, `data-model.md`, `calc-spec.md`, `research-brief.md`, `benchmarks.json`, `reference/` (current single-page tool + `reference-engine.js`), and `changelog.md` (what each phase delivered).

## Standing rules

1. API keys and secrets only on the server, never in browser code or in Git.
2. Every calculation has a unit test.
3. Ask before changing the database schema.
4. One work package at a time: plan first, then wait for approval.
5. Update `/docs` and `CLAUDE.md` at the end of each task.

How these apply in this codebase:
- Only `NEXT_PUBLIC_*` variables may reach the browser. `SUPABASE_SECRET_KEY` is read only in `src/lib/supabase/admin.ts`, which imports `server-only`. Any file that reads secrets or calls paid APIs (Claude, Domain) must `import "server-only"`.
- `.env.local` is git-ignored. `.env.example` holds the variable names only, never values.
- Schema changes go through migrations in `/supabase/migrations`, and only after approval. `docs/data-model.md` is the source of truth.
- The engine must reproduce `docs/benchmarks.json` within $1 for money and 0.0001 for ratios.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router, TypeScript, `src/` dir, `cacheComponents` on) |
| Styling | Tailwind CSS v4 (theme tokens in `src/app/globals.css`, no tailwind config file) |
| Font | Jost via `next/font/google` (self-hosted at build time) |
| Database / auth | Supabase Postgres, Sydney (ap-southeast-2), via `@supabase/supabase-js` + `@supabase/ssr` |
| Tests | Vitest (node environment) |
| Hosting | Vercel, functions pinned to `syd1` (`vercel.json`) |
| Node | 24 LTS or later (`engines` in `package.json`) |

Next.js 16 differs from older versions. Check `node_modules/next/dist/docs/` before using an unfamiliar API. Under `cacheComponents`, request-time data (cookies, uncached fetches) must sit inside `<Suspense>`. Call `await connection()` when output must not be prerendered at build time.

### Theme tokens (JAC Projects)

| Token | Hex | Use |
| --- | --- | --- |
| `cream` | #F3EBDD | page background (`bg-cream`) |
| `olive` | #313D2A | primary text and buttons (`text-olive`, `bg-olive`) |
| `tan` | #9C8462 | accent, focus ring (`text-tan`, `border-tan`) |

Accessibility: visible focus (global `:focus-visible`), touch targets at least 44 px (`min-h-11`), and pages readable on a phone.

## Folder structure

```
/
├─ CLAUDE.md, AGENTS.md      agent instructions (AGENTS.md is maintained by Next.js)
├─ docs/                     specs, benchmarks, reference tool, changelog
├─ public/                   static assets
├─ src/
│  ├─ app/                   App Router routes
│  │  ├─ layout.tsx          Jost font, metadata, theme
│  │  ├─ globals.css         Tailwind + JAC theme tokens
│  │  └─ page.tsx            home: "Initial Feaso" + Supabase status
│  └─ lib/
│     └─ supabase/
│        ├─ config.ts        reads public URL + publishable key (pure, tested)
│        ├─ health.ts        server-side reachability check
│        ├─ server.ts        RLS client for server code (publishable key + cookies)
│        └─ admin.ts         secret-key client, bypasses RLS, server-only
├─ .env.example              variable names only
├─ vercel.json               region syd1
└─ vitest.config.mts
```

Planned additions (not created yet):
```
src/lib/engine/
├─ core/          duty, comp stats, costs, finance, IRR, solvers (shared)
├─ duplex/        product rules + standards tests
└─ townhouses/    product rules + standards tests
supabase/migrations/   schema (after approval)
```
Engine modules are pure TypeScript with no React, Supabase or I/O. Each `*.ts` has a sibling `*.test.ts`.

## Run locally

Prerequisites: Node 24 or later, npm.

```bash
npm install
cp .env.example .env.local     # then fill in the 3 values in a text editor
npm run dev                    # http://localhost:3000
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | dev server |
| `npm run build` / `npm start` | production build / serve |
| `npm run lint` | ESLint |
| `npm test` | Vitest, single run |
| `npm run test:watch` | Vitest, watch mode |

Restart `npm run dev` after editing `.env.local`. The home page shows **Supabase: connected** once the URL and publishable key are set and the project is reachable.

## Deploying (Vercel)

- Import the GitHub repo in Vercel. The framework preset is Next.js, and no build settings need changing.
- Add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` in Project Settings → Environment Variables.
- `vercel.json` pins functions to `syd1`.
- `NEXT_PUBLIC_*` values are copied into the build, so redeploy after changing them.

## Git

- Work happens on feature branches (e.g. `phase-2-setup`). Never commit directly to `main`.
