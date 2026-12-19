# Spec: site lookup, council rule packs and pathway recommendation (12 Dec 2026)

> **Updated 14 Dec 2026 (P3):** the evaluator is built (`src/lib/pathways/`). Where it differs from §4 below: a pass by under 5% on confirmed values is a pass; the Inner West lot pattern is No-go when lots are more than 10% below the smallest approved precedent, unless a street lot survey says otherwise; unconfirmed inputs make 76 Minnamorra and 44 Bayview "Marginal", not "Go". `docs/benchmarks-pathways.json` holds the approved results.

> **Updated 14 Dec 2026 (P2):** Inner West is one pack, `IW`, with rules chosen by FSR Map and Lot Size Map area, not former council. Its FSR and lot rules come from `research/iwlep-2022-extract.md`, which replaces the Inner West FSR scale below. The packs in `src/lib/rules/packs/` are the source of truth for values.

Purpose: the tool researches a site, works out which council rules apply, tests every development pathway **and approval route** against them and recommends one, with the reason in one line. This is how "Semi-detached at Marrickville", "Dual occupancy DA at 43 Prince Edward" and "Dual occupancy CDC at 76 Minnamorra" get decided automatically, not by memory.

Builds on: `ux-principles-and-stages.md` (stages, status words, To resolve inbox), `semi-detached-pathway-and-website-rename.md`, `contributions-inner-west.md`, `council-canterbury-bankstown.md`, `state-rules-cdc-and-lmr.md`, `precedents/*.md`.

**Reconciliation with the existing app (rev 2):** this spec describes the target behaviour, not a second system. In the build:
- "Site lookup" (§1) = **extensions to the existing 5a lookup**, using its sources, statuses and research runs.
- Per-test results (§4) map onto the **existing standards tests and Go / Marginal / No-go verdict**: Pass → pass; Marginal → Marginal; Needs variation → "variation sought"; Fail → No-go. Option-level verdicts stay Go / Marginal / No-go.
- Precedent benchmarks feed the **existing pinned benchmarks**.
- The recommendation (§5) drives the **existing pathway switch and stage gates** (Package A) through the existing To resolve items.
- The build prompt is in `handover-pathway-engine-build.md`.

## The five parts
1. **Site lookup** – pulls the planning facts automatically.
2. **Jurisdiction resolver** – which council, which LEP, which sub-area.
3. **Council rule pack** – the researched rules for that sub-area, stored as data with sources.
4. **Pathway evaluator** – runs every pathway × route's tests and computes yield.
5. **Recommendation** – ranks the options that pass and explains the choice.

---

## 1. Site lookup (Quick screen, automatic)
| Field | Source | Status on arrival |
|---|---|---|
| propId | Planning Portal address API `ePlanningApi/address?a=` | – |
| Zone, height, Lot Size Map, FSR (if mapped), **Local Provisions / Clause Application Map area**, heritage, flood, acid sulfate, ANEF | `ePlanningApi/layerintersect?type=property&id=<propId>&layers=epi` | Confirmed (from the LEP maps) |
| Lot/DP | `ePlanningApi/lot?propId=` | Confirmed |
| Site area | NSW Cadastre layer 9 geometry, `outSR=28356`, polygon area computed in code. **Never use `shape_Area`** (Web Mercator, ~45% too high in Sydney) | Unconfirmed (cadastre, not survey) |
| Frontage | Boundary segment(s) adjoining a road (cadastre geometry + road layer) | Unconfirmed – the user confirms which side is the street |
| **Width at the building line** | Derived from the geometry at the front setback (CDC test is measured here; the CB DCP measures at the street boundary) | Unconfirmed |
| **Rear lane / secondary road access** | Road layer adjacency on other boundaries. Don't infer a corner from an odd segment | Unconfirmed (drops the CDC width test from 15 m to 12 m) |
| **CDC exclusions** (heritage, HCA, ASS 1–2, ANEF 25+, flood control lot, bushfire, battle-axe, registered easement) | Layers above + title/88B at stage 3 | Mixed; easement is Couldn't check until the title is uploaded |
| LMR area (Housing SEPP low and mid-rise) | Production Town Centres layer (`mapprod3.environment.nsw.gov.au/.../Planning/SEPP_Housing_2021/MapServer/6`) + Sch 11 station entrances → straight-line screen | > 800 m: Outside (Confirmed). ≤ 800 m: Couldn't check → walking distance or user's LMR viewer result |

Rules:
- A field the API doesn't return is a **status**, not a blank. Example: no FSR layer → "Not mapped – see rule pack". No layer response at all → "Couldn't check".
- Later sources override earlier ones, by authority: cadastre < user entry < deposited plan / survey < **s10.7 certificate** (stage 3). If values differ, the status becomes "Differs" and goes to To resolve.

## 2. Jurisdiction resolver
Output: `{lga, lep, sub_area}`, which picks the rule pack.
| LGA | Sub-area key | How it's determined |
|---|---|---|
| Canterbury-Bankstown | `CB-Area1` / `CB-Area2` | Local Provisions layer: Class "Area 1" / "Area 2". **Confirmed working** (43 Prince Edward Ave = Area 2) |
| Inner West | `IW-Marrickville` / `IW-Leichhardt` / `IW-Ashfield` | Former LGA. VERIFY which IWLEP 2022 map layer or attribute identifies it. Until then: suburb list + user confirm |
| Any other council | `UNSUPPORTED` | The tool still shows the raw controls, but says "No rule pack – pathway not assessed" and lists the research checklist (section 6) |

The **state rules** are shared rule packs (`STATE-LRHDC` for the CDC code, `STATE-LMR` for the Housing SEPP) that every council pack can reference. Their lot-size tests point back to the council pack's LEP values. See `state-rules-cdc-and-lmr.md`.

## 3. Council rule pack (data, not code)
One file per sub-area, versioned. Every rule carries a **source**, a **date checked** and a **status** (Confirmed / VERIFY). The tool shows VERIFY rules as "Unconfirmed" and never hides them. Tests carry a `kind`: `standard` (LEP/SEPP development standard: cl 4.6 possible on a DA, **none on a CDC**) or `dcp` (merit, can be argued).

Example (abridged):
```yaml
id: CB-Area2
lga: Canterbury-Bankstown
lep: CBLEP 2023
dcp: CB DCP 2023 Ch 5.2 (Amendment 11, Mar 2026)
checked: 2026-12-12
pathways:
  dual_occ_torrens:
    routes:
      DA:
        tests:
          - {id: parent_lot_min, value: 600, unit: m2, kind: standard, clause: "LEP 4.1A", status: Confirmed}
          - {id: subdiv_lot_min, value: 300, unit: m2, kind: standard, clause: "LEP 4.1A(5)", overrides: ["4.1"], status: Confirmed}
          - {id: frontage_min, value: 15, unit: m, measured_at: street_boundary, kind: dcp, clause: "DCP 5.2 s3.1 C2", status: Confirmed}
          - {id: frontage_per_dwelling, value: 7.5, unit: m, kind: dcp, clause: "DCP 5.2 s3.1 C3", status: Confirmed}
        fsr: {type: fixed, value: 0.5, basis: whole_site, clause: "LEP 4.4(2B)(c)", status: Confirmed}
        time_months: [4, 7]
      CDC:
        ref: STATE-LRHDC
        lot_min_from: parent_lot_min      # 600 in Area 2 (greater of 400 and this)
        subdiv_lot_min_from: subdiv_lot_min   # 300 (Codes SEPP cl 6.4; evidence: 44 Bayview CD-730/2025)
        two_step: true                    # build CDC → OC → subdivision CDC
        time_months: [1, 2]
  semi_detached_torrens:
    routes:
      DA:
        tests:
          - {id: lot_min, source: lot_size_map, per: each_lot, kind: standard, clause: "LEP 4.1", status: Confirmed}
        fsr: {type: table, basis: per_lot, clause: "LEP 4.4(2B)(b)",
              bands: [{lt: 200, fsr: 0.65}, {lt: 600, fsr: 0.55}, {gte: 600, fsr: 0.5}]}
  dual_occ_lmr:
    enabled: if_lmr_area
    routes: {DA: {ref: STATE-LMR}}
contributions:
  s711_per_additional_dwelling: {value: 20000, status: Confirmed, note: "68 Bayview 2022 = $20k cap; Council IPART statement"}
  hpc_per_additional_dwelling: {value: 13000, status: VERIFY}
flags: [aircraft_noise_cl6_7, flood, classified_road]
precedents: [earlwood-cb-area2]
```
```yaml
id: STATE-LRHDC     # Codes SEPP Part 3B (current 4 Dec 2026) – Confirmed
permitted_if: dual_occ_permissible     # R2 everywhere via Housing SEPP s 166, subject to its exclusions
tests:
  - {id: parent_lot_min, value: "max(400, council parent_lot_min)", note: "Housing SEPP LMR 450 m² expressly ignored (cl 3B.8(1)(b))"}
  - {id: width_at_building_line, value: 15, alt_if_parking_only_from_lane_or_secondary_road: 12}
  - {id: exclusions, any_of: [heritage_item, hca, acid_sulfate_1_2, anef_25, battle_axe, registered_easement_under_building, landslide_risk, public_purpose_reservation, contaminated, unsewered]}
height_max: 8.5
storeys_max: 2
gfa: {formula: "0.25 * lot + 300", applies: [400, 2000], above: 800, definition: codes_sepp_gfa_one_car_space_18m2_excluded}
landscaped_min: "0.5 * lot - 100"
parking_min_per_dwelling: 1
torrens: {only_if_built_under_cdc: true, each_lot_min: council_subdiv_lot_min, fallback: 200, min_width: 6, after_occupation_certificate: true}
```
```yaml
id: STATE-LMR       # Housing SEPP ss 163, 168, 169 (current 9 Dec 2026) – Confirmed
applies_if: lmr_area   # ≤ 800 m walk to a Sch 11 station entrance or mapped Town Centre; not excluded land (s 164)
tests:
  - {id: lot_min, value: 450, kind: non_refusal}
  - {id: width_front_building_line, value: 12, kind: non_refusal}
fsr: {type: fixed, value: 0.65, basis: whole_site}
height_max: 9.5
parking_min_per_dwelling: 1
torrens: {each_lot_min: 225, min_width: 6, not_battle_axe: true, applies_to: "consents/DAs from 28 Feb 2025"}
```
The IW-Marrickville pack: semi-detached Torrens with no LEP lot minimum. The test is consistency with the street's lot pattern, using the precedents' approved range (193–279 m², frontages ≥ 5.7 m). FSR uses the per-lot sliding scale. Contributions: $20k s7.11 + ~$13k HPC per additional dwelling. LMR may apply near Marrickville / Dulwich Hill stations. CDC: excluded in heritage conservation areas – check per site.

## 4. Pathway evaluator
Every enabled pathway × route is run, every time (never just the default):
- **Pathways:** single dwelling KDR (the baseline, always shown), dual occ – no subdivision, dual occ + Torrens, semi-detached Torrens, plus townhouses later.
- **Routes:** LEP DA, LMR DA (only in an LMR area), CDC.
- **Each test** returns one of four results (mapped to the existing verdict vocabulary):
  - **Pass:** margin ≥ 5%.
  - **Marginal:** passes by under 5%, or relies on an Unconfirmed input (e.g. cadastre area or width) → To resolve: "Survey needed".
  - **Needs variation** (= existing "variation sought"): DA only. A `standard` test failed by ≤ 10% → cl 4.6; a `dcp` test failed → merit argument. Both add approval risk and time.
  - **Fail** (= No-go): a `standard` test failed by over 10%, **any test failed on a CDC route** (no variations on complying development), or a non-numeric rule failed (not permitted, excluded land).
  - For tests without a numeric standard (Inner West lot pattern), the result is Pass or Marginal based on the precedents' range in the street, and the source is the precedent.
- **Yield:** GFA = the FSR or GFA rule of that route on its basis (whole site, per lot, or the CDC formula), then capped by height and storeys. Saleable area is assumed from GFA (a rule-pack factor).
- **Cost and time adjustments:** contributions per pathway (payable on DA and CDC); a Torrens cost pack (separate services, s73, subdivision certificate); approval time per route; a cl 4.6 / panel allowance; for **two-step CDCs**, the Torrens lots aren't sellable until the OC + subdivision CDC + registration, so the sales timing and finance period shift.
- **Output per option:** verdict, the binding constraint ("limited by width 14.0 m < 15 m CDC"), GFA per dwelling, route, time, then the quick feaso result (profit, margin, RLV).

**P3 requirement (owner, 14 Dec 2026):** the evaluator decides the best pathway from all the tests (permissibility, lot size, frontage, FSR and the rest) plus RLV, never from FSR alone. It replaces P2's "higher yield, pending pathway check (P3)" flag.

## 5. Recommendation

**P4 requirements (owner, 14 Dec 2026; built 19 Dec 2026, see the changelog for what was decided):**
- Show the recommendation as a one-line note right at the FSR / pathway section of Site & planning, and on the overview. Never at the bottom of a page.
- One-click adopt beside it. Adopting a pathway makes the feasibility use that pathway's FSR (semi-detached: per lot). Nothing changes until it's adopted.
1. Drop the options that are No-go.
2. Rank the rest by **RLV at target margin** (the max offer), so the option that supports the highest price wins. Faster approval feeds in through holding costs, not as a separate bonus.
3. Apply a risk penalty: variation sought → ranked below any clean option within 10% RLV; Marginal → keeps its rank but gets a To resolve item.
4. **Near misses:** if an option fails on an Unconfirmed input by a small amount (e.g. CDC width 14.0 vs 15 m from cadastre), show it as "Could unlock" with what must be confirmed and the RLV it would add.
5. If no rule pack covers the site → no recommendation, just "Research needed".

Display (one line, in the existing pathway switch):
> **Recommended: Dual occupancy + Torrens (DA)** – CDC not available: width ≈ 14.0 m < 15 m. Could unlock +144 m² if a survey shows ≥ 15 m. ⓘ

Expanded row: the test table for each option with margins and sources, plus the side-by-side comparison already in the mock-ups. The user can override with a reason; the override is recorded and the recommendation stays visible.

## 6. Research workflow – adding a council or sub-area
Done once per sub-area. The output is a rule pack + a findings doc (the format of `council-canterbury-bankstown.md`).
1. Confirm the LEP and how sub-areas are identified (which map layer / attribute).
2. LEP clauses: 4.1 lot size map, dual occ lot rules (4.1A or equivalent), any small-lot / semi / attached tables (4.1B), 4.3 height + wall height, 4.4 FSR incl. **what happens to land not on the FSR map**, 4.6 limits, local provisions (flood, aircraft noise).
3. DCP: dual occ and semi chapters – frontage (and where it's measured), setbacks, POS, parking, storeys, wall height, depth, subdivision test.
4. State overlays: Housing SEPP LMR (in or out); Low Rise Housing Diversity Code – which LEP lot minimums the code picks up, exclusions (HCAs), and whether CDCs are actually being issued locally (search the council tracker for "CD-" dual occupancy).
5. Contributions: local plan rates, cap, indexation, s7.12 levy; HPC.
6. **Precedents:** at least 3 approved applications per pathway and route in the sub-area (SEE + assessment report + consent, or the CDC). Each precedent confirms or corrects the rules and gives benchmarks (lot sizes approved, FSR / GFA achieved, contributions charged, approval time).
7. Worked example on a real site; check the tool's output matches.
8. Mark each rule Confirmed (from the instrument or ≥ 2 precedents) or VERIFY.

## 7. Worked examples (test cases for the build)
| Site | Sub-area | Semi-detached Torrens (DA) | Dual occ + Torrens (LEP DA) | Dual occ + Torrens (CDC) | Recommended |
|---|---|---|---|---|---|
| 59 Neville St, Marrickville (551 m², 11.5 m) | IW-Marrickville | Go: 2 × ~275 m² within the street pattern, 0.8:1 per lot → ~436 m² | Lower yield (whole-site FSR) | Check HCA / LEP | **Semi-detached DA** (approved DA/2025/0378) |
| 43 Prince Edward Ave, Earlwood (~624 m², ~14.0 m, mid-block, outside LMR) | CB-Area2 | **No-go:** 2 × 312 m² vs 460 m² (−32%) | LEP lot tests Marginal (+4%); DCP 3.1 C2/C3 variation sought (14.0 vs 15 m; 7.0 vs 7.5 m). 0.5:1 → ~312 m² | **No-go:** width ~14 m < 15 m (would give ~456 m²) → Could unlock | **Dual occ LEP DA** |
| 76 Minnamorra Ave, Earlwood (~677 m², ~17.4 m) | CB-Area2 | No-go (lots < 460 m²) | Go. 0.5:1 → ~339 m² | Go. 25% × 677 + 300 → ~469 m² | **Dual occ CDC** (CD-1106/2024 issued) |
| 44 Bayview Ave, Earlwood (~848 m²) | CB-Area2 | No-go (~397 m² lot < 460) | Go. ~424 m² | Go. ~512 m²; lots ~397/451 ≥ 300 | **Dual occ CDC** (CD-730/2025 subdivision issued) |
