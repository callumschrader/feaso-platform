# Handover prompt – extend the site lookup and add the pathway engine (12 Dec 2026, rev 2)

Rev 2 changes (after review by the coding chat): docs are read from the repo's `docs/` folder; NSW Valuer General removed as a data source until the PSI licence is in place; the existing 5a lookup is extended, not rebuilt; the engine is reconciled with the existing verdicts, standards tests, benchmarks, pathway switch and stage gates.

Paste the block below into the coding chat after copying this bundle into `docs/`.

```
We're adding the pathway engine to JACulator, building on what already exists. The research is in the repo's docs/ folder. Read these first, in this order, and treat them as the spec:

1. docs/pathway-engine-and-council-rule-packs.md – architecture (site lookup → jurisdiction → rule packs → evaluator → recommendation)
2. docs/state-rules-cdc-and-lmr.md – shared state rule packs STATE-LRHDC (CDC) and STATE-LMR (Housing SEPP), confirmed from current legislation
3. docs/council-canterbury-bankstown.md – CB-Area1 / CB-Area2 rules, DCP 2023 Ch 5.2 controls, contributions, worked example
4. docs/precedents/earlwood-cb-area2.md – Earlwood DA and CDC precedents
5. The existing docs already in docs/ (UX principles and stages, semi-detached rename, Inner West contributions, Marrickville/Petersham precedents)

STEP 0 – Audit and reconcile (reply before writing any code)
Map the spec onto what already exists, so there is ONE system, not two:
- 5a site lookup: its sources, statuses and research runs. The spec's site-lookup fields (Clause Application Map area, cadastre area/boundaries, road frontages, LMR screen) should be added to 5a, using its existing source/status/research-run model. Don't create a second lookup.
- Existing standards tests and the Go / Marginal / No-go verdict, including "variation sought". Propose how the spec's per-test results map onto them. My suggested mapping, unless you see a better one:
    Pass → existing pass state
    Marginal (passes by < 5% or relies on an Unconfirmed input) → Marginal
    Needs variation (DA only: development standard failed by ≤ 10% → cl 4.6; DCP control failed → merit) → "variation sought"
    Fail (standard failed by > 10%, any CDC test failed, not permitted, excluded land) → No-go
  and the option-level verdict stays Go / Marginal / No-go.
- Pinned benchmarks: precedent benchmarks (approval times, contributions charged, lot sizes and FSR achieved) should feed or extend these, not duplicate them.
- Package A's pathway switch and stage gates: the engine should drive the pathway switch (ranked options with a recommended one) and feed the gates through the existing To resolve items. Don't add a parallel switch or gate.
Reply with: (a) the mapping above, confirmed or corrected; (b) what you'll extend vs add, file by file; (c) the data model for rule packs; (d) anything in the docs that conflicts with the code or is unclear. Wait for my OK.

PHASE 1 – Extend the 5a lookup
- Add: Clause Application Map ("Local Provisions") class from layerintersect (layers=epi); site geometry from NSW Cadastre layer 9 with outSR=28356, area and boundary lengths computed locally (never shape_Area – Web Mercator, ~45% too high); which boundaries adjoin a road (mid-block / corner / lane – don't infer a corner from an odd segment).
- Extend the existing LMR indicator: production layer mapprod3.environment.nsw.gov.au/arcgis/rest/services/Planning/SEPP_Housing_2021/MapServer/6 (Town Centres) + Schedule 11 station entrances. Straight line > 800 m → Outside (Confirmed); ≤ 800 m → "Couldn't check – walking distance needed", with the user's LMR viewer result recorded as Confirmed and dated.
- Authority order for conflicting values: cadastre < user entry < DP/survey < s10.7 certificate; a conflict sets "Differs".

PHASE 2 – Rule packs as versioned data files (YAML or JSON), e.g. rule_packs/
- STATE-LRHDC, STATE-LMR, CB-Area2, CB-Area1 (partial: LEP only; DCP Ch 5.1 not yet researched), IW-Marrickville (from the existing Inner West docs and whatever rules the code already holds – move them into the pack rather than keeping two copies).
- Each rule: value, unit, kind (standard = LEP/SEPP development standard; dcp = merit), clause, source, date checked, status (Confirmed / VERIFY). VERIFY rules show as Unconfirmed, never hidden.
- Jurisdiction resolver: CB uses the Local Provisions class (Area 1 / Area 2); IW uses a suburb list + user confirmation for now.

PHASE 3 – Evaluator (pathway × route), using the existing standards tests where they exist
- Pathways: single dwelling KDR (baseline), dual occ no subdivision, dual occ + Torrens, semi-detached Torrens (townhouses later). Routes: LEP DA, LMR DA (only if in an LMR area), CDC.
- GFA by route: LEP FSR (whole site or per lot), LMR 0.65:1, CDC 25% of parent lot + 300 m² (lots 400–2,000 m²); cap by a simple envelope check (height, storeys, setbacks).
- CDC specifics: parent lot ≥ max(400 m², LEP dual occ minimum) – ignore the LMR 450 m²; width 15 m at the building line (12 m only with parking solely off a secondary road or lane); exclusions (heritage item, HCA, acid sulfate 1–2, ANEF 25+, battle-axe, building over a registered easement, landslide-risk land); Torrens subdivision only after the OC, lots ≥ 6 m wide and ≥ the council dual occ subdivision minimum; model as two steps for timing.
- Output per option: verdict, binding constraint, GFA per dwelling, route, approval time range, contributions; passing options go to the existing quick feaso.

PHASE 4 – Recommendation, through the existing pathway switch and gates
- Rank passing options by RLV at target margin; an option with a variation sought ranks below a clean option within 10% RLV; Marginal keeps its rank + a To resolve item.
- "Could unlock": an option that fails on an Unconfirmed input by a small margin (e.g. width from cadastre) shows what to confirm and the RLV it would add.
- One-line recommendation with an ⓘ expansion (test table with margins and sources) in the existing pathway switch. User override needs a reason; the recommendation stays visible.
- Marginal, Unconfirmed, VERIFY, Could unlock and Couldn't check items go to the existing To resolve inbox and stage gates.

ACCEPTANCE TESTS (automated)
1. 43 Prince Edward Ave, Earlwood (Lot 15 DP 13843): Area 2, no FSR on map → cl 4.4(2B); area ≈ 624 m²; frontage ≈ 14.0 m; mid-block; LMR outside (user-confirmed). Expect: semi-detached No-go (lots < 460 m²); CDC No-go (width < 15 m) shown as Could unlock (+~144 m²) pending survey; LEP DA dual occ + Torrens = Recommended, GFA ~312 m², LEP lot tests Marginal (+4%), DCP 3.1 C2/C3 variation sought (14.0 vs 15 m; 7.0 vs 7.5 m).
2. 76 Minnamorra Ave, Earlwood (~677 m², ~17.4 m): CDC Go, GFA ~469 m² → Recommended over LEP DA (~339 m²).
3. 44 Bayview Ave, Earlwood (~848 m² parent): CDC Go, GFA ~512 m²; Torrens lots ~397/451 m² ≥ 300 m².
4. 59 Neville St, Marrickville (551 m², 11.5 m): IW-Marrickville semi-detached Torrens Go (2 × ~275 m², 0.8:1 per lot → ~436 m²) → Recommended.
Plus: existing tests must still pass; where an existing verdict changes for a site, list it and why.

CONSTRAINTS
- Data sources: NSW Planning Portal API, NSW Planning GIS (mapprod3), NSW Spatial cadastre. NOT the NSW Valuer General data – it is non-commercial only until the PSI licence is in place. Keep within the ~$300/month running budget.
- "Duplex" stays an internal identifier only; display names follow the semi-detached rename doc.
- Council numbers belong in rule pack files, not code, so new councils are data, not code.
- If anything is ambiguous, ask rather than guess, and list assumptions in the PR description.
```
