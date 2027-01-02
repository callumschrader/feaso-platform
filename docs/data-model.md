# Feasibility Platform — Data Model (v1)

Database: Supabase Postgres (Sydney). All tables have `id uuid pk default gen_random_uuid()`, `created_at timestamptz default now()` and `updated_at timestamptz`. Every table except `organisations` carries `org_id`, and row-level security (RLS) restricts every row to members of that org.

Ask before changing this schema. Changes go through migrations in `/supabase/migrations`.

## Tables

### organisations
| Column | Type | Notes |
| --- | --- | --- |
| name | text | e.g. "JAC Projects" |
| logo_path | text | Supabase Storage path |
| defaults | jsonb | Organisation defaults (see "Defaults" below) |
| monthly_spend_cap_aud | numeric | Default 100 (Claude API). Whole dollars, 0 to 1,000 (`organisations_spend_cap_range`, 5c-1); 0 switches paid research off |
| usd_aud_rate | numeric not null default 1.55 | Phase 5c-1 (migration `20261208102218_spend_cap`). A$ per US$ for API costs, 1.0 to 2.5. A column, not a `defaults` key, so request hashes don't move |
| analyst_monthly_limit_aud | numeric not null default 20 | `20261230100000_user_spend_limits`. Monthly limit on paid calls for each Analyst without a row in `user_spend_limits`. Whole dollars, 0 to 1,000 |
| support_email | text null | `20261230090000_feedback`. The contact on the sign-in, invite, two-factor and no-access pages. Public; null hides the line. Set on Admin → Settings, never in a migration |

### memberships
| Column | Type | Notes |
| --- | --- | --- |
| org_id | uuid fk organisations | |
| user_id | uuid fk auth.users | |
| role | text check in ('admin','analyst','viewer') | |
| display_name | text | |
Unique (org_id, user_id).

### sites
| Column | Type | Notes |
| --- | --- | --- |
| org_id | uuid | |
| created_by | uuid fk auth.users | |
| name | text | |
| address | text | |
| lat, lng | double precision | from geocoding |
| lot_dp | text | e.g. "Lot 15 DP 13843" |
| council | text | e.g. "Canterbury-Bankstown LEP 2023 / DCP 2023" |
| site_area_m2 | numeric | |
| frontage_m | numeric | |
| site_area_accepted | boolean not null default true | Phase 4b-3. false = site area not yet confirmed: standards tests using it are unresolved (calc-spec §12, Q3-4b). New sites start false |
| site_area_source | text | Phase 4b-3. Where the site area came from (e.g. "Entered on New site", "Survey") |
| frontage_accepted | boolean not null default true | Phase 4b-3. As `site_area_accepted`, for frontage |
| frontage_source | text | Phase 4b-3. As `site_area_source`, for frontage |
| zone | text | e.g. "R2 Low Density" |
| permissibility | text check in ('Permitted','Prohibited','Check') | Package D3: worked out by the lookup, not typed. Its source and Confirmed flag are in `field_meta.permissibility`, which can also hold `override: {reason, by, at}` (a person's answer) and `certificate: {answer, source, at}` (what an applied s10.7 says). "Check" = not known |
| pathway | text | DA / CDC / Housing SEPP LMR |
| controls | jsonb | `{minLot, minFront, maxFSR, maxHt, minSub, sitePerDwelling}`, each with `{value, source, accepted}`. Duplex sites use the first five; townhouse sites (4c) also use `sitePerDwelling` (min site area per dwelling, m²) and need `minSub` only for Torrens title. A value from a rule pack (P2) has a source starting "From rule pack <id>:"; past the pack's `recheckBy` it reads as unconfirmed whatever `accepted` says. `none: true` with a null value (24 Dec 2026; minLot, minFront, minSub, sitePerDwelling only) means the council has no minimum, `source` says where; it counts as confirmed |
| checks | jsonb | `{"<item>": {"s": status, "n": note}}`, using the checklist items from the current tool. An Issue (20 Dec 2026) also has `sev`: `"stop"` (deal-breaker) or `"allow"` with `cost` (AUD ex GST), `months`, `phase` (`approval`/`construction`) and `firm: true` once a quote or report is in. No `sev` = marked before the choice existed, read as a deal-breaker. No database check on the shape: the app validates it, and the engine reads anything invalid as a deal-breaker |
| field_meta | jsonb not null default '{}' | `checks["New lots' size and pattern"]` can also hold `evidence: {kind, date, note, areas, widths, by}` for the new Torrens lots (`lot-evidence.ts`; no names or contact details). Phase 5a (migration `20261207094850_research_provenance`). Source and Confirmed flag of researched values that have no column of their own: `{"zone": {"source", "sourceUrl", "accepted", "runId", "at"}, …, "checks": {"<item>": {…}}}`. Keys limited to `zone, permissibility, council, lotDp, location, pathway, checks` (`sites_field_meta_shape`). **No entry means confirmed** (or never researched), so existing sites and request hashes don't change. A value changed by hand gets source "Entered by hand" and is unticked; the user ticks Confirmed on Site & planning. Controls, site area and frontage keep their own source/accepted |
| facts | jsonb not null default '{}' | Pathway engine P1 (migration `20261212110901_sites_facts`, staging and production 12 Dec 2026). Site facts for the pathway evaluator, each `{value, source, sourceUrl, authority, accepted, runId, at, by}`. Keys limited to `localProvisions, lotSizeMap, frontages, siteType, widthAtBuildingLine, lmr, siteArea, frontage`, C1's `certificate, title` C2b's `streetLots, proposedLots, flood` and D4's `services` (`{pole: {answer: yes|no|unknown, date, allowed}}`, a person's answer to a council's power pole check), and D5d's `contributionsArea` (`{plan, suburb}`: a person's answer to which contributions plan applies), and from migration `20270102083703` `lodgement` (`{application: DA|CDC, date, planned}`), `variationCertificate` (`{outcome: approved|deemed|refused, date, standards, conditions}`) and `floodCertification` (`{by: council|engineer, date, answers}`, the five cl 3B.5 categories) (`sites_facts_shape`). `authority` ranks where a value came from: `map` / `cadastre` (1) < `user` (2) < `plan` (deposited plan or survey, 3) < `s10.7` (4) < `flood_certificate` (5, flood only: a council flood certificate outranks the s10.7 for flood; owner, 22 Dec 2026). A lookup never replaces a value of rank 3 or more, or a confirmed user answer of higher rank (proposal outcome `outranked`). `siteArea` / `frontage` mirror the columns' authority; when the column no longer matches, the column's own source decides (cadastre, else by hand). `lmr`: `outside` (screen, arrives confirmed), `check` (needs the department's viewer), or the user's `outside` / `inside` with the date checked. Confirmable: `localProvisions`, `lotSizeMap`, `siteType` (confirming the site type confirms `frontages` and `widthAtBuildingLine`). Request hashes don't read it |
| variations | jsonb not null default '{}' | Phase 4b-2. Variations sought on failed standards, keyed by test id (`siteArea`, `sitePerDwelling` (townhouses, migration `20261206061708_sites_variations_site_per_dwelling`, 4c-2), `frontage`, `fsr`, `height`, `subdivision`; never `permissibility`): `{"frontage": {"clause": "cl 4.6", "note": "…", "setBy": "<user uuid>", "setAt": "<timestamptz>"}}`. The database checks the shape and keys (`sites_variations_shape`); the app requires a note and sets `setBy`/`setAt` on the server |
| status | text check in ('screening','full','prior_to_offer','offer','acquired','not_proceeding') | Stage (Package A2, migration `20261215104308_site_stages` added `prior_to_offer`): Quick screen, Full feasibility, Prior to offer, Offer made, Acquired, Not proceeding. Forward moves pass the stage gates in the app (`moveStage`); moving back is always allowed. The scenario's `mode` follows the stage (Quick screen → quick, later stages → full) |
| not_proceeding | jsonb | Package A3 (migration `20261220090000_site_not_proceeding`). Why the site is Not proceeding: `{"reason", "from", "by", "at"}`; null otherwise. `from` is the stage it's restored to, null when not known (sites archived before A3). The database enforces the keys, a 3–300 character reason, a valid `from`, and that every `not_proceeding` site has a record. The app sets `from`, `by` and `at` and clears it on restore. Request hashes don't read it |
| gate_waivers | jsonb not null default '{}' | Package A2. Gate items waived with a reason, keyed by item id: `{"full.sales": {"reason", "by", "at"}}`. Keys limited to the waivable items `quick.lookup, quick.areaFrontage, quick.zone, quick.price, full.differences, full.unconfirmed, full.research, full.sales, full.duplicates, full.couldntCheck, full.pathway` and (C3) `offer.verdict, offer.certificate, offer.contract, offer.readings, offer.contributions, offer.terms, offer.demolition, offer.build, offer.streetLots, offer.flood, offer.openItems, offer.pack` (`sites_gate_waivers_shape`); "the result calculates" (`quick.result`, `full.result`, `offer.result`) can never be waived. `offer.verdict` also has `covers`: the no-go reasons it was given for; a new one reopens the item. `full.sales` is the price override's reason and needs an override set. The app requires a 3–300 character reason and sets `by`/`at` on the server. A waiver stays when the site moves back. Request hashes don't read it |
| check_later | jsonb not null default '{}' | Package D1 (migration `20261227100000_d1_check_later`, staging and production 27 Dec 2026). Unconfirmed values accepted for now, keyed by To resolve item id: `{"unconfirmed:siteArea": {"basis", "label", "note", "by", "at"}}` (`note` isn't used yet). `basis` hashes the value accepted, so a changed value opens the item again (`src/lib/sites/check-later.ts`). The value itself stays unconfirmed. Viewers can read it: never a sale or anything from a document. Request hashes don't read it |
| ignored_near_misses | text[] not null default '{}' | Package D1 (same migration). Research near misses set aside, as hashed property keys (`nearMissKey`), at most 200. Never addresses: Viewers can read the column but not research |
| pathway_decision | jsonb | Pathway engine P4 (migration `20261219083847_pathway_decision`, staging and production 19 Dec 2026). Null until a pathway is adopted. `{pathway, route, recommended, reason, lots, before, wrote, by, at}`: `recommended` is the option recommended at the time ("semi_torrens:DA"), `reason` is set when another was chosen, `before` holds the values replaced (for Undo, including the withdrawn price reason) and `wrote` the values written, the pathway's rules and `gfaAccepted`. `mayRefuse: true` (migration `20270102083703`) marks complying development adopted before its variation certificate was granted. Shape and keys are checked by the database, contents by `src/lib/sites/adopted.ts` |
| research_status | text check in ('none','requested','running','done','failed') | |
| visibility | text check in ('private','organisation') | default private. Unused since 30 Dec 2026: see site_shares |
| active_scenario_id | uuid | |

### site_shares
Migration `20261230120000_site_shares`: applied to staging and production (30 Dec 2026, both with the owner's approval). One row per person per site.
| Column | Notes |
| --- | --- |
| `org_id`, `site_id`, `user_id` | unique per site and person; goes with the site or the membership |
| `access` | `view` or `edit`. A trigger refuses `edit` for a Viewer, and `can_write_site` ignores it if someone becomes one |
| `shared_by` | who added it |
- **Access:** Admins with 2FA and the Analyst who created the site add, change (only `access`) and remove; a person reads their own rows. Edit access doesn't include sharing.
- **Audit:** its own trigger records the site, person and access, and what it was before.
- `sites.visibility` is no longer read. Sites shared with the whole organisation before this start unshared (owner's decision).

### scenarios
| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id | uuid | |
| name | text | e.g. "Duplex – sell both" |
| dev_type | text check in ('duplex','townhouses') | extendable. Chosen on New site and fixed from then on (4c, Q7); the app runs the engine module for it, and townhouse scenarios store the product as `{dwellings, layout, title, quality, beds, baths, cars}` (text) |
| dev_pathway | text check in ('dual_occ_torrens','semi_torrens'), duplex only | Pathway engine P4. The pathway the feasibility models. Null = not adopted: the dual occupancy model, as before P4 |
| pathway_eval | jsonb | Pathway engine P4. The evaluation as it stood at adoption (options, ranking, why, floor areas, price and RLV). A record only: nothing reads it back. Never holds individual sales, because Viewers can read scenarios |
| sale_price | jsonb null | Package D2 (migration `20261227140000_d2_sale_price`, staging and production 27 Dec 2026). Where the price came from: `{choice: typed/median, price, gfa, reason, by, at, history}`; `gfa` is the floor area the price is for (null = nobody has accepted one: the app uses the product's, unconfirmed, `priceArea`), `history` up to 10 earlier entries, newest first. Null = never recorded: `inputs.priceOverride`, else the plain median. A record that no longer matches `inputs.priceOverride` is ignored. A price taken from the pathway comparison has a reason starting "Assumed, from ". Viewers can read it: never a sale. Keys and sizes are checked by the database |
| appraisal | jsonb null | Package D2 (same migration). The appraisal or valuation applied as sales evidence: `{kind: agent/valuer, value, low, high, gfa, productGfa, issued, runId, by, at}`, per dwelling. Never a name, a quote or a file name: Viewers can read it. Request hashes read it only through whether an adopted price has evidence |
| mode | text check in ('quick','full') | |
| product | jsonb | type-specific selectors (see calc-spec) |
| inputs | jsonb | all engine inputs (see calc-spec, "Inputs"), plus `proposedHeight` (m, default 8.5) for the height test. `targetMarginPct` here is ignored: the target always comes from `organisations.defaults` |
| results | jsonb | last saved outputs; see "Stored results" below |
| lender_terms_id | uuid null | the applied lender terms (C2a); null = the finance defaults |
| contributions | jsonb null | C2a. The itemised list `{items: [{id, label, amount, basis: fixed/levy/bond, source, sourceUrl, checked}], by, at}`, with optional `changes` and `history` (up to 10 earlier versions `{items or null, contrib, by, at, changes}`, newest first, for Undo). Saving it writes the total (bonds excluded) to `inputs.contrib`; the engine reads only that. Null = never itemised |

### research_runs
| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id | uuid | |
| run_by | uuid | |
| started_at, finished_at | timestamptz | |
| step_planning | jsonb | Planning Portal results + layer sources |
| step_claude | jsonb | structured output per research-brief.md |
| step_sales | jsonb | adapter results |
| model | text | |
| searches | int | |
| cost_aud | numeric | |
| status | text check in ('running','ok','partial','failed') | default 'running' |
| error | text | |
| inputs | jsonb | Phase 5a. What the run was asked: `{kind: "planning", address, devType}` |
| steps | jsonb not null default '{}' | Phase 5a. Status per step: `{"planning": {"status", "at"}}` (object, checked) |
| kind | text not null default 'planning' | Phase 5c-2 (M5c-2). 'planning', 'research' (Claude), 'paste_sales' (5c-3) or 'imported' (old tool). Backfilled from `inputs.kind`; index (site_id, kind, started_at desc). Unique (id, site_id), so a sale's run can be tied to the same site |
| proposals | jsonb not null default '[]' | Phase 5a. Values the run found and what happened to each: `[{field, label, value, display, source, sourceUrl, note?, current?, outcome: filled|same|pending|accepted|rejected|outranked, authority?, confirmed?, decidedBy?, decidedAt?}]`; fact proposals use `field: "fact:<key>"` (array, checked). A run never overwrites a value already on the site: a difference is `pending` until an editor accepts (written unconfirmed) or rejects it |

`step_planning` (5a) holds `{lookup, found}`. Since the pathway engine P1, `lookup.schema` is 2: the property boundary is read in MGA zone 56 (`rings`, area from the plane polygon, never the layer's Web Mercator `Shape__Area`), `site` holds the boundary analysis (neighbour lots, road corridors, road lines; each boundary's kind and length, frontages with role primary / corner / rear / minor, site type, width at setbacks 3–9 m) and `lmr` the straight-line screen (LMR stations within 1,100 m from `src/lib/planning/data/lmr-stations.json`, Town Centres within 800 m, the exclusion layer). Research only reuses a lookup with schema 2. Before that: `lookup` is the raw result (`schema: 1`, `checkedAt`, the address match and candidates, lot/DP, property area from the boundary, each layer's status, features and query URL, attribution) and `found` its interpretation (zone, council, maxFSR, maxHt, minSub, gaps, checklist findings, the indicative low and mid-rise note). Runs with only `step_planning` are planning lookups. The lookup writes an audit `research` event (`{step: "planning", status}`) through `log_event`.

**Claude research runs (5c-2, `kind = 'research'`):**
- `inputs`: `{kind: "research", address, devType, promptVersion, model, effort, refreshLookup, product}`. `product` (`{beds, baths, gfaEach}` or null, since 2 Jan 2027) and `address` decide whether a re-run is suggested.
- `sites.research_status` after a failed run: `done` when an earlier run (or imported research) has results, else `failed`.
- `steps`: `{planning: {status, runId, reused}, claude: {status}, sales_research?: {status}, sales: {status, added}}`, each status waiting / running / done / failed / skipped. `claude` is the planning research call and `sales_research` the sales call beside it (research improvements part 4; absent on older runs, which made one call). The page polls these, and nothing else, while a run is going.
- `step_claude` also has `pack` since 5c-2.8 (the rule pack that set the LEP standards, or null), and `failedFetches` entries with the error `skipped` (sites the research never opens). Since 5c-2.9 `output.constraints` entries settled by the planning lookup carry `from: "lookup"`, and a lookup's frontages (`step_planning.lookup.site.analysis.frontages`) carry `hierarchy`, the road network's function class.
- `step_claude`: `{schema: 2, promptVersion, model, fallbackModel, stopReason, error, date, output, issues, seen}`. `output` is the answer after the checks in `src/lib/research/validate.ts` (planning values may carry `matchesPortal: true`; sales carry product, title and buildYear; `context` holds established or older sales, shown in the Research panel only and never added to `sales_evidence`); `issues` lists what the checks left out; `seen` lists the pages searched up or opened, one entry per page (an opened page replaces its search result), sales pages first, then planning, then the rest, at most 400 (research improvements part 1; before that, the first 150); `queries` (part 1) each web search's query in order; `failedFetches` (part 1) each web fetch that returned no page, `{url, error}` with the tool's error code. `output.nearMisses` (part 2, prompt 5c-2.4): sales just outside what a comparable needs, `[{address, reason, note, soldDate, precision, price, beds, gfa, land, product, description, url, seenIn, lotDp}]` (at most 15; reasons: price not published, outside distance, outside date range, unclear type, bedrooms differ, floor area differs, address not on register), listed in the Research panel and on the Sales step for "Add as sale…", never added automatically. Sales and near misses may carry `lotDp` (part 3, prompt 5c-2.5). **Schema 3** (part 4, prompt 5c-2.6: two calls side by side): adds `calls: {planning, sales}`, each `{model, fallbackModel, stopReason, error, queries, failedFetches}`, and `suburbs: {own, nearby}` (the suburbs the sales call searched, nearest first); top-level `queries` and `failedFetches` then hold both calls' (planning first), and `issues` starts with a line for a call that didn't finish. Since prompt 5c-2.7, `output.linksChecked` is true: each sale's, context sale's and near miss's `url` was checked against its address, and is null with `linkDropped: true` when it didn't match. Runs without it are checked when read.
- `step_sales`: `{added, skipped, merged?, located?}`. `located` (part 1): `{placed, of, misses: [{address, why}], approx?: [{address, why}]}`, how many of the run's sales were placed on the NSW address register (for the distance and the de-duplication key) and why the others weren't (`no match`, `several matches`, `timeout`, `error`); `approx` (part 3) lists those measured from the parent lot (`parent lot`) or the Lot/DP (`lot`) because their own address isn't on the register yet.
- `proposals`: as for 5a, plus `hold: true` for a value that differs from the Planning Portal, or a sale that differs from one on file (`field: "sale:<id>"`). A held proposal is never filled, even into an empty field.
- `model` is set; `cost_aud` and `searches` stay 0. Costs and tokens live only in `api_usage` (linked by `run_id`), which only Admins can read. Analysts can read research runs, so no cost goes here.
- The run's planning step is its own `kind = 'planning'` run (or a reused one under 7 days old).
- The old tool's imported research (`kind = 'imported'`) is still shown, under "Earlier research (imported)".

### site_documents (Package C1)
Migration `20261220100000_site_documents`: applied to staging and production (20 Dec 2026). One row per uploaded file: metadata only, never the uploader's file name or anything read from the document. The files are in the private bucket `site-documents`.
| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id | uuid | cascade on site delete (the app deletes the files first) |
| uploaded_by | uuid | |
| kind | text check in ('certificate','contract','plan','sewer_diagram','quote','term_sheet','report','flood_certificate','appraisal','byda') | what it was uploaded as; a finding's authority follows the part it was read from |
| mime_type, size_bytes | text, bigint | PDF to 20 MB; PNG or JPG to 7 MB |
| page_count, sha256 | int, text null | set by the server once the file is checked |
| storage_path | text unique | always `<org>/<site>/<id>.<ext>` (checked), so a row can't point at another site's file |
| status | text check in ('uploading','stored','deleted') | deleted = file gone, findings kept |
| file_deleted_at, file_deleted_by | | |

- **Rows:** read by Admins, and by Analysts who can read the site; written by Admins and the site's owner. Viewers see none.
- **Files** (policies on `storage.objects`): opened, uploaded and deleted by whoever may edit the site only (`can_write_site`). An upload needs its row in `uploading` first; a file is never replaced.
- At most 40 files per site, deleted ones not counted (20 before D4: one BYDA enquiry is several files). `byda` (D4, migration `20261227220000_d4_services`, staging and production 27 Dec 2026) is one asset owner's response; its findings have `topic: "utility"` and an `asset`.
- `storage_usage_bytes()` (secret key only): bytes stored in this project, for the Admin page. Supabase's 1 GB is shared across the organisation (production, staging and `reo-portal-dev`), so this isn't the whole of it.
- `step_document.review` (D1, no schema change): `{at, by, items, left, certificate}`. Each decided finding in `items` keeps `slices` (what its Undo puts back, with a hash of what was written) and `figures` (before and after); `left` counts the findings still to decide. Reviews from before D1 have neither, so they can't be undone and count as finished.
- The same migration adds: `research_runs` kind `document` with `document_id` and `step_document` (a read's findings); `sites.facts` keys `certificate` and `title` (Viewers can read `facts`, so never a quote); `api_usage` kind `document`; and `step_document`, `proposals` and `facts` to the columns left out of the audit log's copy of a deleted row.

### sales_evidence
| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id | uuid | |
| address | text | |
| sold_date | date | |
| price | numeric | |
| land_m2, gfa_m2 | numeric null | |
| beds, baths, cars | int null | |
| adjustment_pct | numeric default 0 | |
| source | text | 'manual','paste','csv','claude','domain' |
| source_url | text null | |
| licensed | boolean default false | true = hide from public links |
| included | boolean default true | |
| accepted | boolean not null default true | 5c-2. false = not yet confirmed. Research and paste sales arrive false; a person ticks Confirmed |
| new_build | boolean null | 5c-2. New or near-new (research) |
| description | text null (≤280) | 5c-2. A short summary in the researcher's own words, never listing text |
| adj_reason | text null (≤200) | 5c-2. Why the suggested adjustment |
| distance_m | numeric null (≥0) | 5c-2. From the site; null when the sale couldn't be placed. Until research improvements part 1 (18 Dec 2026) every research sale was stored null by a bug; `npm run backfill:distances` fills them |
| distance_basis | text null: 'address', 'parent_lot', 'lot'; null unless distance_m is set | Research improvements (migration `sales_evidence_research_fields`; staging 19 Dec 2026, production 19 Dec 2026). What distance_m is measured from: the sale's own address, its parent lot (a lettered address such as 37B measured at 37, shown "from the parent lot"), or its Lot/DP. Not read by the engine |
| field_sources | jsonb not null default '{}' (an object) | Research improvements (same migration). Where single values came from when not the row's source: `{"price": {"source": "Entered by hand", "at", "by"}}`, set when a near miss is added with a typed price and when someone changes a research or paste sale's price in the Sales editor; and `{"source_url": {"source": "link didn't match the address"}}` on a research sale stored without its link. Not read by the engine |
| sold_date_precision | text not null default 'day' | 5c-2. 'day' or 'month' (a month-only date is stored as the 1st) |
| address_key | text null (1–300) | 5c-2. Property key for de-duplication: the official NSW address register address where found, else the normalised text (`src/lib/research/dedupe.ts`) |
| source_urls | text[] not null default '{}' (at most 20) | 5c-2 follow-up (migration `sales_evidence_source_urls`). Further links for the same sale, kept when duplicates are merged; `source_url` stays the main one. Not read by the engine. |
| distinct_from | uuid[] not null default '{}' (at most 50, never its own id) | A2b (migration `sales_evidence_distinct_from`; staging and production 18 Dec 2026). Sales on the same site a person decided are a different sale ("Not a duplicate – keep both"), written on both rows; never flagged with them again (`duplicatePairs`). Not read by the engine |
| seen_in | text null | 5c-2. 'opened' or 'search_only' (research sales) |
| run_id | uuid null | 5c-2. The research run that added it; FK (run_id, site_id) → research_runs (id, site_id), set null on delete |

Unique (site_id, address, sold_date). Unique (site_id, address_key, sale month) where both are set (5c-2).
Checks (5c-2): `source not in ('claude','paste') or accepted or not included` (a research or paste sale must be confirmed before it's used in the price); `source <> 'claude' or licensed` (owner decision 5c Q2: Claude-found sales are licensed, so Viewers never see them).

### quotes (Package C2a)
Migration `20261221090000_prior_to_offer_money`: applied to staging and production (21 Dec 2026, production with the owner's approval). One row per quote or report applied by hand or from a reading. No ABN or person's contact; the contractor's business name is kept in the reading (`research_runs.step_document`), not here.
| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id, created_by | uuid | org and site can't change |
| document_id, run_id | uuid null | the upload and its reading, if any (same site; set null if deleted) |
| scope | text check in ('demolition','build','allowance') | |
| amount_stated, gst_basis, amount_ex_gst | numeric, text ex/inc, numeric | ex GST = inc ÷ 1.1, to the cent |
| floor_area_m2 | numeric null | a build quote's floor area |
| lines, inclusions, exclusions | jsonb arrays | from the reading |
| issued_on, expires_on | date null | an expired quote stays in the figures, flagged |
| allowance_item | text null | the checklist item a quote or report firms up |
| status | text check in ('received','applied','superseded','withdrawn') | one applied per scope (other than allowance), one per allowance item |
| applied | jsonb null | `{before, wrote, by, at}`: what Apply replaced and wrote (inputs and checklist entries), for Undo; optional `previous` (the version replaced: Undo steps back to it), `edited` (amended after a document was read), `changes` (text list). Migration `20261221130000_money_versions` |

- **RLS:** read by Admins and Analysts who can read the site; written by whoever may change the site (Admins, the owner). Viewers see none.

### lender_terms
| Column | Type | Notes |
| --- | --- | --- |
| org_id | uuid | |
| site_id | uuid null | null = organisation-wide |
| lender | text | the lender's business name. Individuals (broker, bank officer) are stripped (owner, 21 Dec 2026) |
| facility_limit | numeric | |
| lcr_pct, lvr_pct, interest_rate_pct, establishment_fee_pct, line_fee_pct | numeric | |
| lcr_basis, lvr_basis | text null | C2a: `incl_finance`/`excl_finance`; `grv_inc_gst`/`grv_ex_gst` |
| fees | jsonb | C2a: other fees `[{label, amount, percent}]` |
| term_months | int | |
| presales_required, equity_required | text | |
| conditions | jsonb | string array |
| document_id, run_id, issued_on, expires_on | | C2a: the upload, its reading and dates |
| applied | jsonb null | C2a: `{before, wrote, by, at}` for Undo, with optional `previous`, `edited`, `changes` as for quotes; `scenarios.lender_terms_id` says which is applied |
| file_path | text | Storage path of the uploaded document |

### site_offers (Package C3)
Migration `20261224100000_c3_offer_pack`: applied to staging and production (24 Dec 2026, production with the owner's approval). At most one row per site, created on the first save. Admins and Analysts who can read the site read it; Admins and the owner write; Viewers get nothing (it holds the walk-away margin). No personal details. The engine request and list values don't read it.

| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id | uuid | `site_id` unique |
| target_margin_pct | numeric null | 5–50; null = the organisation's target |
| min_margin_pct | numeric null | 0–50, at most the target; null = 15% |
| conditions | jsonb | `[{"key", "text", "include", "custom"}]`; `text` null = the suggested wording |
| risks | jsonb | `{"<risk key>": {"mitigation"}}`, edited ones only |
| updated_by | uuid | |

### reports
Package C3 stores each saved offer pack here (`kind = 'offer_pack'`): one row per version, `snapshot` = `{schema, basis, savedOn, content}`, PDF at `{org}/{site}/{id}.pdf` in the private bucket `site-reports` (PDF only, 5 MB, never replaced). A pack can't be published or shared by link, and its version, snapshot and path are locked. Its row follows the read rule for unpublished reports; the PDF opens for Admins (2FA) and the site's owner only.

| Column | Type | Notes |
| --- | --- | --- |
| org_id, site_id, scenario_id | uuid | |
| version | int | |
| snapshot | jsonb | frozen inputs + results + research at publish |
| pdf_path, docx_path, xlsx_path | text | |
| published | boolean | |
| public_token | text null unique | random, for share links |
| public_expires_at | timestamptz null | |
| kind | text not null default 'report' | C3: `report` or `offer_pack`; locked |
| created_by | uuid null | C3: who saved it |

### audit_log
| Column | Type | Notes |
| --- | --- | --- |
| org_id, user_id | uuid | |
| action | text | create / update / publish / export / delete / research / share |
| entity, entity_id | text, uuid | |
| detail | jsonb | |

### api_usage (Phase 5c-1)
The spend record for the monthly cap: one row per paid call. Kept apart from `research_runs` because editors can update and delete runs (and deleting a site deletes its runs), and Analysts can read runs but must not see costs.
| Column | Type | Notes |
| --- | --- | --- |
| org_id | uuid fk organisations | cascade on org delete |
| site_id | uuid null fk sites | set null when the site is deleted: spend outlives it |
| site_name | text null (≤ 500) | Package A1. The site's name when the spend was recorded: set by the `api_usage_site_name` trigger on insert (backfilled for existing rows whose site still existed), locked afterwards, kept after the site is deleted. The Spend page and CSV show "[name] (deleted)"; rows deleted before A1 show "Deleted site" |
| run_id | uuid null fk research_runs | set null when the run is deleted |
| created_by | uuid | the user who started the call |
| kind | text check in ('research','paste_sales') | |
| status | text check in ('reserved','settled','released') | default 'reserved' |
| reserved_aud | numeric | worst-case estimate reserved before the call (A$12 research, A$1 paste) |
| model | text | the requested model |
| cost_usd, usd_aud_rate, cost_aud | numeric | set when settled; each row keeps the rate it used |
| usage | jsonb | `{byModel: [{model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, cacheWrite1hTokens?}], searches, fetches, unpriced}` |
| settled_at | timestamptz | |
- **Reads:** the org's Admins only (RLS). **Writes:** none directly, not even with the secret key. Only these functions write, and only `service_role` may call them:
  - `reserve_spend(p_org, p_site, p_run, p_user, p_kind, p_amount_aud)` → `(usage_id, ok, spent_aud, cap_aud, refused_by, user_spent_aud, user_limit_aud)` (the last three since `20261230100000_user_spend_limits`). Checks the user is an Admin or Analyst of the org and that the site and run belong to it, locks the organisation row (one reservation at a time per org), then refuses (`ok = false`) if this Sydney month's settled costs + open reservations + the amount would pass the cap (`refused_by = 'organisation'`). Before that it refuses (`'user'`) if the person's own month is already at their limit; anyone under it may start, so their last call can go over (owner, 30 Dec 2026).
  - `settle_spend(p_id, p_model, p_cost_usd, p_rate, p_usage)` → cost in A$ (4 dp). Only from `reserved`.
  - `release_spend(p_id)`: no paid call was made. Only from `reserved`.
- A reservation that's never settled (the function died) keeps counting at its full amount; the Spend page shows it as "Not settled" after 6 minutes.
- `spend_band(p_org)` (Admins with 2FA and Analysts; null for anyone else): `ok`, `near` (80% or more of the cap) or `used` (100% or more), never a figure.
- `my_spend_band(p_org)`: the same for the caller's own limit; null when they have none.
- Locked after insert: `org_id`, `kind`, `created_by`, `reserved_aud`, `created_at`. Audited by the usual triggers.
- **Usage report export** (Admin → Spend, CSV by financial year): each export is recorded through `log_event` as `export` on `api_usage` (entity id: the organisation), detail `{report: "usage", fy, rows, format: "csv"}`.

### user_spend_limits
Migration `20261230100000_user_spend_limits`: applied to staging and production (30 Dec 2026, both with the owner's approval). A person's own monthly limit, where an Admin set one: `org_id`, `user_id` (unique together, cascades with the membership), `monthly_limit_aud` (0 to 1,000 whole dollars; null = no limit). No row: Analysts get `organisations.analyst_monthly_limit_aud`, Admins no limit. Admins with 2FA only: kept off `memberships`, which every member can read. Audited.

### feedback
Migration `20261230090000_feedback`: applied to staging and production (30 Dec 2026, both with the owner's approval). One row per item sent from the app.
| Column | Notes |
| --- | --- |
| `type`, `importance`, `description` | bug / idea / question; blocks / annoying / nice; up to 4,000 characters |
| `page` | path and field anchor. The table refuses a `?`: a query string can hold what someone typed |
| `site_id`, `site_name`, `stage` | the name and stage are copied from the site by a trigger, never sent. `site_id` is cleared when the site is deleted; the name stays |
| `step`, `app_version`, `browser`, `screen` | in words; the version is the build's commit and the engine's |
| `status`, `reply` | new / accepted / declined / done; one reply. Who and when (`status_by`, `status_at`, `reply_by`, `reply_at`) are set by a trigger; an edited reply clears `reply_seen_at` |
| `screenshot_*` | path (fixed by the row's ids), type, size (5 MB), state: uploading / stored / removed |
- **Access:** senders of any role add as themselves (column grants: no status, reply, sender or date) and read their own; Admins with 2FA read all and update only `status` and `reply`; a sender deletes their own while it's New. 30 items in 24 hours each.
- **Functions:** `start_`, `finish_` and `clear_feedback_screenshot`, `mark_feedback_seen`.
- **Bucket `feedback-screenshots`:** private, PNG and JPG, opened by the sender and Admins. Opening is recorded first (`export` on `feedback`).
- `updated_at` moves only with the status, reply or screenshot, so reading a reply doesn't refuse an Admin's open form. The audit log's copy of a deleted item leaves out `description` and `reply`.

### api_spend (view)
Monthly totals per organisation (Sydney time) from `api_usage` (5c-1; it read `research_runs.cost_aud` before, which was 0 on every run): `org_id, month, cost_aud` (settled), `reserved_aud` (open reservations), `runs` (not released). `security_invoker`, so only Admins see rows. The cap is enforced by `reserve_spend`, not from this view.

### rule_pack_versions (Package D5b)
Migration `20261228090000_d5_rule_pack_versions`: applied to staging and production (27 Dec 2026, both with the owner's approval; production types identical to staging's). An organisation's published council rule packs, over the built-in files. Add-only: nobody changes or deletes a row.

| Column | Notes |
| --- | --- |
| `org_id`, `published_by`, `created_at` | who published it and when |
| `pack_id`, `version` | as in the pack; unique for the organisation, and each version must be higher than the last. State packs are refused |
| `starts_on` | in force from this day in Sydney |
| `pack` | the rule pack (`src/lib/rules/types.ts`), at most 512 KB; null = withdrawn |
| `evidence` | page and quote for each rule, from public documents |
| `note`, `restored_from` | why; the earlier version this one repeats |

D5d (`20261229090000_d5_publish_draft`, staging and production 29 Dec 2026, both with the owner's approval) adds `publish_council_draft`, which adds the version and closes its draft in one step, as the caller.

`organisations.defaults.packChecks` holds each pack's checks, by version: `{version, checkedOn, by, next, newer: [{kind, title, date, url, note}], note, search}`. `newer` is what turns that council's values Unconfirmed.

RLS: members read; Admins (2FA) add, as themselves. The view `current_rule_packs` (reads as the caller) gives the highest version that has started for each pack, without the evidence.

### council_drafts, council_documents, council_reads, council_searches (Package D5c)
Migration `20261228120000_d5_council_drafts`: applied to staging and production (28 Dec 2026, both with the owner's approval). `20261228200000_d5_council_read_all` (`spec`, `found`, `read_plan`, `decided`, `lane`) is on both too (28 Dec 2026, with the owner's approval). Admins with 2FA only, for reading and writing; audited (the log leaves out decisions, addresses, answers and results). A site never reads them.

| Table | Holds |
| --- | --- |
| `council_drafts` | `council`; `lep` (from the planning lookup; null until an address is looked up); `zone`; `base_pack_id`, `base_version` (an update); `area_method` (`none`, `clause_map`, `lep_maps`, `suburbs`), `areas` (also the contributions areas: `{name, suburbs, contributions: [document ids], part}`); `test_addresses`; `decisions` (by item: action, reason, edit, the doubts seen, who, when); `read_plan` (Read all: the batches, each one's likely and most cost, and when the total was agreed); `decided` (which area answers a person has taken over, and the council's suburbs); `status`, `published_version` (D5d: a published draft can't be changed or deleted). `decided` also holds the plans a person settled and the gaps answered (D5d) |
| `council_documents` | up to 50 MB (`20261228160000_d5_council_file_size`: staging and production 28 Dec 2026); `type` (`lep`, `dcp`, `contributions`, `spec`) and `title` (unique in the draft; the source shown on its rules), both worked out by the app and open to correction, `found` (how it was identified, the pages a person chose instead, and for a contributions plan `plan`: what its text says about itself, such as its cap, the plans it replaces and how often each suburb is named), `version_label`, `url`, size, `page_count`, `parts` (suggested pages), `scanned_pages`, `sha256`, `storage_path`, `status`. At most 30 in a draft |
| `council_reads` | one paid read: `pages` (1 to 40), `lane` (1 to 3: one running read in each, so at most three at once for a draft), `status`, `prompt_version`, `model`, `output` (what the checks kept), `issues`, `usage_id` |
| `council_searches` | one "Find the documents" search: `result` (the checklist), `issues`, `usage_id` |

A draft's `decided.otherPlans` holds a person's answers on contributions plans: `{title, documentId?, land, suburbs, part?, zones?, url, none?, use?, by, at}` (`none`: not applicable, with the reason; `use`: charge by it). In a pack, `otherPlans[].missing: true` marks a plan the app expected that nobody uploaded or placed.

Up to three reads (one per `lane`) and one search can run at a time in a draft. Which areas apply is worked out on read too (`decided.ts`). The rules, exceptions and readiness are worked out on read (`src/lib/councils/draft.ts`), never stored. Files: private bucket `council-documents`, PDF, 50 MB, `<org>/<draft>/<id>.pdf`; they're deleted before their draft. `api_usage.kind` and `reserve_spend` accept `council` (Admins only, no site or run).

### pathway_history (Package D3)
Migration `20261227180000_d3_pathway_history`: applied to staging and production (27 Dec 2026, both with the owner's approval). Why a site's recommended pathway changed. Added when someone who can edit the site opens it; never edited.
| Column | Type | Notes |
| --- | --- | --- |
| id, org_id, site_id, created_at, created_by | | deleted with the site |
| seq | integer ≥ 1 | 1, 2, 3 … per site (unique), so two people opening a site at once add one row |
| previous | text ≤ 40 | option key, e.g. `semi_torrens:DA`; null only on the first row (the starting point) |
| recommended | text ≤ 40 | option key |
| detail | jsonb object ≤ 16 KB | `{causes: [{field, label, from, to, alone}], labels, rlv: {"<option>": {before, after}}}` |
| basis | jsonb object ≤ 64 KB | the comparison's inputs, to work out the next change. Never a sale: only the price and floor area worked out from them |

- **RLS:** Admins and Analysts who can read the site read it; Admins and the site's owner add. No update or delete grant. Viewers get nothing: it holds residual land values at an assumed price. The audit log leaves out `basis` and `detail`.

### precedents (Package C2b)
Migration `20261222105404_c2b_site_evidence`: applied to staging and production (22 Dec 2026, production with the owner's approval; types identical). Approved, refused or withdrawn developments, organisation-wide (not per site). **No column for any person** (applicant, owner, objector, officer).
| Column | Type | Notes |
| --- | --- | --- |
| id, org_id, created_at, created_by, updated_at | | `org_id`, `created_at`, `created_by` locked by trigger |
| address | text not null | as approved, e.g. "59 Neville St, Marrickville" |
| street_key | text not null | "NEVILLE STREET\|MARRICKVILLE" (`streetKeyOf`, set by the app): links precedents and sites in the same street; worked out, never stored on sites |
| suburb, council, lot_dp | text | `council` is the LEP name |
| da_number | text | unique per org, case ignored |
| route | text check in ('DA','CDC','modification','review') | |
| pathway | text null check in ('kdr','dual_occ','dual_occ_torrens','semi_torrens') | |
| outcome | text check in ('approved','refused','withdrawn') default 'approved' | |
| lodged, decided | text | partial ISO date: "2025", "2025-11" or "2025-11-21" |
| months_to_decide | numeric 0–60 | |
| site_area_m2, frontage_m, fsr | numeric | the parent site; `fsr` is the FSR control applied (achieved figures go in `notes`) |
| lots | jsonb array ≤ 20 | `[{label, area_m2, frontage_m, gfa_m2}]` |
| approx | boolean | figures read off drawings or the cadastre ("~") |
| notes | text ≤ 4000 | key issues; no names |
| source, source_url | text | `source_url` https only |

- **RLS:** every member reads (Viewers too); Admins and Analysts add (as themselves); Admins, and the row's creator, change it; Admins delete. Explicit grants; audited by the usual triggers.
- **Seed:** `npm run seed:precedents -- --env <file> --project <ref> [--apply]` from `docs/research/precedents/seed.json` (9 rows; skips DA numbers on file). Applied to staging 22 Dec 2026 with the owner's approval; production waits.
- **`sites.facts` (same migration):** `streetLots` `{street, alongM, checkedAt, notes, lots: [{id, address, lotDp, area, frontage, counts, why, origin: cadastre|user|precedent, distanceM, edited?}]}` (authority `cadastre`, `user` once a row is added or changed); `proposedLots` `[{area, frontage}, {area, frontage}]` (authority `user` or `plan`, with Confirmed); `flood` `{mapping, overland, hazard: floodway|high|low|null, fplM, aep1M, from: flood_certificate|council_map, date}` (authority `flood_certificate` from a certificate, `user` for a record of the council's map). None holds a quote or a person; request hashes don't read them.

## Row-level security (summary)
- **Read (since `20261230120000_site_shares`):** Admins read every site in the org; Analysts the sites they created and those shared with them; Viewers only those shared with them. The same rule applies to child tables through `site_id`.
- **Write:** Admins write any site in the org; Analysts their own and those shared with them to edit. Viewers write nothing but their own feedback.
- **Deleting sites (Package A1, migration `sites_delete_admin_only`):** Admins only (`private.is_admin`, so 2FA is needed too), from Admin → Sites, permanent. Analysts can no longer delete their own sites; the child tables' delete policies are unchanged (editing removes sales rows). Children cascade; `api_usage` keeps the row and `site_name`. The audit trigger records the delete against the Admin with a trimmed copy of the row (its name included). New site's clean-up of a half-made site uses the secret key (`removeHalfMadeSite`: that site, that creator, no scenario linked yet).
- **Public links:** served by a server route that checks `public_token` and `public_expires_at` using the service role. Never exposed through RLS.
- **Viewer detail (approved Phase 3a):** Viewers read sites shared with them and their scenarios, published reports only, and unlicensed sales evidence. They read no research runs, lender terms, audit log or spend. Analysts read no spend either (5c-1): only `spend_band()`.
- **Lender terms:** organisation-wide rows (`site_id` null) are read by Admins and Analysts and written by Admins only.
- **Memberships:** members read their org's list; only Admins insert, update or delete.
- **Organisations:** members read; Admins update; rows are created only with the secret key.
- **Audit log:** Admins read; nobody writes directly.

## Implementation notes (Phase 3a)
Migrations: `supabase/migrations/2026120110*.sql`. Approved additions beyond the tables above:
- **Same-org integrity:** child tables reference sites by `(site_id, org_id)`, so a child row can't sit in another organisation. `sites.active_scenario_id` must be a scenario of the same site; `scenarios.lender_terms_id` must be in the same org; `reports.scenario_id` must be on the same site (set null if the scenario is deleted, since the snapshot is frozen).
- **Locked columns:** `org_id`, `site_id`, `created_by`, `run_by` (and `memberships.user_id`) can't be changed after insert (`private.lock_columns` trigger).
- **Defaults:** `created_by` and `run_by` default to `auth.uid()`; `updated_at` is set by trigger; `sites.status` defaults to `screening`, `research_status` to `none`.
- **Last Admin:** an organisation must keep at least one Admin (`private.keep_one_admin` trigger), except while the organisation itself is being deleted.
- **RLS helpers** live in the `private` schema (not exposed by the Data API): `org_role`, `is_member`, `is_admin`, `can_author`, `can_read_site`, `can_write_site`. They are `security definer` with an empty `search_path`.
- **Audit:** triggers on every table except `audit_log` record `create`, `update` (with the changed column names; no-op updates skipped) and `delete` (with a trimmed copy of the row). A report going from unpublished to published is recorded as `publish`. The app records `export`, `share`, `research` and other `publish` events with `public.log_event(p_org_id, p_action, p_entity, p_entity_id, p_detail)`, which always records the caller and refuses non-members. Access links generated on the Admin page are recorded as `share` on `memberships` with detail `{event: "access_link", delivery}`. `user_id` is null for secret-key work.
- **Grants:** these Supabase projects don't auto-grant new tables to API roles, so every table needs explicit grants (migration `…_api_grants.sql`). `anon` has nothing. `service_role` can only read `audit_log`. **Any new table needs its own grants plus RLS policies.**
- **Seed:** "JAC Projects" has the fixed id `a1ac0000-0000-4000-8000-000000000001`.

## Authentication rules (Phase 3b)
- **2FA in the database** (migration `20270101094120_optional_two_factor`, replacing `…_admin_requires_mfa.sql`; staging and production, 1 Jan 2027, both with the owner's approval). `private.org_role()` returns null, so every policy denies, for anyone with a verified authenticator whose JWT `aal` isn't `aal2`, and for an Admin with no authenticator in any session. Analysts and Viewers without one are unaffected. The secret key bypasses RLS as before.
- **`public.end_sessions(p_user)`** (same migration): signs one person out everywhere, for "Reset 2FA". Secret key only. Returns how many sessions ended.
- **Kept on the sign-in account, not in a table:** `app_metadata.two_factor_reset` (an Admin reset theirs and they haven't answered yet; only the secret key writes it) and `user_metadata.two_factor_prompt` (`dismissed`: "Not now" on the banner).
- **Everyone can read their own membership row** (`memberships_select` also allows `user_id = auth.uid()`). This lets the app ask for 2FA before anything else can be read.
- **Removing a user** deletes their membership (instant loss of data access through RLS) and bans their sign-in in Supabase Auth. `created_by` on their sites is kept. Re-inviting the same email lifts the ban.
- **Emails and sign-in status** are read from Supabase Auth with the secret key, on the server, after an Admin check. There's no email column in `memberships`.

## Stored results (scenarios.results)
Written by the app on save (Phase 4b-2) and by `npm run recalc:results` (`src/lib/sites/results.ts`, `recalc.ts`):
```json
{
  "schema": 1, "engineVersion": "1.2.0", "computedAt": "2026-12-06T00:00:00.000Z",
  "requestHash": "…", "status": "ok",
  "issues": [], "unconfirmed": ["minFront"],
  "summary": {"verdictQuick": "go", "verdictFull": "marginal", "profit": 0, "marginOnCost": 0, "…": "…"},
  "analysis": {"…": "money figures, IRRs, RLV, break-even, 5×5 grid (null where not finite)"},
  "quick": {"verdict": "go", "…": "…"}, "full": {"…": "…"},
  "standards": [], "quickChecks": [],
  "list": {"version": 2, "basis": "…", "toResolve": 4, "step": "sales",
           "pathway": {"key": "dual_occ_torrens:DA", "label": "Dual occupancy + Torrens (DA)"},
           "packId": "CB-Area2", "pack": "Canterbury-Bankstown, Area 2 (former Canterbury)"}
}
```
- `list` (A3, `src/lib/sites/list-block.ts`) is for the Sites list. `basis` hashes everything it was worked out from; a different hash means it's out of date. While a site is Not proceeding it also holds `archived`: hashed To resolve items and the figures at that moment. Viewers can read results, so it never holds a sale, or a residual land value per option. It can be missing on sites not saved or backfilled since A3.
- `status` is `ok` or `incomplete` (inputs the engine refused; `issues` holds plain-English reasons, and `summary` may hold money-only figures).
- **Out of date** when `requestHash` (a hash of the engine request built from the site, scenario, included sales and org defaults) or `engineVersion` differs. The Sites list reads only `results->status`, `summary`, `computedAt` and `list`.
- Viewers see the saved results. Analysts and Admins see a fresh calculation when the saved one is out of date.

## Defaults (organisations.defaults)
```json
{
  "buildRates": {"duplex": {"Standard": 3500, "Premium": 4200, "Luxury": 5200},
                 "townhouses": {"Standard": 3400, "Premium": 4100, "Luxury": 5000}},
  "typeAdj": {"Attached side-by-side": 1.0, "Detached side-by-side": 1.06, "Front & back": 1.08},
  "programme": {"approve": 3, "build": 10, "sell": 2},
  "prelimsPct": 6, "hbcfPct": 1.2, "lslPct": 0.25, "contingencyPct": 7.5,
  "lvrPct": 70, "ratePct": 8.5, "estabPct": 1.0, "targetMarginPct": 20,
  "agentPct": 2.0, "marketing": 25000, "saleLegalPerDwelling": 3500,
  "dutyTable": "NSW-2026-27"
}
```
The townhouse build rates (3,400 / 4,100 / 5,000) were confirmed by the owner in Phase 4c.

Phase 4c additions (no schema change; jsonb keys):
- `targetMarginByType`: `{"townhouses": 20}`, the townhouse target margin on cost, falling back to `targetMarginPct` when absent. Read by the engine (`townhouseWithDefaults`, 4c-1); set on `/admin/settings` (4c-2), where saving recalculates the sites whose results it put out of date. Duplex always uses `targetMarginPct`, so this key never changes a duplex request hash.
- Other townhouse defaults (layout adjustments, title costs, programme 4/12/3, soft costs) are engine constants (calc-spec §10), as the duplex pool and subdivision costs are.

## Migration from the current tool
A one-off script reads the JSON export of each current site and creates one `sites` row plus one `scenarios` row (dev_type 'duplex'). Field mapping:
- `siteArea` → `site_area_m2`
- `frontage` → `frontage_m`
- `minLot/minFront/maxFSR/maxHt/minSub` → `controls` (accepted: true, source: 'imported'). **Approved departure (Phase 3c):** controls the owner identified as placeholders or assumptions are imported with `accepted: false`.
- `checks` → `checks`
- `comps` → `sales_evidence` (source 'manual')
- `research` → `research_runs.step_claude` (status ok)
- `product` → `scenarios.product`
- all other numeric fields → `scenarios.inputs`, plus the exit strategy as `inputs.scenario`

As built (Phase 3c, `scripts/import-sites.mts`):
- `sites.status` 'full', `research_status` 'done', `visibility` 'organisation', `created_by` the importing Admin. The old tool's `researched` status has no equivalent.
- `research_runs`: status 'ok', run by the importing Admin, dated from `research.date`, cost 0.
- `sales_evidence`: month-only sale dates are stored as the 1st; land or floor area 0 → null; `licensed` false.
- Ids are name-based UUIDs (v5) from the organisation and the old site id, so the import can't run twice. No extra column was needed.
- Owner corrections are applied from a git-ignored file before validation.

### Default allowances (D4)

`organisations.defaults.allowances`: `[{type, description, cost, months, phase}]`, set by Admins on Admin → Settings. `type` is a checklist item's name, or `services:<kind>` (sewer, water, stormwater, gas, electricity, telecoms, pole, other) for the easements item. They only pre-fill a choice; the engine request never reads them.

### Pathway defaults (P3)

`organisations.defaults.pathways.priceElasticity` (optional number, 0 to 1.5): how price changes with floor area in the pathway evaluator. Not set anywhere yet, so 0.75 applies. Modelled months and contributions are in the rule packs.
