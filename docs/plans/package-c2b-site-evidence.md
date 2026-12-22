# Package C2b: site evidence (plan, 22 Dec 2026; approved 22 Dec 2026 with the changes in §9)

Street lot survey, precedents, and flood and overland flow on Prior to offer. Follows `docs/plans/package-c-prior-to-offer.md`. Branch `package-c2b`.

**In one line:** nothing on any existing site changes when this is deployed. A site's pathway tests change only when someone saves a street survey or proposed lots for it, or applies a flood finding, and they see the before and after first.

## 1. Data model

Migration `20261222105404_c2b_site_evidence` (staging dry run clean, then applied to staging, then production on 22 Dec 2026, each with the owner's approval; production types identical):

### `precedents` (new, organisation-wide)

| Column | Type | Notes |
| --- | --- | --- |
| id, created_at, updated_at, org_id, created_by | | as other tables; `org_id`, `created_at`, `created_by` locked |
| address | text not null | as approved, e.g. "59 Neville St, Marrickville" |
| street_key | text not null | street and suburb normalised with `roadKey` ("NEVILLE ST\|MARRICKVILLE"): how a precedent finds sites in the same street, and a site its precedents. Worked out by the app on save |
| suburb, council, lot_dp | text | `council` is the LEP as `sites.council` has it |
| da_number | text | unique per org (case ignored) |
| route | text not null | `DA`, `CDC`, `modification`, `review` |
| pathway | text | a pack pathway id (`kdr`, `dual_occ`, `dual_occ_torrens`, `semi_torrens`) when one fits |
| outcome | text not null | `approved` (default), `refused`, `withdrawn` |
| lodged, decided | text | partial ISO date ("2025", "2025-11", "2025-11-21"): several sources give only a month |
| months_to_decide | numeric | 0–60 |
| site_area_m2, frontage_m | numeric | the parent site |
| lots | jsonb array (≤ 20) | `[{label, area_m2, frontage_m, gfa_m2}]`, the approved lots or dwellings |
| fsr | numeric | as approved: the whole site's for a dual occupancy, else the larger lot's |
| approx | boolean | figures read off drawings or cadastre, not the consent (shown with "~") |
| notes | text ≤ 4000 | key issues and merit arguments |
| source, source_url | text | the note in `docs/research/precedents/` or the council's tracker |

No column for any person (applicant, owner, objector, assessing officer). **RLS:** every member reads (Viewers too: DA records are public and hold no sales); Admins and Analysts add; Admins and whoever entered a row change it; Admins delete. Audited by the usual triggers; explicit grants.

"Linked to sites in the same street" is worked out, not stored: a precedent lists the sites (that the reader can see) with the same `street_key`, and a site lists the precedents with its own. A precedent at the site's own address shows as "This site's own approval".

### `sites.facts` gains three keys

Each is the usual `{value, source, sourceUrl, authority, accepted, at, by}`. Viewers can read `facts`; none of these holds a quote or a person.

- **`streetLots`:** `value = {street, suburb, alongM, checkedAt, lots: [{id, address, lotDp, area, frontage, counts, why, origin}]}`. `origin` is `cadastre`, `user` or `precedent` (lots copied from a precedent's approval). `counts: false` with a reason leaves a lot out of the comparison (no frontage to this street, a strata parcel, not residential, or the person's own reason). Authority `cadastre`, becoming `user` once a person edits a row.
- **`proposedLots`:** `value = [{area, frontage}, {area, frontage}]`, the two Torrens lots as proposed. Authority `user`, or `plan` when taken from a subdivision plan. Until it exists the evaluator keeps splitting the site in two equal halves, as today.
- **`flood`:** `value = {mapping: "affected" | "not affected" | "not stated", overland: same three, hazard: "floodway" | "high" | "low" | null, fplM, aep1M, from: "flood_certificate" | "council_map"}`. A council flood certificate has authority `s10.7` (council-issued; the newer of two certificates wins); a person's record of the council's map has `user`.

### `site_documents.kind` gains `flood_certificate`

Read like an s10.7 (C1 rules: page and short quote for every fact; "Not stated" is never clear; no tools; files inline; reading never changes the site). Bump `DOCUMENT_PROMPT_VERSION`.

### Seed (a script, not the migration)

`npm run seed:precedents -- --env <file> --project <ref> [--apply]` (dry run unless `--apply`; skips DA numbers already on file) from a reviewed `docs/research/precedents/seed.json`. Nine rows, figures exactly as the notes give them, "~" ones marked `approx`:

| Address | DA | Route, pathway | Decided | Parent | Lots |
| --- | --- | --- | --- | --- | --- |
| 19 Holmesdale St, Marrickville | DA/2024/0853 | DA, semi_torrens | 2025-02 | ~388 m², ~12.2 m | ~194 m² / ~6.1 m × 2 |
| 21 Holmesdale St, Marrickville | DA201900267.01 | review, semi_torrens | 2020 | ~388 m², ~12.2 m | ~194 m² / ~6.1 m × 2 |
| 59 Neville St, Marrickville | DA/2025/0378 | DA, semi_torrens | 2025-11-21 | 551.3 m², 11.53 m | 278.6 / 5.801; 272.7 / 5.731 (GFA 220.1, 217.4) |
| 58 Livingstone Rd, Petersham | DA/2022/0399 | DA, semi_torrens | 2022-10-12 | 545 m², 16 m | 272.6 / 8 × 2 (GFA 183, 198) |
| 22 Wellington Rd, Earlwood | DA-508/2013 | DA, dual_occ_torrens | 2014-04-03 | 877 m², 15.6 m | 432 / 7.8; 445 / 7.8 |
| 36 Undercliffe Rd, Earlwood | DA-395/2018 | DA, dual_occ_torrens (subdivision of an existing dual occ) | 2018-09 | 1,138 m², 15.38 m | 568.7 / 7.66; 574 / 7.72 |
| 68 Bayview Ave, Earlwood | DA-913/2021 | DA, dual_occ_torrens | 2022-08-18 | – | – |
| 76 Minnamorra Ave, Earlwood | CD-1106/2024 | CDC, dual_occ | – | ~677 m², ~17.4 m | – |
| 44 Bayview Ave, Earlwood | CD-730/2025 | CDC, dual_occ_torrens | 2025-06-05 | ~848 m² | ~397; ~451 |

Staging first, then production with the owner's approval. The 21 Holmesdale date is the year the notes imply; marked VERIFY in its notes.

## 2. What changes in the planning tests

Only the Inner West `semi_torrens` lot-pattern tests (`lot_pattern_area`, `lot_pattern_frontage`, DCP, judged as a pattern: within 10% under → Unconfirmed, more → fail, per the owner's 14 Dec decision). The evaluator already takes `streetLots` and `lots`; nothing has stored them until now.

| | Today | After C2b |
| --- | --- | --- |
| Limit | the pack's smallest approved in precedents (193 m², 5.73 m) | the smallest **counted** lot in the saved survey; the pack's figure while there's no survey |
| Your lots | half the site area and half the frontage | `proposedLots` when saved (the tighter lot is tested), else halves |
| Label | "(smallest approved in precedents)" | "(smallest of 30 lots in Neville St, surveyed 22 Dec 2026)" plus "smaller than 2 of 30" |
| Same-street precedents | not shown | listed under the test (information only: they never change its result) |

Code changes: `PathwaySite` gains `lotFrontages`; `measured("frontage_each")` uses the tighter proposed lot when given; `pathwayInputs` reads `streetLots` (counted rows only) and `proposedLots` from `facts`. `judge.ts` is unchanged. The precedents table does **not** feed the pack's 193 m² / 5.73 m: numbers stay in the packs. If the table holds an approved lot smaller than the pack's figure, Admins see "The precedents table has a smaller approved lot than the Inner West pack" (a prompt to change the pack, which stays a code change with your approval).

**Flood:** a council flood certificate (or a recorded council map) that says affected or not overlays `land.flood` the way an applied s10.7 does today, so the CDC "Bushfire or flood land" check reads "Per the council flood certificate". That test stays a *check* (Unconfirmed), not a fail. I'm not adding a floodway / high-hazard exclusion to the state CDC pack: it needs the Codes SEPP clause extracted and checked first (see decisions).

`docs/benchmarks-pathways.json` doesn't change (no case has a survey or proposed lots); new cases are added for both, each needing your sign-off.

### Which sites would move

**None on deploy.** No engine request, request hash, `ENGINE_VERSION` or `LIST_VERSION` changes, and no site has the new keys. Staging (read-only, 22 Dec 2026): 6 sites, 3 in Inner West (10 Cary St, adopted; 74 Despointes St; 59 Neville St). Production wasn't read; the build's dry run lists every site's pathway tests and recommendation before and after (identical expected), staging then production.

What a saved survey would do, worked on 59 Neville St with Council's own street table (30 lots, 253–561 m², 5.6–13 m frontage) and the DP figures:

| Test | Before (precedents, equal halves) | After (survey, equal halves) | After (survey, proposed lots 278.6/5.801 and 272.7/5.731) |
| --- | --- | --- | --- |
| Lot area | 275.65 / 193 m² (+42.8%) | 275.65 / 253 m² (+9.0%) | 272.7 / 253 m² (+7.8%) |
| Lot frontage | 5.765 / 5.73 m (+0.6%) | 5.765 / 5.6 m (+2.9%) | 5.731 / 5.6 m (+2.3%) |
| Option state | unchanged | unchanged | unchanged |

Where a change does move a recommendation (e.g. a street whose smallest lot is well above 193 m²), saving refreshes the list block (`refreshResults`) and an adopted site shows `pathwayDrift`, as now. Nothing switches by itself.

## 3. Street lot survey

- **"Survey the street"** (editors; free NSW services): reads the site's street from the planning lookup, then the cadastre **property** boundaries within a strip along that street (default 250 m each way, capped at 80 properties), keeps those with a boundary on the same named road corridor, and works out area (MGA 56, never `Shape__Area`) and frontage (the shared boundary's length) with the P1 geometry code. Address points give the house numbers.
- Left out with a reason, and shown: the site itself, no frontage to this street (battle-axe), strata plans, frontage under 2 m (a splay). The person can tick any lot in or out with a reason, edit a figure (that row becomes "Entered by hand"), add a row, or **"Add the approved lots"** from a same-street precedent.
- **Review before saving**, as with documents: the table, "Your lots: 275.7 m² / 5.77 m, smaller than 2 of 30", and the lot-pattern tests and recommendation before and after. Save writes `facts.streetLots` only, then refreshes the results.
- **Proposed lots** sit under it: two rows (area, frontage), prefilled with the halves, with Confirmed. Saving them changes the tests the same way, shown first.
- Recorded fixtures for tests (`live:planning -- --record` gains one street); tests never call the services.

## 4. Precedents

- **`/precedents`** replaces the placeholder: list (address, DA, route, decided, lots, FSR, months), filters by council, street and route, and each row's linked sites. Add and edit for Admins and Analysts (as RLS allows), delete for Admins.
- **Prior to offer → "Precedents in the street"** (id `precedents`): this street's precedents, then "Add a precedent in this street" (prefilled street). Shown read-only to Viewers.

## 5. Flood and overland flow

The Prior to offer row (id `flood`) brings together:
1. the LEP flood planning map from the lookup ("Found on map" / "Not affected per map (confirm via s10.7)" / …, as now);
2. an applied s10.7 flood finding (C1, unchanged: it still sets the "Flood planning area" checklist item);
3. **council flood mapping and overland flow**: upload a council flood certificate (read and reviewed like an s10.7), or "Record the council's map" (affected or not, overland flow, hazard, flood planning level, date checked, link as a `SourceLink`).

Applying either offers the checklist item **Flood planning area** with a severity: floodway or high hazard → deal-breaker; low hazard or overland flow → allow for it (figures left blank are saved as "Needs review", as in C1); not affected → Clear. A person's existing Issue keeps its choice and figures; the finding is added to the note. Verdict, margin, max offer and recommended pathway before and after, above Apply. The row stays "To do" until (3) exists: the s10.7 alone doesn't settle council overland flow mapping. It's a Prior to offer row, not a To resolve item (so no counts move); C3's offer pack lists it as a condition while open. The Research page's document check for flood points to this row and shows its answer.

## 6. Paid calls and cost

- **Street survey, precedents, council map record:** no paid calls.
- **Reading a flood certificate:** the existing document reader under the spend cap (free token count, reserve the worst case, settle actual). A 2–4 page certificate costs about A$0.05–0.15, like the C1 certificate reads.
- **One live check** (`npm run live:document -- --confirm-spend --flood`): a made-up 3-page flood certificate, about A$0.10 at Opus 5.5. Only with your go-ahead.

## 7. Build order and tests

1. Migration on staging (after approval) → `db:types` → RLS and audit tests for `precedents` (forged roles, Viewer read, Analyst can't change another's row or delete).
2. Precedents: `src/lib/precedents/` (validate, street key, linked sites; pure, tested), seed script + `seed.json`, `/precedents` page, the Prior to offer section.
3. Street survey: `src/lib/planning/street-survey.ts` (pure, fixtures), the review and save in `save.ts`, `pathwayInputs` changes, evaluator tests and new pathway benchmark cases.
4. Flood: prompt and validation (`flood_certificate`), `flood` fact, review mapping to the checklist, `land.flood` overlay, the row and the council-map form.
5. Anchors (`anchors.test.tsx` fixtures for the new rows), page tests, docs (`data-model.md`, `CLAUDE.md`, changelog) on this branch.
6. Before/after dry run on staging and production (read-only), the live check with your go-ahead, preview.

## 8. Decisions for the owner

1. **Survey strip:** 250 m each way along the street (capped at 80 properties)? Council's Neville St table had 30 lots.
2. **Limit = the smallest counted lot** (today's rule), with left-out lots and "smaller than N of M" shown. The alternative is a lower percentile so one odd lot can't set the bar; I'd keep the smallest, as Council's tables argue that way.
3. **Precedents don't change the pack's 193 m² / 5.73 m** automatically; Admins get a prompt when the table disagrees.
4. **Who edits precedents:** Admins and the Analyst who entered it; Admins delete.
5. **Flood certificate authority = s10.7 rank** (council-issued).
6. **Floodway / high-hazard CDC exclusion:** leave the CDC flood test as a check for now and add the exclusion after the Codes SEPP clause is extracted, or add it now as VERIFY? I recommend later.
7. **Seed on production** with the migration, after staging.


## 9. Approved (22 Dec 2026): the owner's changes to the decisions

Decisions 1–7 as proposed, with these changes:

1. **Survey the same street only, both sides**, 250 m each way, at most 80 properties. A corner lot addressed on another street is listed but doesn't count ("Addressed on another street").
2. **Keep "smallest counted lot"**, but show the street's **median and lower quartile** (area and frontage) under each lot-pattern test, and mark the test **Unconfirmed (Marginal)** when only 1 or 2 surveyed lots are as small as the proposed lot or smaller ("relies on outliers", `RELIANCE_MAX` 2 in `street-pattern.ts`). **Strata and community parent lots, common property and battle-axe lots** are left out of the count automatically (frontage under 6 m with a much deeper lot); the person can leave any lot out with a reason.
5. **For flood, a council flood certificate outranks the s10.7** (authority `flood_certificate`, rank 5, used for flood only); otherwise the same as an s10.7. In a reading that holds both, and once a certificate is on file, the s10.7's flood finding is shown for information only.

Also: the migration went to staging only; the seed ran as a dry run on staging (9 rows, shown to the owner) and **isn't applied** until the owner approves the rows; the paid flood-certificate check needs the owner's go-ahead.

## 10. Built (22 Dec 2026)

- **Pure, tested:** `src/lib/precedents/` (`precedents.ts` street key, checks, labels; `seed.ts`; `pack-check.ts`, the Admin prompt read from the IW pack's `min`), `src/lib/planning/street-survey.ts` (cadastre strip query, exclusions, recorded fixtures `neville-street.json`, `marrickville-street.json`), `src/lib/pathways/street-pattern.ts` (quartiles, outliers), the evaluator's `pattern` basis on lot-pattern tests, `src/lib/sites/site-evidence.ts` (the three facts, flood severity and checklist entry, `floodLines`, `patternText`).
- **Database, tested against staging:** `src/lib/precedents/store.ts` (the user's RLS client), `src/lib/sites/evidence-run.ts` (survey, preview and save street lots, proposed lots, a council map record; version token, `guardedUpdate`, `refreshResults`). `tests/db/evidence.test.ts`.
- **Reading:** `flood_certificate` documents (prompt `c2b.1`), flood levels in m AHD, overland flow as its own topic; Apply writes `facts.flood`, refusing to replace a newer certificate with an older one.
- **Pages:** `/precedents` (log, add, change, delete, linked sites, the Admin prompt); Prior to offer sections Precedents in the street (`#precedents`), Street lot survey (`#street-lots`) with Proposed lots (`#proposed-lots`), and Flood and overland flow (`#flood`); the street's median and lower quartile under each lot-pattern test on the Research and Pathway pages.
- **Before and after on staging** (read-only, 22 Dec 2026, main against this branch, all 6 sites): every option's state, RLV, binding tests, ranking, and every site's verdict, margin, max offer and recommended pathway identical. The only difference is the new information-only `pattern` field on the lot-pattern tests of 59 Neville St and 74 Despointes St. Production wasn't read.

## 11. Seed and live check (22 Dec 2026, owner's approval)

- **Seed applied to staging** (9 inserted) with two changes: the FSR column is the **control applied** (achieved figures in the notes): 19 Holmesdale 0.9 (VERIFY, as noted), 59 Neville 0.8 (achieved 0.79 / 0.80), 58 Livingstone 0.8 (achieved 0.67 / 0.73), 22 Wellington, 36 Undercliffe and 68 Bayview 0.5 (Area 2 DA route). 21 Holmesdale and the two CDCs have no control in the notes, so none is entered. 36 Undercliffe's notes say "Torrens subdivision of an existing dual occupancy (not a new build)".
- **Live check** of the flood certificate reading: A$0.05, 8 of 8 facts, no personal details. Overland flow came back as "H5", which reads as high hazard (deal-breaker).
- **Owner's changes after the check:** 68 Bayview's FSR 0.5 stays, marked VERIFY in its notes (inferred from the Area 2 rule, not that consent; the staging row updated). Flood hazard by H category: H1–H2 → allow for it; H3–H4 → "Needs review" until a cost is given or deal-breaker is chosen (never allow-for-it by default); H5–H6 and floodway → deal-breaker.
