# Package D3: planning outputs, not inputs — plan (approved 27 Dec 2026)

Branch `package-d3-planning-outputs`. Approved 27 Dec 2026 with both recommendations and the owner's corrections in §9, which win where they differ from the plan. The predictions in §5 are replaced by the calculated results in §10.

## 1. Permissibility becomes an output

The evaluator already works this out per option (`permissionTest`), but the site keeps a separate typed answer and the two can disagree. One new function, `permissibilityOf`, replaces the dropdown. It answers for the adopted pathway, or a dual occupancy when none is adopted; the pathway table keeps the answer for every option.

Order, for R2:
1. **LEP Land Use Table**, from the rule pack.
   - Inner West: semi-detached permitted; dual occupancy prohibited.
   - Randwick: semi-detached and attached dual occupancy permitted; detached prohibited.
   - CB Area 2: dual occupancy permitted (from precedents); semi-detached not read.
   - CB Area 1: table not read.
2. **Housing SEPP s 166**: dual occupancies and semi-detached dwellings are permitted with consent in R2 statewide, on land Chapter 6 applies to (s 164 exclusions). Shown as "Permitted via Housing SEPP s 166" where the LEP prohibits it or hasn't been read. It gives permission only: council lot size, frontage and FSR still apply outside an LMR area (so 43 Prince Edward semi-detached stays No-go on its 460 m² lots).
3. **Applied s10.7**: confirms the LEP answer or shows Differs. Where the LEP prohibits the use and s 166 permits it, a certificate saying "prohibited" agrees with the LEP; it doesn't defeat s 166. Today Accept would write "Prohibited" and make the site a No-go.

Shown as: answer, status, clause, source and date. The dropdown goes from Quick and Site and planning; "Override…" needs a reason, shows "Differs" with both answers, and can be taken back.

Confirmed when the pack's rule is Confirmed, or s 166 applies and the mapped exclusions are read and clear. The unmapped exclusions stay listed as checks before an offer. A detached dual occupancy in Randwick stays Unconfirmed (standing rule).

**No rule pack:** in R2, s 166 answers "Permitted", **Unconfirmed**, because whole-council and flood exclusions aren't mapped for those councils. An s10.7 or a person settles it, or Accept, check later. Other zones and townhouses: the research answer, else Unconfirmed.

**Evidence for s 166.** `docs/state-rules-cdc-and-lmr.md` §1 (from the SEPP text the owner supplied, version from 9 Dec 2026) paraphrases it. The Department's pages agree on: R2 statewide, with consent, semi-detached included; heritage items only, not conservation areas; ANEF 25 or ANEC 20. They don't cite s 166 by number, and I haven't read its words. The Department also lists four whole-council exclusions our pack doesn't have: Bathurst, Blue Mountains, Hawkesbury, Wollondilly. D3 adds them.

**Gap found:** an unconfirmed permissibility doesn't hold the verdict at Marginal today. D3 sends it to the engine as "Check" until confirmed. None of the 10 sites is in that state.

## 2. Minimum lot size closed out

| Source | Result |
| --- | --- |
| Lot Size Map read by the lookup | Confirmed (since D1) |
| Pack clause: CB cl 4.1A, Randwick cl 4.1C | Confirmed, with clause; replaces the map's where the clause says so |
| Pack says land off the map has no minimum (Inner West cl 4.1) | "No minimum" written by the lookup, Confirmed |
| Applied s10.7 | confirms or differs, as now |
| Anything else (Inner West dual occupancy DA: LEP has none, DCP not researched; no pack) | "Not known": Accept, check later |

The last row needs a small engine option: a blank lot minimum accepted for later is sent as `undetermined`, so its test shows "Not known" and holds the verdict at Marginal. Absent unless used, so request hashes and benchmarks don't move. This is an exception to D1's "never a blank", for lot size minimums only.

### What a person still has to touch, by site

| Site | Now | After D3 |
| --- | --- | --- |
| **Production** 10 Cary Street | nothing open | nothing |
| 4 Morrow Street, Gerringong | nothing open | nothing. Its 600 m² is imported and no pack can check it |
| 43 Prince Edward Avenue | nothing open | nothing |
| 6 Brook Street | nothing open | nothing |
| **Staging** 10 Cary Street | nothing open | nothing |
| 4 Morrow Street | subdivision lot 425 m², unconfirmed | look up; accept or reject the map's figure (production's lookup read 450) |
| 43 Prince Edward Avenue | Lot Size Map 460 m², unconfirmed | look up (confirms it) |
| 74 Despointes Street | lot size and subdivision lot both blank | look up (fills "No minimum" for subdivision); lot size: Accept, check later |
| 59 Neville Street | nothing open | nothing |
| 6 Brook Street | subdivision lot and Lot Size Map 275 m², unconfirmed | look up (confirms both) |

## 3. Pathway changes explained

- "Recommendation changed because …" names the inputs, then the RLV gap between the two options before and now. Example (made-up figures): "because the frontage changed from 15.2 to 14.6 m. Semi-detached is now $110,000 ahead; it was $60,000 behind."
- **How the cause is found:** each recorded recommendation keeps the inputs it used. On a change, each changed input is tried alone against them. Those that flip it alone are named; if none does, they're named together. A rule pack or app update is named when no input explains it.
- Inputs covered: site area, frontage, width, lots, street survey, each control, zone, hazards, LMR, price and its floor area, costs, programme, target margin.
- **Too close to call:** nothing is recorded or flagged while the last recorded recommendation is within 2% of the best. The comparison is always with that record, so slow drift past 2% is still caught.
- The adopted pathway never changes by itself. For an adopted site the flag stays the To resolve item it is today, with the reason. Without an adoption it's information only.
- History: the last 10 changes, on the Pathway step. Recorded on a save, lookup, or when someone who can edit opens the site; Viewers don't see it.
- Existing sites start with a first record and no reason: earlier inputs weren't kept.

## 4. Migration

`20261227180000_d3_pathway_history`: one new table, `pathway_history`, hidden from Viewers, add-only, deleted with its site. Staging dry run (27 Dec 2026): this migration only. Not applied anywhere.

Permissibility needs none (reason and the certificate's answer go in `field_meta.permissibility`).

## 5. Existing sites

Read 27 Dec 2026, read-only. Nothing changes on release: a stored answer is replaced only by the next lookup, adoption, applied certificate or override. Until then a blank says what the rules give.

| Site | Permissibility now | Rules give | Verdict and margin now |
| --- | --- | --- | --- |
| **Production** 10 Cary (dual occ, CDC adopted) | Permitted | Permitted via s 166 | No-go, 1.7% |
| 4 Morrow | Permitted (by hand) | Permitted via s 166, unconfirmed: the typed answer stands | Marginal, 21.2% |
| 43 Prince Edward | Permitted | Permitted, LEP | Marginal, 19.5% |
| 6 Brook | Permitted | Permitted, LEP | Marginal, 43.7% |
| **Staging** 10 Cary (semi adopted) | Check | Permitted, LEP | No-go, 11.5% |
| 4 Morrow | Permitted (by hand) | as production | Marginal, 21.2% |
| 43 Prince Edward | Permitted | Permitted, LEP | Marginal, 19.5% |
| 74 Despointes | Check | Permitted via s 166 | none: no price |
| 59 Neville | Permitted, pack | the same | Marginal, 34.8% |
| 6 Brook | Check | Permitted, LEP | Marginal, 37.6% |

- **Production:** all four answers agree with the rules, so verdicts, margins, RLVs and request hashes stay as they are.
- **Staging:** three "Check" answers become "Permitted" at the next lookup. That changes those sites' requests, not their margins or RLVs. 6 Brook's verdict could rise once its other values are confirmed.
- Recommendations don't move. The build repeats this report with calculated results before release.

`LIST_VERSION` 5 → 6: "—" on the Sites list until a site is next opened or saved. No `ENGINE_VERSION` bump, recalculation or backfill.

## 6. Paid calls

None to build or test. Without a pack, the normal research run already looks for the land use table: settled runs have cost A$1.24 to A$3.40 each (A$12 reserved). It can't open the legislation site, so it relies on council pages and may not find the table. No separate land use call: s 166 answers R2, and D5 will read the LEP itself.

## 7. Order and tests

1. Permissibility. 2. Lot sizes. 3. History (after the staging push). 4. Before/after report, docs, preview.

Tests: every pack × pathway × form; s 166 exclusions; certificate agrees, differs, and "prohibited" beside s 166; override and take back; unconfirmed permissibility gives Marginal; `undetermined`; one cause, joint causes, pack update, within 2%, slow drift; RLS on the new table; pinned hashes and all benchmarks unchanged; gate links and anchors for the new items.

## 8. Decisions for the owner

1. Push the migration to staging.
2. No-pack R2 sites: "Permitted via s 166", Unconfirmed (recommended), or left as not known.
3. "Accept, check later" on a blank lot size minimum, holding the verdict at Marginal (recommended).
4. Paste ss 164 and 166 of the Housing SEPP, so the app quotes the wording. Doesn't hold up the build.

**From 1 Feb 2027** the state packs are due for a recheck, so s 166 answers become Unconfirmed until that's done.

## 9. Owner's corrections (27 Dec 2026), from the Chapter 6 text

`docs/research/housing-sepp-ch6-extract.md` (version from 16 Dec 2026).
1. s 166 applies only on land Chapter 6 applies to. Check every s 164 exclusion the lookup can; if one applies, use the LEP's Land Use Table; if some can't be checked, "Permitted via s 166 – Unconfirmed (exclusions not all checked)" and list them. Heritage conservation areas aren't excluded.
2. R2 with no pack: the same, Unconfirmed.
3. s 168 is for dual occupancies only. **Checked:** the pack and evaluator have no low and mid-rise route for semi-detached.
4. s 169 is for a dual occupancy's Torrens subdivision in an LMR area, for consents from 28 Feb 2025. **Checked:** only the Torrens dual occupancy's LMR route has it. A battle-axe test was missing and is added.
5. Schedule 11 light rail. **Partly answered:** the list of 99 stations has five light rail stations (Lilyfield, Kensington, Kingsford Juniors, Randwick, UNSW Anzac Parade). The extract doesn't include Schedule 11, so whether those are all of them can't be confirmed. Distances use one point per station with a 300 m allowance for entrances and platforms.
6. Accept, check later on a blank minimum lot size.

## 10. Calculated before and after (27 Dec 2026, read-only)

Current code against the same data, all 10 sites. **No verdict, margin, RLV, floor area, ranking or To resolve count moves.** What does:
- **10 Cary Street** (production and staging): the low and mid-rise dual occupancy goes from Go to Marginal, because the s 164 land isn't all checked.
- **10 Cary, 74 Despointes and 59 Neville Streets:** dual occupancy's permission goes from Pass to Unconfirmed (via s 166). The options were already Marginal or No-go.
- **43 Prince Edward Avenue:** semi-detached's permission, the same; still No-go on its lot size.
- No exclusion was found on any site. Six of the maps weren't in the stored lookups, so looking up again reads them; pipelines and Schedule 12 stay open.

`docs/benchmarks-pathways.json` is unchanged. Its cases run as if a person had checked the s 164 land; without that, only the Randwick case's `dual_occ_torrens:LMR` differs from its pin (Go → Marginal, `excluded_land` Pass → Unconfirmed).

## 11. Preview feedback (27 Dec 2026)

The owner's five points and what they changed on existing sites are in `docs/changelog.md` under Package D3. `LIST_VERSION` is now 7.
