# Changelog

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
