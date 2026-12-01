# Changelog

## Phase 3a: Database (1 Dec 2026, branch `phase-3-auth`)

Delivered:
- **Supabase CLI** (`supabase` dev dependency, v3) and the `supabase/` folder. Migrations target a project explicitly with `--remote=<ref>`, so no `link` step is needed.
- **7 migrations**, applied to staging, tested, then applied to production:
  1. `organisations_memberships`: tables, role helpers in the `private` schema, the last-Admin trigger
  2. `site_tables`: sites, scenarios, research_runs, sales_evidence, lender_terms, reports, with same-org foreign keys and locked key columns
  3. `audit_log`: table, automatic create/update/delete/publish triggers, `log_event()` for export/share/research
  4. `rls`: RLS on every table, policies per `data-model.md`, no anonymous access
  5. `api_spend_view`: monthly research spend per org
  6. `seed_jac_projects`: "JAC Projects" with the default rates and settings
  7. `api_grants`: explicit Data API grants (see Notes)
- **Database tests** (`npm run test:db`, 67 tests) run against the staging project only:
  - users in a second org can't read or write our rows
  - Viewers can't write anything
  - Analysts are kept apart from each other's private sites; Admins can read and edit everything
  - the last Admin can't be removed
  - the audit log records changes and can't be tampered with
  - anonymous callers read nothing
- **Production guard** (`src/lib/supabase/project-ref.ts`, unit-tested): the database tests refuse to run unless `.env.test.local` points at the declared staging project and not production.
- **Generated types:** `src/lib/supabase/database.types.ts`.
- **`.gitignore`:** now covers `docs/import/` (real site exports, read locally by the 3c import script only) and the CLI's local state.

Notes:
- **Missing grants:** these Supabase projects grant no table access to `anon`, `authenticated` or `service_role` by default. The first staging test run failed with "permission denied" until migration 7 added explicit, least-privilege grants. New tables always need grants as well as RLS.
- **Approved additions** beyond the tables in `data-model.md`: same-org foreign keys, the `research_runs.status` check, the last-Admin trigger, `api_spend` as a view. Also added: a unique `reports.public_token` and locked key columns. All are documented in `data-model.md` → "Implementation notes".
- **Production check:** verified read-only after the push. 7 migrations recorded; RLS on all 9 tables; policies, grants and function permissions as designed; the seed row present. The production types are identical to staging's.

## Phase 2: Site establishment (30 Nov 2026, branch `phase-2-setup`)

Delivered:
- Next.js 16.4 app (TypeScript, App Router, `src/`), Tailwind CSS v4, ESLint.
- JAC Projects theme: cream #F3EBDD background, olive #313D2A, tan #9C8462 accent, Jost font. Visible keyboard focus.
- Supabase wiring:
  - `.env.local` placeholders (git-ignored) and a matching `.env.example`
  - a server-side status check on the home page, using the Auth health endpoint (no tables needed)
  - client helpers: an RLS server client, plus a secret-key admin client guarded by `server-only`
- Home page: "Initial Feaso" with a Supabase status badge (connected / not connected / not configured).
- Vercel: `vercel.json` pins functions to `syd1`.
- Vitest, with one smoke test (`src/lib/supabase/config.test.ts`) and `npm test`.
- `CLAUDE.md`: stack, structure, how to run, standing rules.

Notes:
- `@types/node` is pinned to v24 to match Vercel's Node 24 LTS (Vitest 5 requires ≥ 22).
- No database schema or migrations yet. Schema work needs approval per `data-model.md`.

Still to do in this phase:
- Owner fills in `.env.local` and confirms that the badge shows "connected".
- Connect Vercel to the repo and add the 3 environment variables.
