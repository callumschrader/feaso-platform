# CLAUDE.md — Feasibility Platform (JAC Projects)

@AGENTS.md

Multi-user development feasibility platform for NSW. v1 covers **duplex (dual occupancy)** and **townhouses**. Class 2 apartments and industrial/self-storage come later, so the calculation engine stays **modular per development type**.

Specs live in `/docs`. Read them before starting a work package:
`requirements.md`, `data-model.md`, `calc-spec.md`, `research-brief.md`, `benchmarks.json`, `benchmarks-townhouses.json`, `benchmarks-risk-allowances.json`, `benchmarks-pathways.json`, `reference/` (current single-page tool + `reference-engine.js`), and `changelog.md` (what each phase delivered).

## Standing rules

1. API keys and secrets only on the server, never in browser code or in Git.
2. Every calculation has a unit test.
3. Ask before changing the database schema.
4. One work package at a time: plan first, then wait for approval.
5. Update `/docs` and `CLAUDE.md` at the end of each task, **on the feature branch before the owner merges**, never on a follow-up docs branch (owner, 20 Dec 2026).
6. **A release never requires a list backfill** (owner, 20 Dec 2026; built as step 1 of Package C1). After a change to rule packs or To resolve rules, a stale site shows "—" on the Sites list and refreshes its saved list values when it's next opened or saved. `recalc:results -- --list-only` is optional. The list itself never runs the engine.

How these apply in this codebase:
- Only `NEXT_PUBLIC_*` variables may reach the browser. `SUPABASE_SECRET_KEY` is read only in `src/lib/supabase/admin.ts`, which imports `server-only`. Any file that reads secrets or calls paid APIs (Claude, Domain) must `import "server-only"`.
- `.env.local` is git-ignored. `.env.example` holds the variable names only, never values.
- Schema changes go through migrations in `/supabase/migrations`, and only after approval. `docs/data-model.md` is the source of truth.
- Every new table needs RLS policies **and** explicit grants. These Supabase projects don't auto-grant tables to API roles (see `…_api_grants.sql`).
- Never edit a migration that has already been applied. Add a new one.
- The engine must reproduce `docs/benchmarks.json`, `docs/benchmarks-townhouses.json` and `docs/benchmarks-risk-allowances.json` within $1 for money and 0.0001 for ratios.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router, TypeScript, `src/` dir, `cacheComponents` on) |
| Styling | Tailwind CSS v4 (theme tokens in `src/app/globals.css`, no tailwind config file) |
| Font | Jost via `next/font/google` (self-hosted at build time) |
| Database / auth | Supabase Postgres, Sydney (ap-southeast-2), via `@supabase/supabase-js` + `@supabase/ssr` |
| Tests | Vitest (node environment); database tests run against a staging Supabase project |
| Supabase CLI | `supabase` v3 dev dependency, run with `npx supabase` |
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
├─ docs/                     specs, benchmarks, reference tool, changelog, worked-examples/ (hand-checkable examples)
├─ public/                   static assets
├─ src/
│  ├─ proxy.ts               session refresh + signed-out redirect (Next 16 "proxy")
│  ├─ app/                   App Router routes (admin/: users, sites (delete), councils (D5c), feedback, settings and spend, with the Users | Sites | Councils | Feedback | Settings | Spend menu)
│  │  ├─ layout.tsx          Jost font, metadata, theme
│  │  ├─ globals.css         Tailwind + JAC theme tokens
│  │  ├─ login/              password + sign-in link (public)
│  │  ├─ auth/               confirm (public), set-password, mfa, signed-out (clears an ended session), sign-out action
│  │  ├─ no-access/          signed in but no membership
│  │  └─ (app)/              signed-in area: JACulator header layout, Sites (/), precedents (the log, C2b),
│  │                          account/ (Account settings: password, 2FA), feedback/ (My feedback, the header's Feedback button),
│  │                          sites/[id] (overview; quick/, full/[step]/, prior/ (documents, money, site evidence; [runId]/ reviews one), research/; site-data.ts loads every
│  │                          site page, site-chrome.tsx the header: the Overview and Research tabs, where research stands, and the stage tracker), sites/new, admin/*
│  ├─ components/            ui.tsx (JAC form/button styles), submit-button, supabase-status,
│  │                         feaso/ (verdict, stats, quick and full results, sensitivity grid, form inputs)
│  └─ lib/
│     ├─ engine/             feasibility engine, pure TS (see "Calculation engine")
│     │  ├─ index.ts         runFeasibility(devType, …), module registry, public exports
│     │  ├─ core/            duty (+ duty-tables), comps, costs, finance, s-curve, cashflow, irr,
│     │  │                   revenue, calc, solvers, sensitivity, analyse, checklist, verdict,
│     │  │                   risk (checklist issues, allowances), validate, defaults, module (DevTypeModule contract), sales-timing
│     │  │                   (staged sales), standards-marks (unconfirmed/variation rules shared by types)
│     │  ├─ duplex/          exits, product rules, standards tests
│     │  ├─ townhouses/      exits, defaults, product rules, standards tests (Phase 4c)
│     │  └─ *.test.ts        benchmarks (docs/benchmarks.json), benchmarks-townhouses, benchmarks-risk-allowances (same names in docs/), reference (vs reference-engine.js), properties
│     ├─ spend/              monthly spend cap (5c-1). Pure + tested: pricing (US$ per model, cost from usage),
│     │                      budget (limits, month summary, bands, messages), report (financial years, monthly totals, CSV).
│     │                      report.server.ts (server-only: names/emails). Tested against staging: ledger.ts
│     │                      (reserve/settle/release with the SECRET-KEY client; overview with the Admin's), settings.ts, limits.ts (per person)
│     ├─ feedback/           In-app feedback: feedback (captured details, checks, filters) and support (the sign-in pages' contact), pure + tested; feedback-run.ts (tested against staging)
│     ├─ email/              send.ts: emails the app sends itself, through Resend (server-only)
│     ├─ research/           Claude research (5c-2). Pure + tested on fixtures/: prompt (system prompt, schema,
│     │                      PROMPT_VERSION), call (request + pause_turn loop, ClaudeFn), split (planning and sales calls side by side),
│     │                      transcript (usage, sources seen, searches, JSON), validate (the checks, near misses), link-match (is a link about its sale), comps (address key,
│     │                      distance, flags, sale plans), dedupe (same-sale matching, merges), locate (placing a sale), suburbs (nearby suburbs).
│     │                      client.server.ts (server-only: the SDK and ANTHROPIC_API_KEY); test-claude.ts (replay)
│     ├─ documents/          Reading uploaded documents (C1). Pure + tested: files (limits, real type, pages), pdf (pdf-lib),
│     │                      prompt (DOCUMENT_PROMPT_VERSION), call, units, validate, money (C2a: quotes, term sheets, reports), services (D4: BYDA responses), render (D4: plan pages as images);
│     │                      test-documents.ts (made-up answers)
│     ├─ councils/           Reading a council's LEP, DCP and contributions plan into a draft rule pack (D5a). Pure + tested: slots (what to look for),
│     │                      prompt (COUNCIL_PROMPT_VERSION), read, text (quote and Land Use Table checks), rows (figure in its own row), validate, review (exceptions), assemble, compare, seeded (planted errors); parts (pages to read), finder (what to download), draft, changes, identify, decided, plans, read-plan, api-problem (D5c); draft-run.ts (tested against staging); test-councils.ts, test-answers.ts, test-documents.ts
│     │                      publish, publish-run, recheck-run, other-plans (D5d)
│     ├─ auth/               session.ts (requireUser/requireAdmin), members.ts (secret-key auth ops),
│     │                      two-factor-run (on, off, reset; tested against staging), pure + tested: paths, mfa, two-factor, invite, links, site-url
│     ├─ planning/           Planning lookup (5a), pure + tested on recorded fixtures: layers (endpoints), arcgis, findings (4 states)
│     │                      (queries + retries), address, plane (MGA 56 geometry: area, distances, widths), boundaries
│     │                      (frontages, site type), lmr (LMR screen; data/lmr-stations.json), lookup, interpret; server-fetch.ts
│     │                      (server-only); fixtures/ (refresh with `npm run live:planning -- --record`)
│     ├─ rules/              Rule packs (P2), pure + tested: packs/*.json (the data), types, validate, packs (registry),
│     │                      resolve (which pack and map areas), lodgement (which day's rules), versions (published packs over the built-in ones, D5b), value (bands, linear), label (source text, recheck-by)
│     ├─ pathways/           Pathway evaluator (P3), pure + tested: types, cdc (variation certificates, flood), judge (one test), price (scaling), evaluate, permission (D3), rank, street-pattern (C2b)
│     ├─ precedents/         Precedents (C2b). Pure + tested: precedents (street key, checks), seed, pack-check; store.ts (RLS client, tested against staging)
│     ├─ import/             legacy-site.ts (validate + map an old-tool export, pure, tested),
│     │                      apply.ts (writes with a secret-key client; script and tests only)
│     ├─ sites/              site screens' data. Pure + tested: routes (site page links, old ?tab= links),
│     │                      to-resolve (the "To resolve" box), facts (sites.facts, authority order), risks (top risks, next actions), overview
│     │                      (section lines, verdict line), stages (stage line, gates crossed, mode), gates (gate items,
│     │                      waivers), adopted (the adopted pathway, read), adopt (plan adopt and undo, previews), prior (Prior to offer placeholder), dev-types (per-type config: exits, controls,
│     │                      product, wording), labels, format, programme, research, engine-request (database rows → engine request), settings (target margins per type;
│     │                      saving recalculates), results (evaluate,
│     │                      store, staleness), list, flags, edit (parse/apply edits per tab, version
│     │                      token; runs in the browser for the preview and on the server).
│     │                      Database-taking, tested against staging: load.ts (loadSiteBundle),
│     │                      save.ts (saves, variations, stage moves and gate waivers, New site), delete.ts (Admin → Sites), recalc.ts (backfill),
│     │                      staleness.ts (+ staleness.server.ts, server-only: "Results out of date"),
│     │                      pipeline.ts (the Sites list, A3; list.ts rows/filters/sorting, list-block.ts, archive.ts),
│     │                      research-run.ts (5c-2 run: reserve, planning, Claude, sales, proposals; settle),
│     │                      pure + tested: research-proposals, research-run-view, research-steps, near-misses (near misses, "Add as sale…"), research-state (the badge, the banner, when a re-run is suggested), continue (the overview's Continue button), pathway-history and permission-meta (D3);
│     │                      document-review (findings against the site, what Apply writes), documents-view; document-run.ts,
│     │                      document-files.ts (C1, tested against staging); pure + tested: contributions, quotes, lender (C2a);
│     │                      money-run.ts (C2a and appraisal saves, tested against staging); sale-price (D2, pure + tested); default-allowances and services (D4, pure + tested); offer, offer-conditions, offer-risks, offer-pack, pack-pdf (C3, pure + tested), offer-run.ts;
│     │                      backfill-distances.ts (research sales' distances, tested against staging)
│     └─ supabase/
│        ├─ config.ts        reads public URL + publishable key (pure, tested)
│        ├─ health.ts        server-side reachability check
│        ├─ server.ts        RLS client for server code (publishable key + cookies)
│        ├─ admin.ts         secret-key client, bypasses RLS, server-only
│        ├─ project-ref.ts   project-ref parsing + production guard (pure, tested)
│        └─ database.types.ts  generated by `npm run db:types`, do not edit
├─ supabase/
│  ├─ config.jsonc           CLI config (from `supabase init`)
│  └─ migrations/            schema, RLS, grants, seed (see data-model.md)
├─ scripts/                  bootstrap-admin.mts (first Admin, one-off), import-sites.mts (one-off), dev-staging.mts,
│                            recalc-results.mts (results backfill), backfill-sale-distances.mts, e2e.mts (page tests, never skipped)
├─ tests/db/                 RLS, audit, 2FA, link, import and page tests against STAGING (`npm run test:db`)
├─ .env.example              variable names only
├─ .env.test.example         variable names for .env.test.local (staging)
├─ vercel.json               region syd1
├─ vitest.config.mts         unit tests (src/**)
└─ vitest.db.config.mts      database tests (tests/db/**), reads .env.test.local only
```

Engine modules are pure TypeScript with no React, Supabase or I/O. Each `*.ts` that calculates has a sibling `*.test.ts`. Type-only files (`types.ts`, `module.ts`) and the test fixture `core/test-inputs.ts` don't.

## Calculation engine

- Entry point: `runFeasibility(devType, { inputs, site, checks }, { drawMethod })` in `src/lib/engine/index.ts`. It returns the analysis (every money figure, IRRs, RLV, break-even, 5×5 grid), the standards tests, and the quick and full verdicts (Go / Marginal / No-go).
- Inputs are strict: no strings, no NaN, no silent defaults. Fill gaps first with `duplexWithDefaults(partial, orgSettings)` (scenario → org settings → spec defaults) and `duplexSiteWithDefaults` (proposed height 8.5 m). Bad inputs throw `EngineInputError` with a list of `issues`.
- Product selectors aren't applied inside `runFeasibility`. The app calls `applyDuplexProduct` (or `applyTownhouseProduct`) when a selector changes and stores the resulting buildRate, gfaEach, subdiv and extras in the inputs, as the current tool did.
- **Results must not change by accident.** `benchmarks.test.ts` and `benchmarks-townhouses.test.ts` must stay within $1 / 0.0001, and `reference.test.ts` must agree exactly with `docs/reference/reference-engine.js` under the default options. Any new behaviour goes behind an option that is off by default (calc-spec §9).
- Duty tables are data (`core/duty-tables.ts`). Add next year's table there and point the org setting `dutyTable` at it.
- Adding a development type: implement `DevTypeModule` (`core/module.ts`) in a new folder and register it in `MODULES`. Core already handles any number of dwellings, and any `sold` count.
- **Townhouses (Phase 4c):** `townhouseWithDefaults` (scenario → townhouse defaults → org → spec; the townhouse programme and costs beat the org's duplex-sized ones), `townhouseSiteWithDefaults` (the site carries the product's `title`; `sitePerDwelling` and, except for Torrens, `minSub` are optional). Exits "Sell all" / "Sell all but N, keep N" (`keep`). Target: `targetMarginByType.townhouses`, else `targetMarginPct`.
- **Development types in the app (4c-2):** everything type-specific in the app comes from `src/lib/sites/dev-types.ts` (`configFor(devTypeOf(bundle))`). The type is chosen on New site and fixed. Parse edits only after loading the site, since what a tab may change depends on its type. Both target margins are set at `/admin/settings` (5–50% in 0.5 steps); saving one recalculates the results it put out of date.
- **Staged sales** (`salesTiming: "end" | "staged"`, calc-spec §9): townhouses only, default "end". The duplex module refuses "staged" and never passes the key. Results carry `staged` only when sales are staged.
- **Duplex request hashes are pinned** (`src/lib/sites/request-hash-pins.test.ts`). If one moves, every duplex site would show "Results out of date": keep duplex requests byte-identical unless a change is approved.
- **Worked examples** (`docs/worked-examples/`) are independent scripts written from calc-spec. One becomes a benchmark only after the owner signs it off.
- Decisions taken where the spec and the reference differed: `docs/calc-spec.md` §12.
- **Stored results.** The app saves each scenario's result in `scenarios.results` (shape in `docs/data-model.md`) with `engineVersion` and a `requestHash` of the engine request. Results are out of date when either changes. **Bump `ENGINE_VERSION` in `index.ts` whenever results could change**, then run `recalc:results` (staging, then production on approval). Viewers always see the saved results (they can't read licensed sales); Analysts and Admins see a fresh calculation when the saved one is out of date.
- **Unconfirmed values.** A standards test that relies on a value marked unconfirmed (a control with `accepted: false`) shows "Unconfirmed" and counts as unresolved, so the verdict is at best Marginal (calc-spec §12, Q3-4b). Users tick "Confirmed" themselves; editing a value doesn't tick it.
- **Variation sought** (`sites.variations`, engine 1.2.0): a failed standard with a variation shows "Fails: variation sought" and counts as unresolved (calc-spec §12, V-4b).
- **Checklist issues** (`core/risk.ts`, calc-spec §13): an Issue is "allow for it" (cost and/or months in a phase) or "deal-breaker" (No-go). No `sev` = an older Issue, read as a deal-breaker; keep its request and reason text byte-identical. Incomplete or invalid allowances count as deal-breakers.
  - Read them with `siteAllowances(bundle)`; pass them to the engine only through `withRisk(inputs, checks)`. Never write them into `mApprove`, `mBuild` or a cost input: adopting a pathway would overwrite them.
  - Defaults, phases and hints are in `risk.ts`. Planning exclusions (acid sulfate Class 1–2 and CDC) stay in the rule packs.
  - A lookup or research finding never replaces an Issue: accepting it adds to the note.
  - **An allowance closes its item** (owner, 27 Dec 2026): `flags:allowance:<item>` (`ALLOWANCE_ITEM`) is always in `resolve.checkLater`, never `resolve.items`, blocks no gate, and is a due-diligence condition in the offer pack. It has no `check_later` entry and comes off only with `firm`. "Allow for it" with no figures is saved as "Needs review".
- **Site area and frontage** have their own Confirmed flags (`sites.site_area_accepted` / `frontage_accepted`, 4b-3), fed into `site.unconfirmed` by `unconfirmedKeys`. Changing any confirmable value in the app (site area, frontage, a control) unticks its box; the user re-ticks it. Both start unconfirmed on a new site.
- **Confirmed on arrival (D1):** the lookup's own zone, LEP, Lot/DP, Lot Size Map, height and FSR arrive confirmed (`planningProposals`, `confirmed`), and confirm an unticked value that agrees. A number whose proposal carries a note about another clause stays unconfirmed (owner, 27 Dec 2026). Site area, frontage, location, site type, hazards and anything from research never do.
- **Site name (D1):** no separate field on New site. `sites.name` is the address, and follows it, unless a nickname was set (`nicknameOf`). `lot_dp` is never typed or ticked in the app: only a lookup or an applied document writes it.
- **"No minimum (council has none)"** (owner, 24 Dec 2026) is its own answer for the lot and frontage minimums (`NO_MINIMUM_KEYS`): `controls.<key> = {value: null, none: true, source, accepted: true}`, with a source note required. Never store 0 for it. The request leaves the test out (`site.omit`), so no other request changes. A blank stays blank and is a gap even if marked confirmed (`blankControls`). A value found later waits as a difference.
- **Packs fill values only during a lookup.** A blank that today's pack answers says so in To resolve ("the … rule pack has …: look up planning again"); nothing fills by itself (`packOffers`).

## Spend cap (Phase 5c-1)

- **Before any paid API call** (Claude research, paste extraction), reserve its worst case with `reserveSpend` (`src/lib/spend/ledger.ts`, `RESERVE_AUD`: A$12 research, A$1 paste) using the **secret-key** client; refuse the call if the reservation is refused (`refusalMessage`: no figures for Analysts). After the call, `settleSpend` with the usage (priced per model by `pricing.ts`, so a refusal fallback's model is priced at its own rates); if no call was made, `releaseSpend`. Never call the API without a reservation.
- Spend lives in `api_usage`, written only by the `reserve_spend` / `settle_spend` / `release_spend` functions (service_role only) and read by Admins only. Analysts see only `spend_band()` (`SpendNotice`); Viewers see nothing.
- **Prices** in `pricing.ts` come from the pricing page (8 Dec 2026). Update the table and its test when prices change. Budget (A$0–1,000 whole dollars) and rate (1.0–2.5) are set on `/admin/settings`; the Spend page is `/admin/spend`, with a usage report by financial year (1 July–30 June, Sydney) and an audited CSV export (`/admin/spend/export?fy=`). Label anything showing costs as a usage report, not a tax invoice (`REPORT_LABEL`). The Anthropic Console limits (production US$70, staging US$10) are the backstop.

- **A limit per person** (owner, 30 Dec 2026): checked inside `reserve_spend`, before the organisation's cap. A call may start while the person is **under** their limit, so the last can go over; the cap stays strict. Analysts default to `organisations.analyst_monthly_limit_aud` (A$20), Admins to none; `user_spend_limits` overrides. Word a refusal only with `refusedMessage`. Test organisations get A$1,000 (`createWorld`).

## Feedback

- **Never keep a query string, file name or full browser string.** The page goes through `pageOf`; the site's name and stage come from the database.
- **A stored page is someone else's input:** link to it only through `sourceHref`.
- **Sending never refreshes the page** (no `revalidatePath` in `sendFeedbackAction`): there may be unsaved changes behind the form.
- **Senders change nothing directly:** column grants and the database functions decide. Remove a screenshot's file before its row.
- **Pages with no database access** (sign-in, invite, two-factor, no access) show `SupportLine` instead. The address is public, set only on Admin → Settings: never put one in a migration or code (owner, 30 Dec 2026).

## Sharing sites (30 Dec 2026)

- **Who sees a site** (owner): Admins all; Analysts their own and those shared with them; Viewers only those shared with them. `site_shares` decides, through `private.my_share` in `can_read_site` / `can_write_site`. `sites.visibility` is unused: never read it.
- **Ask who may change a site only through** `mayEdit` (ever), `canEdit` / `editProblem` (now: false on an archived site) in `save.ts`, passing the whole bundle: a hand-made one needs `shares`. Reading a file or pack, restoring and refreshing the list block use `mayEdit`; everything else `editProblem`.
- **Sharing and deleting aren't part of edit access.** Only an Admin or the creator shares (`setShare`, `shares.ts`). A Viewer is never given edit.
- Name people through `loadMembers` / `creatorName`: name, else the start of their email, else "a former member".
- In tests, `sharedSite` is shared with everyone to view; `createShared` (`tests/db/share-fixtures.ts`) does it for a new site.

## Claude research (Phase 5c-2)

- **Never call Claude in tests.** Pass a replayed `ClaudeFn` (`replayClaude`, fixtures in `src/lib/research/fixtures/`). `tests/no-paid-api.ts` (both Vitest configs) deletes the key and throws on any Anthropic request; `test:e2e` starts the app with no key. The only live call is `npm run live:claude -- --confirm-spend`, run only with the owner's go-ahead, and it reports the actual cost.
- `earlwood.json` is **synthetic** (hand-built in the recorded format, which the tests rely on). The live check (9 Dec 2026, US$1.51 for both models, matching the Console) recorded real, sanitised answers as `earlwood-live-opus.json` / `earlwood-live-sonnet.json` (`--record`: no page text, search content or thinking).
- **Plain JSON, not structured output:** the API refused the schema ("compiled grammar is too large"). The format is in the cached system prompt (`ANSWER_FORMAT`); `runCall` makes one repair request for bad JSON or shape, then fails cleanly and settles at actual cost. App and live check share `runCall`.
- **Comparables** (prompt 5c-2.3): new or near-new duplex halves, semis and townhouses only. Established or older stock goes to `context` (Research panel only, never Sales); apartments are dropped. Planning values equal to the Portal's show "Matches Portal".
- A run: `startResearch` (request: canEdit, one run at a time, records the run, **reserves A$12 with the secret key**) then `executeResearch` in `after()` (planning lookup, reused under 7 days; Claude; settle or release; sales; proposals; audit). Pages that start runs set `maxDuration = 300`. Site and run writes use the user's RLS client.
- Everything Claude returns goes through `validateOutput`: planning values need an opened page, every link must be one the run saw, and anything else is dropped and listed. Results reach the site under the 5a rules (`planFill`). The **Planning Portal is the authority** for zone, FSR, height and minSub: a differing research value is a held proposal (`hold: true`), never filled.
- Research sales: `source 'claude'`, `accepted false`, `included false`, `licensed true`. **De-duplication** (`src/lib/research/dedupe.ts`):
  - Match on the official register address (else the text address without its description); same price or dates within 60 days is the same sale.
  - 12A/12B and different units never match. Unsure cases are flagged "Possible duplicate", never merged.
  - Merges keep every link (`source_urls`, at most 20).
  - The row on file wins. A row used in the price never changes except gaining links; a different price is offered for Accept or Reject. A research or paste sale must be confirmed before "Use in price" (app and database).
- Never store costs or tokens in `research_runs` (Analysts can read it): they live in `api_usage`. Listing price guides and results are shown in the Research panel only, never proposed.
- Bump `PROMPT_VERSION` (`src/lib/research/prompt.ts`) whenever the prompt or schema changes.
- **Two calls (since prompt 5c-2.6, research improvements):** planning and sales run side by side (`src/lib/research/split.ts`), each with its own system prompt (`PLANNING_PROMPT`, `SALES_PROMPT`), answer format and budget (`CALL_LIMITS`: 15/10 and 20/15 searches/fetches) and half of the run's limit. One reservation and one settlement cover both; answers are merged (`mergeAnswers`) and checked together; one call failing makes the run partial. The sales call gets the product, the last four months by name and the adjoining suburbs nearest first (`suburbs.ts`, NSW suburb boundaries). In tests `replayClaude` keeps one cursor per call kind (told apart by the system prompt, `kindOf`).
- **Rule pack sites do no LEP research (5c-2.8).** `packForResearch` (`src/lib/sites/pack-proposals.ts`) decides: only a duplex in a zone a pack covers (R2). Then the planning call uses `PLANNING_PACK_PROMPT`, is told the pack's rules, gets `PACK_PLANNING_LIMITS` (10 searches, 12 fetches), and any LEP value it returns is dropped (`validateOutput`, `packCovers`). Permissibility and controls neither the pack nor the map gives are listed in the run's gaps for a person to confirm. Townhouses, other zones and other councils use `PLANNING_PROMPT` (council and Planning Portal pages first).
- **Never open legislation.nsw.gov.au or AustLII:** both always refuse. `SKIPPED_DOMAINS` (`transcript.ts`) is blocked on the search and fetch tools of both calls; a try is recorded with the error `skipped` and shown as "Skipped".
- **Budget (5c-2.9):** the API can't tell Claude what's left during a response, so each user message states the call's budget and asks Claude to keep count (`budgetLines`). A batch of fetches over the limit is refused whole.
- **Constraints (5c-2.9):** only `WEB_CONSTRAINTS` are researched. `settleConstraints` (`src/lib/sites/lookup-constraints.ts`) completes them from the Portal's maps and takes classified roads from the lookup's road class (`Frontage.hierarchy`: 1–3 found, 4–5 stay open, 6 and up not found; unread is never clear). Easements, trees, council flood mapping and neighbouring bushland are `DOCUMENT_CHECKS` (`prior.ts`), shown on the Research and Prior to offer pages with the document that answers them; never research them or show them as "Not checked".
- **Near misses** (`output.nearMisses`): a comparable with no published price, or more than one bedroom from the product, plus Claude's own. Shown in the Research panel and on the Sales step; never added automatically. Ignored ones (`setNearMissIgnored`, D1) are kept as hashed keys on the site; split them only with `splitNearMisses`. "Add as sale…" (`addNearMissSale`, `save.ts`) adds an unconfirmed research sale with the price in `field_sources` as "Entered by hand". Changing a research or paste sale's price in the Sales editor does the same.
- **One rule for "already added":** `nearMissOnFile` (same property, whatever the price or date) decides what the Sales step hides, what the Research page shows as "Added as sale" / "Already in Sales", and what `addNearMissSale` refuses. A near miss's sale has an id fixed by the run and property, so simultaneous adds can't both succeed. Context sales already on file (`contextOnFile`) aren't listed.
- **Links must be about the address** (`src/lib/research/link-match.ts`): a seen link isn't enough. `linkMatches` refuses results pages (e.g. Domain's `/sold-listings/`) outright, then needs the address in the URL or title, or a page text mostly about it. Otherwise the link is dropped (`linkDropped`, "link didn't match the address") and the sale kept. `output.linksChecked` marks runs checked when they ran; older runs are checked when read (`storedLinks`). Show a sale's links through `shownLinks`, never its raw URLs.
- **Placement** (`src/lib/research/locate.ts`): own address (one retry, a single near match accepted), else the parent lot of a lettered address, else the Lot/DP. Only an own-address match gives the official address, so the key keeps the letter. `distance_basis` says which; rows say "from the parent lot". Pass the callbacks the original sale objects (`planSales` asks about the kept original, never a merged copy).

## Where research is run (2 Jan 2027)

- **`researchState`** (`research-state.ts`) is the only place that says where research stands: the Research tab's badge, the banner, the line that replaces it, and when a re-run is suggested. Never work any of it out elsewhere.
- **New site never runs research.** The banner shows from Full feasibility until it's run or waived; before that, only the Research tab has a plain button. "Re-run" always goes to the Research tab's button, never straight to a run.
- **A suggested re-run** (address, over 3 months, product, half failed) is never a To resolve item and never holds a gate. Don't add a newer prompt or new council rules as reasons: they'd push people to spend.
- **A failed or refused run never hides good research.** `bundle.researchRun` is the latest with results, else the latest; `bundle.researchTry` is a newer one, running or failed. `staleness.ts` must pick the same run as `load.ts`. `research_status` after a failure comes from `statusAfterFailure`.
- **Starting a run needs everything saved,** and a page never reloads itself when one finishes: both would empty a form being filled in. Links off a page with a form use `guardLeave` (`unsaved.ts`).
- Any page that shows the banner needs `maxDuration = 300`.
- **Cost wording** is `RESEARCH_COST` ("usually costs about A$3"). Limit notes go through `spendNotice`, never with a figure.

## Planning lookup (Phase 5a)

- `runPlanningLookup` (`src/lib/sites/planning-run.ts`) runs as the user's RLS client: editors only (Admins, owner Analysts), with RLS as the final gate. It stores a `research_runs` row (`step_planning`, `proposals`) and logs a `research` event.
- **Research never overwrites a value already on the site**, confirmed or not: it fills empty values (unconfirmed, with source) and leaves differences `pending` for Accept/Reject (`decideProposal`, guarded by the version token).
- Sources for values without their own column live in `sites.field_meta`; **no entry means confirmed**, so request hashes don't move. Changing a researched value by hand sets source "Entered by hand" and unticks it.
- **Four states only** (`mapFindings`): "Found on map", "Not affected per map (confirm via s10.7)" (only a hazard layer that was read), "Not on the map — check the LEP/DCP or council" (read, but no usable value), "Couldn't check — the map didn't load. Look up again." (query failed or never ran). Never show a missing or unread value in a way that could read as clear.
- Tests never call the NSW services: they use `replayFetch` with `src/lib/planning/fixtures/`. The only live call is `npm run live:planning`.

## Pathway engine P1: site facts (branch `pathway-1-lookup`)

- `sites.facts` holds what the pathway evaluator needs beyond the columns (`src/lib/sites/facts.ts`). Each entry carries an **authority**: map / cadastre < user < plan (deposited plan or survey) < s10.7. A lookup never replaces a plan or s10.7 value, or a confirmed user answer that outranks it: the proposal is `outranked`. A hand entry against the cadastre still shows as "Differs".
- **Lot geometry is in MGA zone 56** (`plane.ts`). Never use an ArcGIS layer's `Shape__Area` (Web Mercator, about 45% high in Sydney).
- **LMR:** only the 59 stations in Schedule 11 (`src/lib/planning/data/lmr-stations.json`, Confirmed) count; every other centre is measured from the Town Centres Map. Schedule 12's three (`schedule12.ts`) put land within 800 m outside Chapter 6. Update the files and dates when the lists change. A straight-line "Outside" is confirmed; anything nearer is "Couldn't check: walking distance needed" until the user records the viewer's answer.
- Council numbers (e.g. CB cl 4.1A(5) minSub 300) belong in the rule packs, not code.

## Rule packs (Pathway engine P2)

- **Planning numbers live in `src/lib/rules/packs/*.json`**, never in code. A new council is a new file registered in `packs.ts`; `packs.test.ts` validates every pack. Read numbers with `ruleNumber` / `valueOf`.
- Status is Confirmed (read from the instrument, or two or more precedents) or VERIFY. VERIFY always shows as Unconfirmed, never hidden.
- **Choosing a pack** (`resolvePack`): Canterbury-Bankstown by Clause Application area; Inner West by FSR Map and Lot Size Map area labels; Randwick by its LEP name alone (no rules by map area). The suburb is only a fallback when the FSR Map couldn't be read, and never confirms anything. FSR Map Area 8 has no label on the map service: the pack names it by clause.
- **Controls** (`packValues`): two-dwelling sites in R2 only, `minSub` only for Torrens. One proposal per control: the pack's replaces the map's. Confirmed rules arrive ticked only when the sub-area came from the map (and, for FSR by site area, the area is confirmed). Permissibility comes from `permissionOf` (D3), not from `packValues`.
- The source label ("From rule pack <id>: …, checked <date>") is how a value is tied to its pack: don't reword it without a data change. `readControls` treats a value as unconfirmed once `packExpired`: a State pack by its `recheckBy`, a council pack only when a check found a newer LEP or DCP (D5d).
- **Published packs (D5b):** `rule_pack_versions` (add-only) holds an organisation's own versions, over the built-in files. Read a site's packs only through `packsOf(bundle)` (`versions.ts`); use `PACKS` / `packById` directly only for state packs, benchmarks, precedents and tests. **Never keep them in a module variable or shared cache on the server:** they belong to one organisation. A hand-made partial bundle must carry `rulePacks` (spread the bundle), or a published pack is silently missed.
- A stored pack that fails `packIssues`, or covers another pack's land, isn't used (`storedPacks`). After changing how packs are read, run `scripts/check-pack-versions.mts` with old and new code: staging only, read only.
- **Recheck both state packs on 2 Jul 2027:** check the values, then update `checked` on the rules and pack and move `recheckBy`. Nos 691 and 692 (from 1 Feb 2027) are already in them.
- **Rules with dates** (`lodged: {from?, before?}`): an application keeps the rules of the day it was lodged. Pick them only through `rulesDay` (`lodgement.ts`) and `routeRules(…, day)` / `inForce`, never by today's date. Keep an old rule for good; a council update carries it over.
- **Never read `maxFSR` as a semi-detached FSR**: on two-dwelling sites it is the dual occupancy's, for the whole site. Semi-detached is per lot. `fsrOptions` (`planning-view.ts`) gives both, shown inside the Max FSR row and on the overview's planning line. The control and feasibility stay the dual occupancy's until semi-detached is adopted (P4).
- **Parking, landscaping and building form** (`topic`, Canterbury-Bankstown and Randwick packs): information only, shown once in their own list on the Research page with the spaces for the product's bedrooms. They can't carry a `measure` or `control` (`validate.ts`), so they never reach a verdict. Tandem parking is in the Area 2 pack only (Area 2 stands for the former Canterbury LGA; owner's decision).
- **Setbacks** carry `envelope` (front, side, rear, depth): they only cap the floor area, never a test. A pack's `majorRoads` list gives a deeper front setback by street name (`major-roads.ts`), always with "Confirm the street section".
- **Percentage contributions** (`percentOfCost`, Randwick's s7.12): worked out per option on the building cost with GST (`levyCost`; contingency and consultants left out, VERIFY). Adopting saves the dollars; `levyDrift` flags a later change. Never change the engine request for it.
- **`measureOnSite`** (Randwick's front setback): an open To resolve item until its checklist item is Clear or N/A. `priorChecks`: the council's checks before an offer. `covered`: what research skips.
- **`detachedPermission`:** Randwick R2 prohibits a detached dual occupancy; s 166 makes it possible, never confirmed.
- **Cite only clause numbers in the extract;** where it gives none, name the chapter and topic.
- A DCP control is argued on merit; cl 4.6 is only for LEP standards (`kind`).

## Pathway evaluator (Pathway engine P3)

- `pathwayEvaluation(bundle)` (`src/lib/sites/pathways.ts`) runs every pathway × route through `evaluatePathways` (`src/lib/pathways/evaluate.ts`). The engine request, hashes and verdicts don't read it; a site changes only when someone adopts an option (P4).
- **Which pathway is best comes from all the planning tests plus the RLV, never the FSR alone.** The line is `pathwayLines`, shown in the Max FSR row and on the overview; the full table is on the Research page.
- An option's verdict covers **planning only**. The margin at the purchase price is the site's own verdict.
- **Numbers stay in the packs:** `measure` says what a rule is compared with, `excludes` which mapped land fails it, `programme` the modelled months (DA 6, 7 with a variation; CDC 2 plus 3 to subdivide), `contributions` the $33k. The price elasticity is 0.75 unless `organisations.defaults.pathways.priceElasticity` is set (no screen yet).
- **Variation certificates** (`cdc.ts`, `approvals.ts`; Codes SEPP Sch 12, from 1 Feb 2027): a CDC miss a certificate could cover is `needs-certificate`: never ranked, never recommended, Marginal at best, adopted only with the tick (`mayRefuse`). Only a recorded answer makes it a pass, and deemed approval is recorded by a person, never worked out from the calendar.
- **Flood and CDC** (`floodTest`): all five cl 3B.5(1) categories, a No-go until certified. No certificate varies it.
- **New Torrens lots that aren't settled** (`lotsOpen`, owner, 2 Jan 2027): any option that makes two Torrens lots is never ranked while the Lot Size Map is unread, its street tests are open, or no rule gives the lots a figure (`noLotFigure`). A route's own figure (CDC 200 m², LMR 225 m²) settles it. A DA under the old Inner West DCP keeps its old treatment (the benchmark pins it). `lotsOnMerit` keeps an adopted one at Marginal. `mustMeet` makes any miss of an LEP lot minimum a No-go.
- **Held options** (`held.ts`): ask `isHeld`, never `lotsOpen` or `widthOpen` alone. While a held option is worth the most, `ev.recommended` is null ("No recommendation yet") and the next isn't promoted. **Read the recommendation from `ev.recommended`, never `ranking[0]`.** Which options can be adopted comes only from `adoptableKeys`.
- **Evidence for the lots** (`lot-evidence.ts`): in `field_meta.checks`, saved only through `approvals-run.ts`, for those lots only (1%). It never turns a test into a pass, and never answers an unread map.
- **The site's width** (`width-check.ts`): a doubtful one holds everything side by side. Settled by correcting it, or "Deposited plan or survey". `WIDTH_ITEM` blocks the full gate, not Quick, which can't settle it.
- **Practical width** (`build-width.ts`, owner, 2 Jan 2027): the app's own minimum for each new Torrens lot, never a planning control. Change the thresholds only in `BUILD_WIDTH`. Under 4 m is No-go and no evidence clears it; 4 to under 5 m is `warning` (Marginal). Keep it out of the rule packs.
- **A planned lodgement** is always worded "Planned", never as lodged.
- **Application and certificates** are `sites.facts` (`lodgement`, `variationCertificate`, `floodCertification`), saved only through `approvals-run.ts`. Viewers can read them: no names, references or quotes.
- **Misses** (`judge.ts`): LEP standard up to 10% → variation, more → No-go; DCP → variation; CDC or non-refusal → No-go, or "Could unlock" within 10% on an unconfirmed measurement. Inner West lot pattern: against the street's own surveyed lots, Marginal at worst (`streetOnly`); for a DA lodged before 1 Jan 2027, the old rule (else the smallest approved precedent; within 10% Marginal, more No-go).
- An LMR area not yet checked is "Couldn't check": it shows its RLV but is never ranked.
- **Price:** "assumed, for comparison only" (`priceBase`): the typed price at its floor area (`priceArea`: recorded, else the product's when the price was set, unconfirmed), else the sales behind the price. **A missing floor area never blocks ranking; only no price does** (owner, 27 Dec 2026, replacing D2's rule). `ev.provisional` labels a ranking with no sales evidence yet. Every RLV is labelled unconfirmed; the RLV at the current price is shown beside it where they differ.
- `docs/benchmarks-pathways.json` pins states, binding constraints, floor areas and ranking (the Randwick case: tests and contributions, no ranking), **never RLV dollars**. Change it only with the owner's approval.
- Unequal lots (`lots`) and a street lot survey (`streetLots`) are evaluator inputs only. Storing them needs a schema change.

## Planning outputs (Package D3)

- **Permissibility is worked out in one place:** `permissionOf` (`src/lib/pathways/permission.ts`): LEP Land Use Table (pack) → Housing SEPP s 166 in R2, after the s 164 exclusions → applied s10.7. `permissibilityOf(bundle)` is the site's answer. Never add a dropdown or a second rule for it.
- **s 164 exclusions** are data (`excluded_land.chapter` in `state-lmr.json`; text in `docs/research/housing-sepp-ch6-extract.md`). One that can't be read is `unchecked`, never clear; one that applies is never overridden by a tick. Heritage conservation areas aren't excluded.
- **A person changes the answer only** through the edit key `permission` (`override` with a reason, or `rules` to hand it back). `field_meta.permissibility` holds `override` and `certificate`. Never write `sites.permissibility` anywhere but the lookup, adoption, `applyReview` and that edit.
- "Permitted" with `accepted: false` goes to the engine as "Check".
- **ss 168 and 169 are for dual occupancies in an LMR area only**; semi-detached uses council controls.
- **A blank lot minimum** (`LOT_SIZE_KEYS`) is the one blank "Accept, check later" takes: engine key `undetermined`, shown "Not known – check later". Never a number.
- **"No minimum" from a pack** needs a rule with `offMap: "none"` and a Lot Size Map that was read (`packNone`).
- **Recommendation history** (`pathway-history.ts`, table `pathway_history`): add-only, written only by `recordRecommendation` when someone who can edit opens the site. Causes are calculated, never guessed. `basis` never holds a sale. Viewers get none of it.
- **An unconfirmed price floor area isn't stored:** `sale_price.gfa` stays null until a person accepts or changes it (the table's check allows no extra key). The input is `PriceArea`, on Quick and Sales.
- **The app's answer beside a saved one:** `appAnswerText`, for typed (before D3) and overridden permissibility only. It never writes.
- Benchmarks run with `permission: {confirmed: true}` (as if the s 164 land had been checked).

## Adopting a pathway (Pathway engine P4)

- **Nothing changes until someone adopts.** `adoptedOf(bundle)` (`src/lib/sites/adopted.ts`) is the only test for it: `scenarios.dev_pathway` and `sites.pathway_decision` must agree. Unadopted sites must send a byte-identical engine request.
- **Plan and write:** `planAdopt` / `planUndo` (`src/lib/sites/adopt.ts`, pure) work out every value; `adoptPathway` / `undoPathway` (`save.ts`) run the evaluation again, then write. Never write `dev_pathway`, `pathway_decision` or `pathway_eval` anywhere else (the Confirmed tick on the adopted floor area, in `applyEdit`, is the one exception).
- **Undo** puts back `before`, except values edited since; the price stays the latest one (D2). Adopting over an adoption starts from `before`. If `planAdopt` writes something new, add it to `before`, `wrote` and `reverted`.
- **Floor area and price are unconfirmed** after adopting (owner's decision). `priceNeedsEvidence` holds until 3 confirmed sales in the price are within 25% of the floor area, or an appraisal supports it (D2); it feeds To resolve, the `full.sales` gate item and the engine's `assumed` key.
- **Labels and controls** depend on the adopted pathway: use `configForSite(bundle)` and `controlKeysFor(bundle)` on site screens, not `configFor(devType)`. Lookups don't propose controls the adopted pathway set.
- **The evaluator never sees the adoption** (`evaluationBasis`), so adopting can't change the recommendation. `pathwayDrift` flags a changed recommendation or rule; nothing switches by itself.
- `pathway_eval` is a record for later; Viewers can read it, so never put a sale in it.
- UI: `PathwayRecommendation` (`pathway-adopt.tsx`) reads the page's `AdoptionProvider`; don't evaluate again in the browser.

## Sale price (Package D2)

- **Nothing changes a typed price except a person.** `planAdopt` never writes `priceOverride`; the scaled price is a suggestion (`suggestPrice`), used only when chosen (`useAssumed`, or "Use" on Sales). Undo takes off an assumed price that the adoption set or that was for another floor area.
- **Write the price only through `choosePrice`** (edit key `price`, not `inputs.priceOverride`): it keeps `scenarios.sale_price` (floor area, reason, who, when, 10 earlier) in step. The words "Assumed, from " mark an assumed price; a person's reason can't start with them.
- **Median-adjusted** (`similarMedian`): 3 or more sales within 25% of the floor area, else the plain median. Sites with no record send the same request as before.
- **Evidence** (`price-evidence.ts`): 3 confirmed similar-size sales, a supporting appraisal, or check later (`PRICE_EVIDENCE_ITEM`).
- **Appraisals** are read with `APPRAISAL_PROMPT` (bump `APPRAISAL_PROMPT_VERSION`), applied by a person (`applyAppraisal`), and never set the price. Business names are stripped too, unlike quotes. `scenarios.appraisal` and `sale_price` are readable by Viewers: no sales, names or quotes. Over 3 months old: flagged (`STALE_APPRAISAL_ITEM`), never blocking.
- **Close calls** (`closeCalls`, 2%): `evaluation.close`. Never flag a changed recommendation or ask for a reason between them.

## Site pages and deleting sites (Package A1)

- **Routes** (`src/lib/sites/routes.ts`): `/sites/[id]` overview, `/sites/[id]/quick`, `/sites/[id]/full/[step]` (A2), `/sites/[id]/prior` (A2), `/sites/[id]/research`. Build links with the helpers; old `/sites/[id]?tab=x` and `/sites/[id]/full?tab=x` links redirect (`legacyTabHref`). Either working page opens in either mode; stage moves set the mode (A2).
- **"To resolve"** comes only from `toResolve(bundle, results)`, so the overview and (A3) the Sites list count agree. Each item links to the exact field: form rows carry `id="field-<key>"` (site text values `fieldAnchor(key)`, on the editor's input and the read-only row alike), checklist rows `checkAnchor(item)`, panels `#sales`, `#standards`, `#differences`, `#planning-differences`, `#planning-findings`, `#research`, `#pathway-assessment`, `#exit-scenario`, `#results`. Keep those ids when changing forms. **Every item needs an anchor that exists on its page, in the editor and the read-only view:** `anchors.test.tsx` (`src/app/(app)/sites/[id]/`) renders each step on the server and fails otherwise; give a new kind of item a fixture there. Render pages for real, never search their source: an id in a branch that isn't shown can't be landed on (Prior to offer is the one page still checked by source).
- **Location** (`sites.lat`/`lng`, `field_meta.location`): the NSW address point. Its row on Site and planning (`#field-location`, `locationView` in `src/lib/sites/location.ts`) shows the address it was matched to (flagged when it differs from the site's), Lot/DP, council and coordinates, with a Confirmed tick. It is never typed by hand: correct the address, then look up planning again. "View on map" is a Google Maps point link (`mapLink`; owner, 22 Dec 2026), a `SourceLink` chip that opens in a new tab: nothing is sent until someone clicks it. Never embed a map.
- **The pathway** shown in Package A comes from the development type (duplex → "Dual occupancy"). `sites.pathway` is the *approval* pathway (DA/CDC), not this.
- **Deleting a site:** Admins with 2FA only, from Admin → Sites, permanent, after a dialog that names the site and lists what goes (no typed name; owner's decision). RLS `sites_delete` is Admin-only; never add a delete path for Analysts. Delete with the user's RLS client so the audit trigger records who. Spend keeps `api_usage.site_name`. New site's clean-up uses `removeHalfMadeSite` with the secret key.

## Stages, gates and steps (Package A2)

- **Stages** (`src/lib/sites/stages.ts`): `screening` (Quick screen) → `full` → `prior_to_offer` → `offer` → `acquired`, plus `not_proceeding`. Move a site only with `moveStage` (`save.ts`): a forward move passes every gate on the way (`gatesCrossed`), moving back never does, Not proceeding needs a reason (A3), and the scenario's mode follows the stage. Never set `sites.status` from anywhere else in the app.
- **Gates** come only from `siteGates` / `gateFor` (`src/lib/sites/gates.ts`), built on `toResolve`, so the overview, the tracker and (A3) the Sites list agree. "The result calculates" is never waivable (the database refuses it too).
  - **An item may only block a gate if it can be resolved at that gate's stage or an earlier one** (owner, 24 Dec 2026). The Quick screen edits address, zone, site area, frontage, permissibility and price, and holds only those, the lookup and the money figures. Blank planning controls are `gate.later` on Quick ("Needed before Prior to offer", information only) and block at the full gate through `full.result`. Where no rule pack covers the site, `full.pathway` has state `info`, which never blocks.
  - `test-gate-links.ts` (three `gate-links-*.test.ts` files) checks both gates for every council pack, no pack and townhouses: add a case for each new pack, and a site in `anchors.test.tsx` for each new kind of To resolve item (both fail otherwise). The price override's reason is the `full.sales` waiver, and needs an override set. Waive or withdraw only with `setWaiver`; the server sets `by` and `at`.
- **Gates guide the work; they are not access control.** RLS still decides who may change a site.
- **Accept and check later (D1, `check-later.ts`):** only unconfirmed values (`canCheckLater`), written only by `setCheckLater`. They leave `resolve.items` for `resolve.checkLater`: show both wherever items are listed. Never treat one as confirmed: the value keeps `accepted: false`, so the verdict and request hash don't move. The Offer made gate still holds it until its condition is saved ticked or it's waived; it stays listed at every stage.
- **Pathway assessment** (`pathwayAssessment`) feeds both the gate item `full.pathway` and the To resolve item `pathway:assessment` (field `pathwayOptions`, not `pathway`, which is the approval pathway). Where a rule pack covers the site, the gate item needs an adopted pathway (P4).
- **Step view** `/sites/[id]/full/[step]` (`FULL_STEPS`: site, pathway, product, sales, costs, finance; order set by the owner, 27 Dec 2026). Build links with `fullHref(id, step, anchor)`; `/full` and `?tab=` redirect. Rail counts come from `stepCounts(resolve.items)` via `stepOfField`: give a new To resolve field a step there. The full results are on Finance and review (`#results`); other steps have the summary bar.
- **One navigation** (owner, after preview): the site header has only the Overview and Research tabs plus the stage tracker. Neither tab is active on a stage's own page. Never add a site menu row again. Inside a stage, show only that stage's own navigation. Stages reached open their page via `stageHref`; the next stage is the move forward (one click when nothing is open, else the gate with the blockers); every failed move or waiver shows a message.
- **Moves and unsaved changes:** a move never goes ahead over unsaved changes, and `moveStage` judges the gate on freshly loaded data. Navigate to the new stage only after a successful move. While editing, the tracker, rail, step lists and row flags read `LiveStage` (`live-stage.tsx`), which the workspace feeds from its preview via `siteGates`: never compute gate or step counts any other way.
- **To close out:** each step's list, the rail, the overview's To resolve and the gate all come from the same `toResolve` items (`short` is the one-line wording). "Go to it" uses `useOpenRow`; rows are found by their anchor (an input's row is its `[data-row]` or `li`), flagged with `data-flag` and outlined with `data-row-target` (styles in `globals.css`).
- **Dropdowns and popovers** use `Menu` (`src/components/menu.tsx`): closes on outside click or tap, Escape and choosing an item. Don't add a bare `<details>` dropdown.
- **Dates a user enters** ("checked on") compare with `sydneyDay`, never the UTC date.
- **Rows (A2b):** every Full feasibility step shows one `ValueRow` per value (`value-row.tsx`): label, value, status word, chevron; opening it (native `<details>`, starts closed) shows source, reasoning, controls and Confirmed. The word comes only from `rowStatus(rowItems(liveItems, fields, ids))` (`src/lib/sites/rows.ts`; a sale's row matches its item ids, `saleItemIds`): never compute it any other way. Keep the existing ids on rows and inputs.
- **Possible duplicates (A2b):** flagged pairs come only from `duplicatePairs` (`dedupe.ts`). "Same sale – merge" goes through `mergeSales` (`save.ts`, plan in `merge-sales.ts`): the row used in the price is kept and its values stand unless the person accepts the other's price and date. "Not a duplicate – keep both" goes through `keepBothSales`: both rows list each other in `sales_evidence.distinct_from`, which nothing else may write (research and lookups patch only their own fields). A merge carries the duplicate's decisions to the kept row.
- **Prior to offer** (`/sites/[id]/prior`): the s10.7 certificate and contract (C1), contributions, quotes and lender terms (C2a), precedents in the street, the street lot survey with proposed lots, and flood (C2b) are live; the offer pack and the gate into Offer made came in C3.

## Sites pipeline (Package A3)

- **The Sites list never calculates.** `loadPipeline` (`src/lib/sites/pipeline.ts`) reads saved results and compares hashes (`currencyOf`, `staleness.ts`); `tests/db/pipeline.test.ts` fails if it runs the engine or the evaluator. Don't add a column that needs either: save the value in the list block.
- **List block** (`results.list`, `list-block.ts`): count, recommendation, rule pack and first open step, from `siteGates`. Anything that changes what `toResolve` reads must end with `storeResults` or `refreshResults`. Bump `LIST_VERSION` when the To resolve or recommendation rules change. Nothing else is needed: an old block shows "—", and `refreshListBlock` (`save.ts`, called by `site-data.ts` before the version token is worked out) saves a fresh one when someone who can edit the site opens it. It writes the block only, never figures. `recalc:results -- --list-only` is optional.
- Viewers can read results: never put a sale or an option's RLV in the block. Their count and recommendation are left out in `pipelineRow`.
- **Not proceeding** (`archive.ts`): only through `moveStage`, with a reason. `movesFrom` gives the stage whose gates apply. Restoring to the earlier stage passes none, and `sinceArchived` lists what came up (from the `archived` snapshot, taken by `storeResults(…, { archive: true })`).
- **A site opens on its overview** from the list, at every stage (`openHref`; owner, 2 Jan 2027, replacing "current stage and first open step"). The overview's Continue button (`continueTo`, `continue.ts`) goes on to the current stage and its first open step. The list block's `step` is no longer read.

## Documents (Package C1)

- **Files** live in the private bucket `site-documents`, for whoever may edit the site only (Admins with 2FA, its creator, and Analysts it's shared with to edit); rows and findings for anyone who may author on a site they can read; Viewers get neither. Use the user's RLS client for every file and row; only the spend ledger and `storage_usage_bytes` use the secret key.
- **Never keep or log** a file name, a quote or any contents. Quotes stay in `research_runs.step_document`; site columns, `facts` and `field_meta` (Viewers can read them) get values and source lines only.
- **Upload:** `startUpload` → the browser PUTs to a one-time link → `finishUpload` checks the real contents. Open through `openDocument` (60 seconds, audited first).
- **Reading** (`startRead` / `executeRead`) follows the spend cap rules with kind `document`: free token count, reserve the worst case, settle the actual. Send files inline, never through the Files API (it keeps files until they're deleted). It **never changes the site**. Bump `DOCUMENT_PROMPT_VERSION` when the prompt or format changes.
- **Anthropic's retention** (confirmed by the owner, 20 Dec 2026): the standard commercial API policy. Inputs and outputs are deleted within 30 days and not used for training. Using the Files API or another provider would need this checked again.
- **Only `applyReview` writes findings to a site**, from the stored reading plus the person's decisions (`planApply`); the browser never sends values. Rows are saved one at a time or together (`decideRows`), each keeping what Undo needs (`undoRow`, D1): a new write in `planApply` needs its path in `pathsOf`. A difference always needs a decision, "Accept all" (`acceptAll`) skips it and anything needing a cost, and the verdict, margin, max offer and recommended pathway are shown before and after.
- **Authority:** an applied s10.7 or plan value is `outranked`-proof: lookups and research can't replace it (`proposals.ts`). Applied certificate findings (`facts.certificate`) overlay the hazard maps in the pathway land tests; "affected" with no class is never read as clear.
- **Deleting a site** removes its files first (`removeSiteFiles`); if that fails the site stays. Never delete `sites` rows any other way once files exist. Files on sites Not proceeding for 90 days are offered for removal, never removed automatically.
- **Storage:** Supabase's 1 GB is shared across the Supabase organisation (production, staging and `reo-portal-dev`). The Admin line counts this project only; the total is in the Supabase dashboard under Usage.

## Reading council documents (Package D5a)

- **Claude fills slots; code wires them.** `slots.ts` sets `measure`, `control`, `envelope` and `topic`; the document type sets the kind. Never let an answer set them.
- **Exceptions only** (owner, 27 Dec 2026): a rule with no `flags` is published as Confirmed (`passes`, `review.ts`); anything flagged is VERIFY and shown to a person, with expected things not found (`expect` in `slots.ts`). An information-only rule (`informationOnly`) may carry its condition and still pass, with the condition in its note. Two documents with different figures for one control are both exceptions, information only or not (`differ`, `validate.ts`). A new doubt must become a flag, and a check that can't decide must flag, never pass.
- **Each figure in its own row** (`rows.ts`): a band needs its printed edges and value in one row. A table split by width or bedrooms is joined into one stepped rule (`joinSteps`) for the uses both halves cover. Run `--compare` after changing a check: no planted error, in a rule or a levy (`seeded.ts`), may be published.
- **Nothing wrong may pass silently:** every doubt goes in a candidate's `flags`. A quote on a scanned page is "couldn't check", never found. Two answers for one thing are both kept and flagged.
- **Permissibility** needs Claude and the Land Use Table's own text (`zoneTable`) to agree; otherwise "Check".
- **No real council's name, figures or wording in the prompt** (`read.test.ts` checks it against the tested packs). Bump `COUNCIL_PROMPT_VERSION` when the prompt, format or slots change.
- **A difference from a hand-built pack is settled against the page.** Never change a hand-built pack without the owner's approval.
- `noVariation` on an LEP standard makes any miss No-go. Topic `land` is information only.

## Council drafts (Package D5c)

- **Admin → Councils**, Admins with 2FA only (`requireAdmin()`, and RLS). A draft never touches a site or a pack until it's published (D5d).
- **Acting on an exception is the check** (owner, 28 Dec 2026): accept, edit, dismiss (reason) and typed-in rules are Confirmed, with who and when in the source. Never make a reviewed rule VERIFY. Reject needs a reason only if it replaces a rule in the current pack.
- **`workOut` (`draft.ts`) is the only place** the items, pack, changes, problems and readiness come from. Only reads and decisions are stored. A decision holds until the item has a flag that wasn't there when it was made.
- **An accepted condition stays:** shown, never tested, until Edit clears it. A permissibility the two readings disagree on must be chosen.
- **Updating a pack** keeps its own wiring (`updatedPack`). A rule not found is a person's to keep or remove; one nobody looked for is carried over. Never drop one silently. A new pack's rule ids must map to a slot (`SLOT_OF_ID`, `changes.ts`).
- **The LEP's name and area labels** come from a test address's lookup, never typed and never from Claude.
- **`finder.ts`** only lists what to download. A link must be one the search saw; the LEP's only the legislation site. Send only the council's name and, for an update, its pack's document titles (`holdsOf`: titles only, since a note can hold an address). Bump `FINDER_PROMPT_VERSION` when the prompt or format changes.
- **Contributions areas** (`areas.ts`): suburbs with their plan, kept in the draft's `areas` beside the rule areas. Read them only through `ruleAreas` / `contributionsAreas`. A suburb comes from the boundary layer (`suburbAt`), never from typed text. Sites choose by it through `sitePlan` (D5d).
- **The app decides, a person corrects** (owner, 28 Dec 2026). A document's type, title and version come from `identify` (`identify.ts`); the pages from `suggestPages`, unless `found.chosen`; the areas from `decideAreas` (`decided.ts`), which must give its evidence and turn any uncertainty into a doubt. Read areas through `LoadedDraft.decided`, never the draft row's `areas` (only what a person set).
- **Read all** (`read-plan.ts`): `estimateAll` → `agreeToRead` (only the total shown) → `continueReading`, up to three batches at once, one per `lane`. A batch that may have cost something never runs again by itself. Never reserve more than its agreed maximum.
- **API errors go through `apiProblem`** (`api-problem.ts`): an account limit arrives as a 400, so never call a 400 a bad file.
- **Draft page sections** use `Fold`; what's folded is kept in the browser only.
- **50 MB** for council documents (`councilUploadProblem`), 20 MB for a site's files.
- **Paid calls** use kind `council` through `begin` / `finish` (`draft-run.ts`), never for more than the cost shown.
- `/admin/councils/*` needs PDFium's files traced (`next.config.ts`).

## Publishing a council's rules (Package D5d)

- **Publish, go back, cancel and withdraw only through `publish`** (`publish-run.ts`), with the `print` from `previewPublish`: it refuses if anything shown has moved. Each adds a version. A draft goes through the `publish_council_draft` function, so version and draft are saved together.
- **Publishing waits only for real failures** (owner, 29 Dec 2026): a pack check failing, an open exception a site is tested on, permissibility open, or no test address at all (one per council). Everything else is a note (`Worked.notes`): map areas without an address, a plan that isn't uploaded, doubts about contributions. Never add a hold for one of those; an exception nobody reviewed is published VERIFY.
- **What each contributions plan is** comes only from `decidePlans` (`plans.ts`), each with its reason and the plan's own words; a person can change it. A s7.12/s94A plan doesn't apply where a s7.11/s94 plan covers the land, and a superseded plan or a register doesn't apply. A precinct plan is a different plan for part of its suburbs. `keepPlanFacts` reads each plan's text once, free, when the draft is opened (`found.plan`); bump `FACTS_VERSION` when its checks change.
- **A plan's fixed rates are alternatives, never a sum** (`chargeOf`): the dearest that applies, held to the plan's own cap. Confirmed only where every rate is at the cap or a person typed the rate.
- **A plan expected but not uploaded** (`otherPlans[].missing`): sites there get `unconfirmed:contributionsPlan` and the engine's `assumed: ["contributions"]`, so the verdict is at best Marginal, until someone answers. It can be checked later; only the Offer made gate waits. `missingPlansHere` reads the site row only, never the lookup, or the Sites list's hash would differ.
- **Refusals** come from `refusals` (`publish.ts`), on the exact JSON to be stored. Versions still waiting for their day come only from `overtaken`.
- **Before and after** is `siteImpact` (`src/lib/sites/pack-impact.ts`): "now" is what the new rules do alone, "acted" needs a person to look up again and accept. It never writes.
- **A council's date never turns values Unconfirmed** (owner, 29 Dec 2026). It raises "Check for updates" (`recheck-run.ts`); only a newer LEP or DCP that was found does (`newer`, runtime only, added by `withNewer` when packs are loaded; never stored in a pack). A newer contributions plan puts only the contributions in doubt. State packs keep their date.
- **Which contributions plan a site is under** comes only from `contributionsPlanOf(bundle)`; read a pack's charges through `chargedPack`, never `pack.contributions` directly for a site. Two possible plans: the dearer, labelled, until `facts.contributionsArea` answers it (`savePlan`). The item `gaps:contributions:plan` holds only the Offer made gate.
- **`otherPlans[].part`:** true asks about each site there, false puts the whole suburb under that plan, missing means nobody said and is asked. Never read missing as false.
- **The suburb** is the lookup's own, else read from the official matched address; never the typed one.
- **`differences:pack:<control>`** (`packChanges`) says the rules in force differ from the site's value. Nothing fills by itself.

## Services and easements (Package D4)

- **Default allowances** (`default-allowances.ts`, `organisations.defaults.allowances`, Admin → Settings) only pre-fill a choice a person saves. Never hard-code an allowance figure, and never pre-fill where the cost is the decision (`needsCost`: medium flood hazard, a major asset in the site).
- **BYDA files** (kind `byda`) are read one run per file with `SERVICES_PROMPT` (bump `SERVICES_PROMPT_VERSION`), checked by `validateServices` into ordinary findings (topic `utility`, with `asset`), and applied through `applyReview` like any document. `affectsSite` decides which bear on the checklist; the rest are information. Nothing found never clears the item, and a BYDA response never fills the Lot/DP.
- **Never a measured distance**, only one printed in the quote. **Never a person or a reference number** (`stripEnquirer`); asset owners' business names stay.
- **Plan pages** are drawn by `render.ts` (`@hyzyla/pdfium`, WebAssembly), loaded only for `byda`. `next.config.ts` keeps it out of the bundle and traces its `.wasm` for the Prior to offer page: a new page that reads BYDA files needs adding there.
- **A blank checklist item** can be checked later (`blankCheckItem`, D4): stored as no status plus a `check_later` entry. The engine counts "Needs review" as answered, so accepting one blanks it and keeps the note.
- **The council's pole check:** `priorChecks[].byda` in a pack; the answer is `facts.services` (`planPole`), written only by `savePole`. A reading suggests Yes only from a printed distance and never suggests No. `councilChecks` marks it `done`, which drops its offer condition.
- The checklist key stays `"Dial Before You Dig"`; show it through `checkLabel`.

## Money on Prior to offer (Package C2a)

- **Contributions** (`contributions.ts`): `scenarios.contributions` holds the itemised list; saving writes its total (bonds left out) to `inputs.contrib`, the only thing the engine reads. HPC numbers live in `src/lib/rules/data/hpc.json`, never in code. The list's HPC follows the pathway (`hpcBasis`): the lot rate for any Torrens subdivision (adopted pathway or Torrens product), the medium-density rate only for a dual occupancy without subdivision; strata and community take the lot rate until the owner decides. Always VERIFY, with the other rate a click away. The packs' `hpc` stays $13,000 until the owner approves a change (it moves RLVs and the pathway benchmark).
- **Quotes** (`quotes.ts`) and **lender terms** (`lender.ts`): `planQuote` / `planTerms` work out every value; `money-run.ts` writes them, guarded by the version token. Each applied row keeps `applied.before` and `wrote`.
- **Amend and Undo** (preview feedback, 21 Dec 2026): Amend writes a new row whose `applied.previous` is the one it replaces (a new quote of the same kind links the same way); `changes` says what changed, and `edited` marks an amend of anything read from a document ("Edited after reading"). Undo steps back one version (`planUndoQuote` / `planUndoTerms` `restores`), else to `before`; values edited since stay. Amend can't change what a quote is for (scope or allowance item). Contributions keep up to 10 earlier versions in `scenarios.contributions.history` (`planUndoContributions`). History: `versionsOf`. Never write `demo`, `buildRate`, `lvr`, `rate` or `estab` from a quote or term sheet anywhere else.
- **Hazmat** is a checklist allowance on "Building, pest and asbestos inspection" (no contingency), firmed up by a survey or removal quote. It has a phase and time (default construction, 0 months). Under each demolition or allowance quote, `linkedAllowance` shows the item as the checklist has it now ("Asbestos / hazmat: $15,000 allowance · Construction · Not yet firmed up"), and `quoteSummary` gives the demolition line with its asbestos ("Demolition $38,500 + $15,000 asbestos allowance = $53,500 ex GST"). The allowance's Amend is an amend of the demolition quote (`hazmatOnly` form), so it's versioned and in History; "Firm up" enters an allowance quote on the item. Allowances still reach the engine only through `withRisk`.
- **Business names are kept, individuals stripped** (`stripContacts`, `noContacts`; owner, 21 Dec 2026): the lender's on term sheets and the contractor's (builder, demolisher) on quotes, in the reading (`money.quote.contractor`; `quotes` has no column for it). People's names, phones, emails, ABNs, licence and bank numbers are never kept, nor a report's consultant.
- **Readings** of quotes, term sheets and reports use `MONEY_PROMPT` (bump `MONEY_PROMPT_VERSION` when it changes) and store `step_document.money`; they never change the site. A person applies the prefilled form or sets the reading aside.
- **Layout** (preview feedback): Prior to offer has one section each for Lender terms, Build quote, Demolition quote, and Quotes and reports for allowances (ids `lender-terms`, `quotes-build`, `quotes-demolition`, `quotes-allowance`, inside `#quotes`). Each shows what's applied (or "None yet") with Amend and Undo, then "Upload document" and "Enter manually". The Documents section keeps only the certificate and contract (`documentGroups`); money uploads come from `moneyGroups`. A quote not yet read shows under each kind of quote (the documents table has only `quote`), then under the one its reading names.
- **Flags** (expired, drift, term, limit, contributions mismatch) go into To resolve under fields `contributions`, `quotes` and `lenderTerms` (no Full feasibility step) and block no gate. An expired quote stays in the figures. The list basis includes quotes and terms (with expiry) only when a site has them.

## Site evidence (Package C2b)

- **Precedents** (`precedents` table, `src/lib/precedents/`): organisation-wide, never per site; linked to sites by `street_key` (`streetKeyOf`), worked out on read. Read and write only with the user's RLS client (`store.ts`): every member reads, Admins and Analysts add, Admins and the creator change, Admins delete. **Never store a person** (applicant, owner, objector, officer) or contact detail. The log **never changes a rule pack**: `packDisagreement` only prompts Admins (reads the IW pack's `min`).
- **Street lot survey** (`src/lib/planning/street-survey.ts`, free NSW cadastre): same street only, both sides, `ALONG_M` 250, `MAX_PROPERTIES` 80. Strata and community parent lots, common property, unrated land, battle-axe lots and corner lots addressed on another street are kept but don't count. Tests use recorded fixtures (`neville-street.json`, `marrickville-street.json`; refresh with `live:planning -- --record --survey-only --only <slug>`).
- **Lot pattern rule** (owner, 22 Dec 2026): the limit is the smallest counted lot; a pass that only 1–2 counted lots are as small as is Unconfirmed (`reliesOnOutliers`, `RELIANCE_MAX`). Each lot-pattern test carries `pattern` (basis, count, min, lower quartile, median); show it with `patternText`. Without a survey the basis is `precedents` (the pack's figure).
- **Facts:** `streetLots` (counted rows only reach the evaluator, `evidenceExtras`), `proposedLots` (replace the equal halves; unticked → Unconfirmed), `flood`. Save them only through `evidence-run.ts` (preview first, version token, `refreshResults`).
- **Flood:** a council flood certificate has authority `flood_certificate` (rank 5, flood only) and outranks the s10.7; a person's record of the council's map is `user` and can't replace a certificate. Hazard (owner, 22 Dec 2026, `hazardOf`; an H category beats words, the worse wins): floodway and H5–H6 → deal-breaker; H3–H4 (`medium`, unsafe for people and vehicles) → "Needs review" until a person gives a cost or chooses deal-breaker (`floodNeedsCost`, also in document review's `needsCost`), never allow-for-it by default; H1–H2 → allow for it ("Needs review" without figures). A person's existing Issue keeps its choice; the finding is added to its note. The Prior to offer row is done only when the council's mapping is answered (`floodLines`); it isn't a To resolve item. The floodway / high-hazard CDC exclusion waits for the Codes SEPP clause (deferred).

## Offer pack (Package C3)

- **Prices** (`offer.ts`): max offer = land price at the target margin, walk-away = at the minimum (`DEFAULT_MIN_MARGIN` 15), both from the engine's `residualLandValue`. The per-site margins in `site_offers` affect the pack only: never the verdict, the header, the Sites list or the engine request.
- **Gate into Offer made** (`offerGate`): a saved, ticked condition clears an ordinary open item, **never a deal-breaker** (owner, 24 Dec 2026). A No-go needs a waiver of `offer.verdict` with a reason, and the waiver covers only the reasons in its `covers`; anything new reopens it. Items with their own row (documents, contributions, terms, quotes, flood) are done or waived, not ticked. `offer.result` can't be waived.
- **Conditions** (`offer-conditions.ts`) and **risks** (`offer-risks.ts`) are worked out on read; only edits, ticks and additions are stored. A condition's `text` is copied to agents: never put our allowances, margins or lender figures in it (they go in `from`).
- **Packs:** `savePack` (`offer-run.ts`) freezes a version in `reports` and its PDF in `site-reports`. Never publish one, replace a file, or put a sale address, user name, file name or document quote in it. "Out of date" is `packBasis` of the whole content. Open only through `openPack` (audited, 60 seconds).
- **Viewers get nothing of it**, including the gate's items (`site-data.ts` empties them).
- PDF text goes through `printable` (Helvetica lacks ≥, →, ≈ and −).

## Editing sites (Phase 4b-2)

- **Who:** Admins edit every site in their org; Analysts the sites they created and those shared with them to edit; Viewers nothing. Nobody edits an archived site until it's restored. Enforced three times: the page only renders the editor for editors, `save.ts` checks `editProblem`, and RLS refuses the write anyway (tested with a forged role). Archived is the app's rule only: the database still takes the write.
- **Save per tab** through the server actions in `sites/[id]/actions.ts`, which call `requireUser()` then `src/lib/sites/save.ts` with the user's RLS client. `parseEdit` refuses anything the tab doesn't own. The target margin is never editable per site.
- **Conflicts:** each page carries a version token (site, scenario and sales `updated_at`). A save made from an older page is refused with "Someone else changed this site. Reload to see their changes.", and every row write is also guarded by the `updated_at` it was read with.
- **Not one transaction:** a save writes inputs first, then the results. If the results write fails, the results are just out of date until the next save.
- **Results out of date:** shown wherever saved results appear. Viewers can't rebuild the request hash (licensed sales are hidden from them), so `staleness.server.ts` first checks with their own RLS client that they can read the site, then compares with the secret-key client and returns only a boolean.
- **Audit:** the database triggers record every insert (`create`), update and delete; tests check each kind of save.
- Engine and `src/lib/sites` files use relative imports with `.ts` extensions, so scripts can run them with Node's type stripping (no `@/` alias, no parameter properties).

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
| `npm run test:db` | RLS and audit tests against the staging project (needs `.env.test.local`) |
| `npm run db:types` | regenerate `database.types.ts` from staging |
| `npm run dev:staging` | dev server against the staging project (refuses production) |
| `npm run test:e2e` | builds the app against staging, starts it on :3100, runs `test:db` **including the page tests** (they fail rather than skip), then stops it. `-- --no-build` reuses the last build |
| `npm run bootstrap:admin -- --env <file> --project <ref> --email <addr>` | first Admin only (done on staging and production); refuses once the org has an Admin |
| `npm run import:sites -- --env <file> --project <ref> --owner-email <addr> [--apply]` | one-off import from git-ignored `docs/import/`; dry run unless `--apply`; skips sites already imported |
| `npm run live:claude -- --confirm-spend [--record] [--org <uuid>] [--opus-only] [--limit-usd <n>] [--out <folder>]` | **spends money**: live Claude research check on Earlwood (Opus 5.5 then Sonnet 5.5) with the staging key; only with the owner's go-ahead |
| `npm run live:document -- --confirm-spend [--money \| --flood \| --appraisal \| --byda]` | **spends money**: reads a made-up certificate and contract (or, with `--money`, a quote and term sheet; with `--flood`, a council flood certificate; with `--appraisal`, an appraisal and a valuation; with `--byda`, three BYDA responses) with Claude, using the staging key; only with the owner's go-ahead |
| `npm run live:council -- --docs <folder> [--council randwick\|canterbury] [--out <folder>] [--confirm-spend \| --compare]` | tests the council document reader against the hand-built packs. Free by default (estimates only); `--compare` reuses saved answers for free; `--confirm-spend` **spends money** (staging key, stops at A$16): only with the owner's go-ahead |
| `npm run live:council-draft [-- --confirm-spend] [--council "<name>"] [--only reads\|search] [--out <folder>]` | D5c: reads a made-up LEP, DCP and contributions plan (stops at A$1) and runs one "Find the documents" search. Free without `--confirm-spend` (estimates only); with it, **spends money** (staging key): only with the owner's go-ahead |
| `npm run seed:precedents -- --env <file> --project <ref> [--apply]` | adds the reviewed precedents in `docs/research/precedents/seed.json` to the JAC Projects org, skipping DA numbers on file; dry run unless `--apply`. Apply only with the owner's approval |
| `npm run live:planning [-- --record]` | manual live check of the planning lookup on the 3 test addresses (calls the NSW services; never part of `npm test`) |
| `npm run backfill:distances -- --env <file> --project <ref> [--org <uuid>] [--apply]` | places research sales stored with no distance and writes only `distance_m`, `distance_basis` and the address key; dry run unless `--apply`. Production only with the owner's approval |
| `npm run recalc:results -- --env <file> --project <ref> [--org <uuid>] [--list-only] [--apply]` | `--list-only` writes only the Sites list's saved count and recommendation, and shows every site before and after. Otherwise recalculates stored results (`scenarios.results`) that are missing or out of date; dry run unless `--apply`. Production only with the owner's approval |

Restart `npm run dev` after editing `.env.local`. The home page shows **Supabase: connected** once the URL and publishable key are set and the project is reachable.

## Authentication

- Invite-only. There's no sign-up page. The sign-in link form uses `shouldCreateUser: false`.
- **Every protected page and server action calls `requireUser()` or `requireAdmin()`** from `src/lib/auth/session.ts`. Proxy checks alone are not enough, and layouts don't re-run on every navigation.
- **2FA is required for Admins and optional for Analysts and Viewers** (owner, 1 Jan 2027). Anyone with it on gives a code at each new sign-in (session `aal2`): the app redirects them to `/auth/mfa`, and `private.org_role` gives them nothing until they do. An Admin with no authenticator gets nothing in any session.
- **Where 2FA stands comes only from `getCurrentUser`** (`user.mfa`, `user.twoFactor`). It asks Supabase about every session on every request, since a token outlives a reset by up to an hour. If Supabase can't answer, that's an error, never "2FA is off".
- **A session that has ended** goes to `/auth/signed-out`, which clears its cookies, never straight to `/login` (`proxy.ts` would send it back in a loop). "Sign out" goes there too. It must stay a full page load, not a redirect: Next keeps recent screens alive, and an old 2FA page would send the next sign-in to the wrong page.
- **Back to the page asked for:** `proxy.ts` puts it on each request (`PATH_HEADER`); `requireUser` adds `?next=` with `withNext`. Never read that header without `safeNextPath`.
- **Turning it on or off** is on Account settings (`/account`); off needs a current code. The "Not now" on the Sites banner is in `user_metadata`.
- **Reset 2FA** (Admin → Users, `resetTwoFactor` in `two-factor-run.ts`), for a lost phone: the Admin's own fresh code, recorded, signed out everywhere (`end_sessions`, secret key only), authenticator removed. Never your own, never someone also in another organisation. `app_metadata.two_factor_reset` sends them to set-up at their next sign-in; anyone but an Admin may leave it off. Known limit: a session already open can still reach data straight through the Data API for up to an hour; "Remove" cuts it at once.
- **2FA notices** (on, off, reset) go through `tellTwoFactor`, production only. A failed one never undoes the change.
- Audited as `share` on `memberships`: `two_factor_on`, `two_factor_off`, `two_factor_reset`, and `_failed` for the last two. Never a code or key.
- Read the user with `supabase.auth.getClaims()` on the server, never `getSession()`.
- Session reads sit inside `<Suspense>` (a `cacheComponents` rule) and are not cached across requests, so role changes apply at once.
- Links in emails and copied invites go to `/auth/confirm?token_hash=…&type=…`. The user presses **Continue**, so email scanners can't use up the token.
- **Emails** (31 Dec 2026): Supabase sends invites, resets and sign-in links; on production through Resend's SMTP, from `support@jaculator.au` (owner, 1 Jan 2027: never a no-reply address), so replies arrive. **Staging stays on Supabase's built-in email** (its team only, 2 an hour): test addresses would bounce. `NEXT_PUBLIC_EMAIL_LINKS=on` shows "Send invite email" and the sign-in link; without it their server actions refuse. Templates: `docs/email-templates.md`. Invite and sign-in return addresses must always carry `?next=`, since their templates add the token with `&`.
- **A sign-in link** (`sendSignInLink`): always the same answer, after the same least time, whether or not the account exists or the email went.
- **Emails the app sends itself** go only through `emailSender` (`src/lib/email/send.ts`, server only). `RESEND_API_KEY` and `EMAIL_FROM` are set on Production only, so nothing else can email anyone. The SMTP password is a separate key, kept only in Supabase. Never put an Admin's own email in one.
- **No links for anyone who has signed in before.** `createLinkForExistingUser` refuses, so an Admin can't use a link to sign in as someone. Removed people who are re-invited use their existing password.
- **Every invite link made on the Admin page is audited** through `log_event` (`share` on `memberships`, detail `event: access_link`; never the link, token or email). If that fails, the link isn't shown. The bootstrap script can't use `log_event` (no signed-in user), so there only the membership creation is recorded.
- **Links expire after 24 hours** (Supabase email OTP expiry 86400 s, set by the owner so handed-over invites last). Keep the app wording in step with that setting.
- **Forgot password** (`/auth/forgot`, `/auth/reset`): the answer is always `RESET_SENT`, whether or not the account exists or the email went (owner, 30 Dec 2026). A failed send is kept in the person's `app_metadata.reset_email_failed` and shown on Admin → Users. An Admin gives their 2FA code before choosing the new password. Resets are audited as `share` on `memberships`, event `password_reset`; requests are only in Supabase's own log (Authentication → Audit Logs). `/auth/reset` must be in each project's Redirect URLs. The emailed link works in any browser: both paths send it with `sendResetEmail`, never the visitor's own client (that ties it to one browser). `/auth/reset` takes the token-hash link of our own template (`docs/email-templates.md`) and Supabase's default one, whose keys arrive after the # (`EmailedLink`). Verify a token hash only on the Continue press, never on page load: email scanners open links.
- **Editing members** (Admin → Users, `member-run.ts`): name, email and role. An email change needs a fresh 2FA code (`checkCode`), never your own, never one in use, never someone who's also in another organisation. Change the email only there, with the secret key: the password, 2FA and open sessions stay, and pending links die. Each change is recorded before it happens (`share` on `memberships`, event `member_changed`, field, from, to; a second row, `member_change_failed`, if it then fails). This is the one place an email goes in the audit log.
- **The notice to the old address** (`sendChangeNotice`) goes by itself after an email change, recorded as `email_change_notice` (and `email_change_notice_failed`). If it fails, or there's no key, the Admin gets the ready-to-send email (`changeNotice`); the change stands either way. Never by itself for someone who hasn't signed in: the old address may be a typo, and someone else's. Supabase's own notice doesn't cover an Admin's change.
- **Send password reset** (`sendMemberReset`): one a minute per person, recorded as `password_reset_email` (and `password_reset_email_failed`).
- **Lost authenticator:** another Admin presses "Reset 2FA". If no Admin can sign in, the last resort is the Supabase dashboard (`docs/plans/package-optional-2fa.md` §11): Authentication → Users → the user → remove the MFA factors, change the password too if the phone is lost, then set 2FA up again straight away. It isn't in our audit log, so note when and why.

## Open items

- **Site tabs and research:** merged and live (PR #51, 2 Jan 2027); the preview and production checks passed, and no production site had been left with "Research done" open by an earlier failed re-run. Nothing left to do. Plan and help guide text in `docs/plans/package-site-tabs-research.md`.
- **Custom domain:** merged and live (PR #46, 31 Dec 2026); all 9 live tests passed. Left for the owner on 7 Jan 2027 (`docs/plans/package-custom-domain.md` §2): change the old address's redirect from 307 to 308, and remove its two Redirect URLs from Supabase production.
- **Sharing and password reset (branch `package-feedback`):** migration `20261230120000_site_shares` is applied to staging and production (30 Dec 2026, both with the owner's approval; production types identical to staging's). The owner checked the previews (30 Dec 2026). Existing sites start unshared. No recalculation, backfill or `LIST_VERSION` change.
- **Feedback and limits (branch `package-feedback`):** migrations `20261230090000_feedback` and `20261230100000_user_spend_limits` are applied to staging and production (30 Dec 2026, both with the owner's approval; production types identical to staging's). Production's `support_email` is blank until the owner sets it on Settings. No recalculation, backfill or `LIST_VERSION` change.
- **Bayside blockers (branch `d5d-bayside-blockers`):** no migration, recalculation or backfill. `LIST_VERSION` 10. Request hashes and benchmarks unchanged. The owner checked the preview (29 Dec 2026). Next: the owner publishes the Bayside draft on production, after this is live.
- **Package D5d (branch `package-d5d-publish`):** migration `20261229090000_d5_publish_draft` is applied to staging and production (29 Dec 2026, both with the owner's approval; production types identical to staging's). The owner checked the preview (29 Dec 2026). `LIST_VERSION` 9; no recalculation or backfill. The "Check for updates" prompt hasn't been run live: a paid check needs the owner's go-ahead. Next: Bayside, read once on production (plan §10).
- **Package D5c (branch `package-d5c-council-drafts`):** migrations `20261228120000_d5_council_drafts`, `20261228160000_d5_council_file_size` and `20261228200000_d5_council_read_all` are applied to staging and production (28 Dec 2026, all with the owner's approval; production types identical to staging's). The owner checked the preview with Randwick C1, B7 and the s7.12 plan (28 Dec 2026): A$2.53. Bayside is read once, on production, after D5d. No recalculation, backfill or `LIST_VERSION` change. The paid check (`live:council-draft -- --confirm-spend`) ran on 28 Dec 2026 with the owner's go-ahead: A$1.26 (made-up documents A$0.30, 11 of 11 facts right; the Bayside search A$0.96). Running it again needs the owner's go-ahead.
- **Inner West DCP:** the new DCP's open space and street check are in the pack from 1 Jan 2027. The three Marrickville DCP 2011 rules stay VERIFY, for a DA lodged earlier: never remove or confirm them.
- **State rules recheck (branch `package-state-rules-recheck`):** migration `20270102083703_application_lodgement_and_certificates`: applied to staging (2 Jan 2027, with the owner's approval); production needs separate approval. `LIST_VERSION` 13; no recalculation or backfill. Must be live before 1 Feb 2027.
- **Package D5a (branch `package-d5-council-onboarding`):** no migration, recalculation or `LIST_VERSION` change. The paid run (`live:council -- --confirm-spend`, Randwick and Canterbury-Bankstown Ch 5.2) ran on 27 Dec 2026 with the owner's go-ahead: A$3.93, no wrong values (`docs/research/council-reader-test/README.md`). Running it again needs the owner's go-ahead. The owner accepted the results the same day. **D5b** (branch `package-d5b-pack-versions`, plan in `docs/plans/package-d5b-pack-versions.md`): migration `20261228090000_d5_rule_pack_versions` is applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's). The owner checked the preview (27 Dec 2026). Before and after on staging: identical. No recalculation or backfill.
- **Package D4 (branch `package-d4-services`):** migration `20261227220000_d4_services` is applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's). The owner checked the preview (27 Dec 2026). `LIST_VERSION` 8; no recalculation or backfill. The paid check (`live:document -- --confirm-spend --byda`, stops at A$3) ran on 27 Dec 2026 with the owner's go-ahead: A$0.29, 14 of 14 facts right on made-up plans, no personal details back. Running it again needs the owner's go-ahead.
- **Package D3 (branch `package-d3-planning-outputs`):** migration `20261227180000_d3_pathway_history` is applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's). The owner checked the preview (27 Dec 2026). `LIST_VERSION` 7; no recalculation or backfill.
- **Package D2 (branch `package-d2-sale-price`):** migration `20261227140000_d2_sale_price` is applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's). `LIST_VERSION` 5; no recalculation or backfill. The paid check (`live:document -- --confirm-spend --appraisal`) ran on 27 Dec 2026 with the owner's go-ahead: A$0.06, 12 of 13 facts right, the miss fixed in our check (13 of 13 on the saved answer). Running it again needs the owner's go-ahead.
- **Package D1 (branch `package-d1-flow`):** migration `20261227100000_d1_check_later` is applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's). Merged and live (PR #36). `LIST_VERSION` 4; no recalculation or backfill.
- **Package C3 (branch `package-c3`):** migration `20261224100000_c3_offer_pack` is applied to staging and production (24 Dec 2026, production with the owner's approval; production types identical to staging's). No recalculation or backfill. The owner checked the preview and signed off `docs/worked-examples/offer-prices.mjs` (24 Dec 2026); `offer.test.ts` pins its figures within $1.
- **Gate targets deploy (branch `fix-gate-targets`):** no migration and no recalculation. `LIST_VERSION` 3: sites show "—" on the Sites list until next opened or saved.
- **Package C2b (branch `package-c2b`):** migration `20261222105404_c2b_site_evidence` is applied to staging and production (22 Dec 2026, production with the owner's approval; production types identical to staging's). The precedents seed (9 rows; FSR = the control applied, achieved figures in the notes) is applied to staging and production (22 Dec 2026, both with the owner's approval; 9 rows checked on production 24 Dec 2026). The paid live check (`live:document -- --confirm-spend --flood`) ran on 22 Dec 2026 with the owner's go-ahead: A$0.05 (US$0.034), Opus 5.5, no repair, 8 of 8 facts right (mainstream not affected, overland flow affected H5, both levels in m AHD on page 2), no personal details back. Running it again needs the owner's go-ahead. No recalculation or backfill. Before and after on staging: identical.
- **Package C2a (branch `package-c2a`):** migration `20261221090000_prior_to_offer_money` is applied to staging (21 Dec 2026); `20261221130000_money_versions` (Amend history: relaxes three shape checks) is applied to staging (21 Dec 2026, with the owner's approval). Both are applied to production (21 Dec 2026, with the owner's approval; production types identical to staging's). No recalculation or backfill. The paid live check (`live:document -- --money`) ran on 21 Dec 2026 with the owner's go-ahead: A$0.11, 24 of 24 facts right, no personal details back. It ran again on prompt c2a.2 (contractor kept) on 21 Dec 2026 with the owner's go-ahead: A$0.12, 25 of 25 facts right, every cited figure found on its page, the contractor's and lender's business names kept, no personal details. Running it again needs the owner's go-ahead. **HPC:** change the packs to the medium-density rate only with the owner's approval, after deciding how a CDC with a later Torrens subdivision is charged (`docs/research/hpc-order-2024.md`).
- **Package C1 (branch `package-c1-documents`, plan in `docs/plans/package-c-prior-to-offer.md`):** migration `20261220100000_site_documents` is applied to staging and production (20 Dec 2026, production with the owner's approval; production types identical to staging's). No recalculation or backfill. The paid live check (`live:document`) was run on 20 Dec 2026 (A$0.18, all facts right on made-up documents); running it again needs the owner's go-ahead. The owner tested a real s10.7 on the preview (20 Dec 2026).
- **Email delivery:** merged and live (1 Jan 2027); all production checks passed. Plan and set-up in `docs/plans/package-email-delivery.md`. Resend's sending records are two CNAMEs, `send` and `rsend`: never add an MX or TXT there. Left for the owner, about 15 Jan 2027: if the DMARC reports show Resend passing, change `p=none` to `p=quarantine`.
- **Optional 2FA (branch `package-optional-2fa`, plan in `docs/plans/package-optional-2fa.md`):** migration `20270101094120_optional_two_factor` is applied to staging and production (1 Jan 2027, both with the owner's approval; production types and both functions identical to staging's). Counted first: no Analyst or Viewer on production had an authenticator. The owner checked the preview (all 12 steps). Left for the owner after the merge: the three production checks (plan §10), then a second Admin account (§11). No recalculation, backfill or `LIST_VERSION` change.
- **No admin reset script** exists yet; write it when it's first needed.
- **GST modes (needed before any non-margin-scheme deal).** The engine only does the GST margin scheme. `gstMode` (full GST / none) is deferred (calc-spec §9), along with `timeAdjustComps` and townhouse `stagedSales`.
- **Car spaces against the parking rate (semi-detached extras package, after P4).** Test the product's "Car spaces (each)" (it exists already: 1 or 2, default 1) against the pack's rate, and flag "excess parking counts as GFA". Changing the default would move results, so ask first.
- **Landscape cost line (same package):** optional and editable; needs agreed prices.
- **Council packs to check:** the Housing and Productivity Contribution rate (VERIFY in every pack), Randwick's levy cost base and side setback reading, CB Ch 5.2's 12.5 m reading. CB Area 1's Ch 5.1 isn't extracted.
- **End-unit premium for terraces (deferred, 4c).** Needs a price mix in core.
- **Townhouse contributions** ($20,000 per additional dwelling) are a per-site check against the council's contributions plan.
- **Placeholder frontages (after 4b-3 is deployed):** the owner unticks Confirmed on the two imported placeholder frontages in the app. No site names go in code or scripts.
- **Supabase Pro:** the organisation moved to Pro on 30 Dec 2026 (owner).
- **Valuer General licence (Phase 5b blocked).** Property sales information is CC BY-NC-ND 4.0, non-commercial only; commercial use needs a PSI licence. The owner is contacting the Valuer General. No real Valuer General data anywhere (staging included) until the owner has the licence or written confirmation. Order: 5a, 5c, then 5b.
- **Checklist issue severity deploy:** merged and live (PR #28, 20 Dec 2026). No migration. The `--list-only` backfill (`LIST_VERSION` 2) has run on staging (6 sites) and production (4 sites, with the owner's approval).
- **A3 deploy:** `site_not_proceeding` is applied to staging and production (20 Dec 2026, production with the owner's approval; production types identical to staging's). The `--list-only` backfill has run on both (production 20 Dec 2026, with the owner's approval: 3 sites written, 1 already current).
- **Council packs deploy (branch `council-packs-cb52-randwick`):** no migration and no recalculation.
- **Pathway P4 deploy:** `pathway_decision` (`scenarios.dev_pathway`, `scenarios.pathway_eval`, `sites.pathway_decision`) is applied to staging and production (19 Dec 2026, production with the owner's approval; production types identical to staging's). No recalculation needed (request hashes don't move).
- **CB parking and landscaping deploy (branch `cb-dcp-parking-landscape`):** no migration and no recalculation.
- **Planning research deploy (branch `research-planning-efficiency`):** no migration and no recalculation.
- **Research improvements deploy (branch `research-comps`):** `sales_evidence_research_fields` (`field_sources`, `distance_basis`) is applied to staging (19 Dec 2026) and production (19 Dec 2026, with the owner's approval; production types identical to staging's). `backfill:distances` has run on both (production 19 Dec 2026, with the owner's approval: 5 sales, none left). No recalculation needed (the engine reads neither column).
- **A2b deploy:** `sales_evidence_distinct_from` is applied to staging and production (18 Dec 2026, production with the owner's approval; production types identical to staging's). No recalculation needed (the engine doesn't read it).
- **A2 deploy:** `site_stages` (`prior_to_offer` status + `sites.gate_waivers`) is applied to staging and production (15 Dec 2026, production with the owner's approval; production types identical to staging's). No recalculation needed (request hashes read neither column, nor the mode).
- **Pathway P3 deploy:** no migration and no recalculation (nothing stored reads the evaluator).
- **Pathway P2 deploy:** no migration and no recalculation (request hashes don't move). Existing sites change only when someone looks up again and accepts a difference.
- **Pathway P1 deploy:** `sites_facts` is applied to staging and production (12 Dec 2026, production with the owner's approval; production types identical to staging's). No recalculation needed (request hashes don't read `facts`).
- **A1 deploy:** `sites_delete_admin_only` (Admin-only site delete + `api_usage.site_name`) is applied to staging and production (12 Dec 2026, production with the owner's approval; production types identical to staging's). No recalculation needed.
- **5c-2 deploy:**
  - M5c-2 (`claude_research`) and `sales_evidence_source_urls` are applied to staging and to production (9 Dec 2026, production with the owner's approval). Production's generated types are identical to staging's.
  - The paid live check is done (US$1.51, matching the Console). No recalculation needed.
  - `scripts/merge-duplicate-sales.mts` is staging only: it refuses production.
- **Policy answers on an s10.7 (D1, `certificate-policy.ts`):** a "no policy restriction" answer never clears acid sulfate soils or aircraft noise when the map shows them or wasn't read.
- **Source links:** show any external link with `SourceLink` / `SourceLinks` (`src/components/source-link.tsx`), never a raw `<a>` and never the URL as text. Each source is one chip: the website's name and a new-tab icon, 44 px tall on a phone, with the URL only as the tooltip. A lookup's raw map query opens the map viewer instead (`readerUrl`). Descriptions beside a chip go through `sourceText` (host and URLs removed). In the Sales editor, the URL is editable only under "Edit link".
- **5c-1 deploy:** the `spend_cap` migration is applied to staging (8 Dec 2026) and production (9 Dec 2026, with the owner's approval; production types identical to staging's). No recalculation needed (no request hash reads the new columns).
- **5a deploy:** the `research_provenance` migration is applied to staging and production (7 Dec 2026, production with the owner's approval). No recalculation is needed (`field_meta` defaults to empty = confirmed).
- **4b-3 deploy:** the `sites_area_frontage_flags` migration is applied to production (6 Dec 2026). No recalculation is needed: existing rows count as confirmed, so request hashes don't change.

## Database changes (staging first)

Projects: **staging** `feaso-platform-staging` (`zeovvksrwujvdogppvqj`) and **production** `feaso-platform` (`mhewdwxjyokxlebrzgpi`). Both are in Sydney. Project refs aren't secret, but keys are.

1. Get approval for the schema change, then run `npx supabase migration new <name>` and write the SQL.
2. `npx supabase db push --remote=zeovvksrwujvdogppvqj --dry-run`, show the owner and **wait for approval**, then push with `--yes`. Never chain the dry run and the push.
3. `npm run db:types`, then `npm run test:db`. All tests must pass.
4. `npx supabase db push --remote=mhewdwxjyokxlebrzgpi --dry-run`, show the owner, and push only once approved.

Notes:
- The owner runs `npx supabase login` in their own terminal. No `link` or database password is needed.
- The CLI's environment label (e.g. "production", "unverified") has varied between runs and we don't know how it's chosen, so don't rely on it. Check the project ref before confirming.
- `.env.test.local` (git-ignored, filled in by the owner) holds the staging URL and keys plus `SUPABASE_STAGING_PROJECT_REF` and `SUPABASE_PRODUCTION_PROJECT_REF`. The test fixtures refuse to run against production.
- Tests create and remove throwaway `rls-*` orgs and users in staging.
- **Full staging run:** about 30 minutes. Keep the PC awake (standby freezes tests and looks like staging timeouts) and never run two at once. Read the result before committing or pushing; never chain them onto the test command.
- **An optional query in a lookup** (the suburb) gets two short tries, so it can't hold the lookup up.

## Deploying (Vercel)

- Import the GitHub repo in Vercel. The framework preset is Next.js, and no build settings need changing.
- Add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` in Project Settings → Environment Variables.
- Production holds the production Supabase values and `NEXT_PUBLIC_SITE_URL` (`https://jaculator.au`). Preview holds the staging values and must never have `NEXT_PUBLIC_SITE_URL`: links there use the address that's open.
- **Live address:** `https://jaculator.au` (Vercel DNS); `www` redirects to it, and so does `feaso-platform.vercel.app` (307 until 7 Jan 2027, then 308): keep both redirects, since old links use them. Invite and reset links take it only from `NEXT_PUBLIC_SITE_URL`: never write it in app code. A new address goes in Supabase's Redirect URLs before that variable changes. Switch-over and undo: `docs/plans/package-custom-domain.md`.
- `vercel.json` pins functions to `syd1`.
- `NEXT_PUBLIC_*` values are copied into the build, so redeploy after changing them.

## Git

- Work happens on feature branches (e.g. `phase-2-setup`). Never commit directly to `main`.
