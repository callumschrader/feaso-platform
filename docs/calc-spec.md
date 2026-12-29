# Feasibility Platform — Calculation Specification (v1)

The engine is a pure TypeScript module: inputs in, results out, with no UI and no database.

- **Exact replication.** Version 1 must reproduce the current tool exactly. `reference-engine.js` holds the current functions verbatim, and `benchmarks.json` holds the expected results.
- **Improvements stay switched off.** Each improvement listed in section 9 sits behind an option. With every option at its default, the results must equal the benchmark.

Units: AUD, m², months. Money is ex-GST unless stated. Percentages are stored as numbers (e.g. 2 = 2%).

**Implementation:** `src/lib/engine/` (Phase 4). Section 12 records the decisions made where this spec and the reference differed or were silent.

## 1. Inputs (scenario.inputs)

| Key | Meaning | Default |
| --- | --- | --- |
| purchase | Purchase price | — |
| dutyOverride | Transfer duty override (0 = calculate) | 0 |
| purchLegal | Purchase legals | 3,500 |
| dd | Due diligence | 6,000 |
| architect, engineers, surveyor, reports, approval, contrib, services, subdiv | Soft costs ($ each) | 60,000 / 25,000 / 6,000 / 15,000 / 25,000 / 20,000 / 30,000 / 30,000 |
| demo | Demolition incl. asbestos | 45,000 |
| buildRate | $/m² GFA, trade cost | from product |
| gfaEach | GFA per dwelling (m²) | from product, capped at FSR |
| dwellings | Number of dwellings | 2 for duplex; ≥3 for townhouses |
| external | External works | 80,000 |
| extras | Pools and extras | 0 |
| prelims | Site preliminaries % (own company builds, so no builder margin) | 6 |
| hbcf | Home warranty % | 1.2 |
| lsl | Long service levy % (applied only when buildNet ≥ 250,000) | 0.25 |
| cont | Contingency % | 7.5 |
| rates, landTax, insur | Holding $/yr | 4,500 / 12,000 / 6,000 |
| mApprove, mBuild, mSell | Programme months | 3 / 10 / 2 |
| lvr | Debt share of pre-finance costs % | 70 |
| rate | Interest % p.a. | 8.5 |
| estab | Establishment + line fees % of debt | 1.0 |
| target | Target margin on cost % | 20 |
| priceOverride | Sale price per dwelling (0 = median of comps) | 0 |
| agentPct | Agent commission % | 2 |
| marketing | Marketing $ | 25,000 |
| saleLegal | Sale legals per dwelling | 3,500 |
| scenario | 'Sell all' or 'Sell all but one, keep one' | Sell all |
| comps | Sales evidence `[{p, adj, g, b, ...}]` | [] |

**v1 duplex compatibility.** In the current tool, `dwellings` is fixed at 2 and the exit is 'Sell both' or 'Sell one, keep one'. Keep those labels for duplex.

## 2. Transfer duty (NSW general rates from 1 July 2026)

Duty is the base for the bracket the value falls in, plus the rate on the amount over the bracket's threshold. The minimum duty is $20.

| Over | Base | Rate on excess |
| --- | --- | --- |
| 0 | 0 | 1.25% |
| 18,000 | 225 | 1.50% |
| 38,000 | 525 | 1.75% |
| 103,000 | 1,662 | 3.50% |
| 387,000 | 11,602 | 4.50% |
| 1,290,000 | 52,237 | 5.50% |
| 3,870,000 | 194,137 | 7.00% (premium) |

- Store the table by financial year (`dutyTable`), so next year's indexation is a data change, not a code change. Tables live in `src/lib/engine/core/duty-tables.ts`, keyed by id (`NSW-2026-27`). The id comes from the org setting `dutyTable`; an unknown id is an input error.
- A value exactly on a threshold uses the lower bracket, as the current tool does. So $103,000 gives $1,662.50 (525 + 65,000 × 1.75%), not the table's $1,662. Every other threshold gives the same figure either way. Duty is not rounded up per $100.
- Foreign purchaser surcharge: not included in v1.

## 3. Sales evidence statistics
- For each comp with `p > 0`: adjusted price = `p × (1 + adj/100)`. Where `g > 0`, rate = adjusted price ÷ `g`.
- **Median:** the median of the adjusted prices (the mean of the two middle values when the count is even).
- **Rate:** the mean of the rates where `g > 0`.
- **Price per dwelling:** `priceOverride` if it's above 0, otherwise the median. A sensitivity factor `pf` multiplies it.

## 4. Costs
```
gfa        = dwellings × gfaEach
land       = purchase + duty + purchLegal + dd
soft       = architect + engineers + surveyor + reports + approval + contrib + services + subdiv
base       = (gfa × buildRate + external + extras) × cf          (cf = build-cost sensitivity factor, default 1)
buildNet   = base × (1 + prelims/100) + demo
hbcf$      = buildNet × hbcf/100
lsl$       = buildNet ≥ 250,000 ? buildNet × lsl/100 : 0
cont$      = buildNet × cont/100
hard       = buildNet + hbcf$ + lsl$ + cont$
T          = mApprove + mBuild + mSell
holding    = (rates + landTax + insur) × T / 12
pre        = land + soft + hard + holding
```

## 5. Finance (current method: average draw, simple interest, capitalised)
```
debt   = pre × lvr/100
equity = pre − debt
r      = rate/100/12
Equity is used first: land, then (soft + holding), then hard.
dL = part of land funded by debt
dS = part of (soft + holding) funded by debt
dH = part of hard funded by debt
interest = dL × r × T
         + dS × r × (mApprove/2 + mBuild + mSell)
         + dH × r × (mBuild/2 + mSell)
fees     = debt × estab/100
finance  = interest + fees
TDC      = pre + finance
```

## 6. Revenue, GST and profit
```
sold       = number of dwellings sold (all, or all but one for the keep-one exit)
GRV        = price × dwellings
soldGRV    = price × sold
salesCost  = soldGRV × agentPct/100 + marketing + saleLegal × sold
GST        = max(0, soldGRV − purchase × sold / dwellings) / 11        (margin scheme; land apportioned by dwelling count)
retained   = (dwellings − sold) × price                                 (kept dwellings at market value)
saleNet    = soldGRV − salesCost − GST
netRevenue = saleNet + retained
profit     = netRevenue − TDC
marginOnCost    = profit / TDC
marginOnRevenue = profit / GRV
returnOnEquity  = profit / equity
shortfall (keep-one exit) = TDC − saleNet
```
Duplex v1: dwellings = 2, so the land apportionment is `purchase × sold / 2`, exactly as the current tool.

## 7. IRR (monthly cash flows, annualised)
- **Project cash flow `cf[0..T]`:**
  - `cf[0] = −land`
  - for each month m = 1..T: `cf[m] −= (rates + landTax + insur)/12`
  - if m ≤ mApprove: `cf[m] −= soft / max(1, mApprove)`
  - else if m ≤ mApprove + mBuild: `cf[m] −= hard / max(1, mBuild)`
  - if mApprove = 0: `cf[0] −= soft`
  - `cf[T] += netRevenue`
- **Equity cash flow:** starting with `left = equity`, for each month before T the equity outflow is `min(left, cost that month)`, which is then deducted from `left`. At T: `netRevenue − (debt + finance) − min(left, cost in month T)`.
- **IRR:** bisect the monthly rate between −0.99 and 1 for 100 iterations. If there's no sign change, return NaN. The annual figure is `(1 + r)^12 − 1`.

## 8. Derived measures
- **Residual land value at target:** the purchase price where `profit − target/100 × TDC = 0`. Bisect 60 iterations between 0 and 1.5 × GRV. Duty is recalculated at each trial price (the duty override is ignored).
- **Break-even price per dwelling:** the price where profit = 0. Bisect 60 iterations between 0 and 3 × price. The upper bounds are `max(1, 1.5 × GRV)` for the RLV, and `max(1, 3 × price)` (or $5,000,000 when the price is 0) for the break-even price.
- **Land headroom:** residual land value − purchase price. A negative figure means the purchase price is above the RLV.
- **Sensitivity grid:** margin on cost for sale-price changes [−10, −5, 0, +5, +10]% (columns) × build-cost changes [−10, −5, 0, +5, +10]% (rows). Price uses `pf`, build uses `cf`.
- **Verdict labels:** Go / **Marginal** / No-go. The current tool's "Review" was renamed "Marginal" so it isn't confused with the checklist status "Needs review". Margin thresholds: Go at or above target; Marginal below target but no more than 5 points below; No-go more than 5 points below. The target is an org setting (default 20%). Margins exactly on a threshold count as the better outcome: the comparison is made in percentage points with a 1e-9 allowance for floating-point error.
- **Verdict (full):**
  - **No-go:** any standards test fails, any checklist item is an Issue that's a deal-breaker (§13), margin on cost is more than 5 points below target, or the margin can't be calculated.
  - **Marginal:** otherwise, if margin is below target, any test is unresolved, or the checklist is incomplete.
  - **Go:** otherwise.
  - Checklist: only the 25 items of the current tool count (`core/checklist.ts`). An item is done once it has any status; as in the current tool, "Needs review" counts as done.
- **Verdict (quick):**
  - **No-go:** site area, frontage or permissibility fails, or margin on cost is more than 5 points below target.
  - **Marginal:** otherwise, if margin is below target or any check is unresolved. The checks are permissibility and **sale price evidence**: evidence is unresolved when there is neither a price override nor a priced comp. The current tool's "Sample comp" rule is dropped.
  - **Go:** otherwise.

## 9. Planned improvements (options, all OFF by default)
- `drawMethod: 'average' | 'sCurve'` (**built in Phase 4**, default `'average'`). S-curve construction draw: a monthly cash flow with interest compounding on the drawn balance. The average method stays the default until the team decides otherwise. Definition:
  - Hard cost drawn in build month k (1..mBuild): `hard × (S(k/mBuild) − S((k−1)/mBuild))`, where `S(x) = (1 − cos πx) / 2`. The last month takes the remainder, so the draws add up to `hard` exactly. The draws are symmetric and heaviest mid-build.
  - Land, soft and holding are timed as in the IRR cash flow (§7).
  - Equity (`pre × (1 − lvr/100)`) pays costs first, in time order; debt pays the rest.
  - Monthly interest is `rate/12` on the opening balance, which includes interest already capitalised. A draw made in month m accrues interest for T − m months, so draws in month T accrue none. Debt plus interest is repaid at T.
  - Fees stay at `debt × estab/100` and bear no interest. Debt, equity and every cost line are the same as under the average method; only interest changes.
  - Both IRRs use the S-curve cash flow, and the equity flow repays debt + interest + fees at T.
- `gstMode: 'marginScheme' | 'fullGST' | 'none'` (not built; **needed before any deal that doesn't use the margin scheme**).
- `timeAdjustComps: { annualGrowthPct }` (not built). Indexes each comp to today's date from its sale date.
- `salesTiming: 'end' | 'staged'` (**built in Phase 4c**, townhouses only; a scenario input, default `'end'`). Staged sales settle dwellings over the selling months instead of all at T. Implementation: `core/sales-timing.ts`. The duplex module refuses `'staged'` and never passes the key, so duplex results can't change. Definition:
  - **Settlements:** sold dwellings settle as whole dwellings, spread evenly over months mApprove + mBuild + 1 … T. Any remainder settles in the last months (conservative): 4 over 3 months is 1, 1, 2. With mSell = 0 everything settles at T. Kept dwellings count at market value at T, as before.
  - **Proceeds:** each settlement brings in `saleNet × settled ÷ sold`, so selling costs, GST and marketing are shared pro rata.
  - **Average draw method:** proceeds repay loan principal first (never more than the debt, never from a negative receipt). Principal repaid in month m stops accruing simple interest: `interestSaved = Σ repaid_m × r × (T − m)`, and `interest = average-method interest − interestSaved`. Fees are unchanged. Not circular.
  - **S-curve method:** each month's receipt reduces the compounding balance (including capitalised interest), never below zero.
  - **Project cash flow:** costs out as in §7; proceeds in the month they settle; kept value at T.
  - **Equity cash flow:** equity pays costs first, as in §7. Proceeds go to the lender until everything owed (debt + interest + fees) is repaid, and the surplus goes to equity. At T the kept value comes in and anything still owed is paid.
  - RLV, break-even and the sensitivity grid use the same timing. Results carry `staged: {settlements, proceeds, interestSaved}` only when sales are staged.
  - Worked example: `docs/worked-examples/townhouses-4.md`.

## 10. Product rules

### Duplex (unchanged from the current tool)
- Exits: 'Sell both' (sold = 2) or 'Sell one, keep one' (sold = 1). Any other label is an input error. (The current tool treated any label other than 'Sell both' as keep-one.)
- Selectors:
  - type (Attached side-by-side / Detached side-by-side / Front & back)
  - title (Torrens / Strata)
  - quality (Standard / Premium / Luxury)
  - beds (3–5), baths (2–4), cars (1–2)
  - pool (None / One / Both)
- buildRate = round(RATE[quality] × TYPEADJ[type] / 50) × 50
- gfaEach = min(GFA[beds] + (baths − 2) × 6, floor(siteArea × maxFSR / 2)), where GFA = {3: 125, 4: 150, 5: 180}
- subdiv = Torrens 30,000 / Strata 18,000. Extras = 75,000 per pool.
- Standards tests:
  - permissibility
  - siteArea ≥ minLot
  - frontage ≥ minFront
  - gfa ≤ siteArea × maxFSR
  - proposedHeight ≤ maxHt. **Changed from the current tool**, which set the proposed height to `min(maxHt, 8.5)`, so the test could never fail. `proposedHeight` is now an input (default 8.5 m). It affects only this test, so the benchmarks are unchanged.
  - siteArea / 2 ≥ minSub

### Townhouses (Phase 4c; `src/lib/engine/townhouses/`)
Rates and costs below are the placeholders the owner approved on 6 Dec 2026.
- Selectors:
  - dwellings (3–12)
  - layout (Terraces facing street / Rear lane or battle-axe / Two rows with central driveway)
  - title (Strata / Community / Torrens)
  - quality, beds (3–5), baths (2–4), cars (1–2), as for duplex
- `applyTownhouseProduct` sets these inputs (the app applies them when a selector changes, as for duplex):
  - buildRate = round(townhouse RATE[quality] × layoutAdj / 50) × 50. Rates Standard 3,400 / Premium 4,100 / Luxury 5,000 (org `buildRates.townhouses`); layoutAdj Terraces 1.00, Rear lane 1.04, Two rows 1.06
  - gfaEach = min(GFA[beds] + (baths − 2) × 6, floor(siteArea × maxFSR / dwellings)), with GFA = {3: 125, 4: 150, 5: 180}
  - `subdiv` (title creation): Strata $15,000 + $2,500 per lot, Community $25,000 + $3,000 per lot, Torrens $30,000 + $5,000 per lot
  - `external` (common driveway and landscaping): $45,000 + $8,000 per dwelling
  - `contrib`: $20,000 per additional dwelling, i.e. × (dwellings − 1). A per-site check against the council's contributions plan
  - `architect`: $40,000 + $10,000 per dwelling; `services`: $8,000 + $10,000 per dwelling ($80,000 and $48,000 at 4 dwellings)
  - `dwellings`
- Other townhouse defaults (`townhouseWithDefaults`: scenario → these → org settings → §1 defaults): programme 4 / 12 / 3; engineers 35,000, surveyor 8,000, reports 25,000, approval 35,000 (fixed); due diligence 8,000; demolition 45,000; marketing 40,000; rates 5,000, land tax 18,000 (depends on the owning entity: company vs trust), insurance 8,000 per year; exit "Sell all"; sales timing "end". They take precedence over the org's general settings, which are sized for duplexes. The scaled lines default from the dwelling count (subdivision for strata) and are left missing, not duplex-sized, when the count isn't valid. The target is the org's `targetMarginByType.townhouses`, falling back to `targetMarginPct`.
- Standards tests (unconfirmed values and variations as for duplex, §12):

  | id | Test | Depends on |
  | --- | --- | --- |
  | permissibility | multi dwelling housing (or terraces) permitted in the zone | — |
  | siteArea | siteArea ≥ minLot (multi dwelling housing) | siteArea, minLot |
  | sitePerDwelling | siteArea / dwellings ≥ sitePerDwelling; left out when the control isn't set (e.g. Kiama cl 4.1E: 300 m²) | siteArea, sitePerDwelling |
  | frontage | frontage ≥ minFront | frontage, minFront |
  | fsr | dwellings × gfaEach ≤ siteArea × maxFSR | siteArea, maxFSR |
  | height | proposedHeight (default 8.5 m) ≤ maxHt | maxHt |
  | subdivision | Torrens title only: siteArea / dwellings ≥ minSub; left out for strata and community | siteArea, minSub |

  The site input carries the product's `title`; `minSub` is needed only for Torrens. A variation can be sought for every test except permissibility, including sitePerDwelling.
- Quick screen: permissibility, siteArea, sitePerDwelling and frontage can make it No-go; sale price evidence as for duplex.
- Landscaping: no numeric test; "Landscaped / pervious area" stays a DCP checklist item.
- Revenue: price per dwelling from comps of townhouses/terraces, or the override. The **end-unit premium is deferred** (open item; it needs a price mix in core).
- Exit: "Sell all" or "Sell all but N, keep N" with `keep` from 1 to dwellings − 1.
- Sales timing: "end" (default; strata lots usually settle together on registration) or "staged" (§9).
- **Check:** one townhouse scenario against a hand calculation (ITP 4): `docs/worked-examples/townhouses-4.md`, signed off by the owner on 6 Dec 2026 and now the benchmark `docs/benchmarks-townhouses.json` (at the end and staged).

## 11. Tests required
- Unit tests:
  - duty at every bracket boundary and the $20 minimum
  - median for odd and even counts
  - LSL threshold
  - equity-first debt allocation
  - IRR with no sign change returns NaN
  - RLV and break-even convergence
- Benchmark tests: every value in `benchmarks.json` and `benchmarks-townhouses.json` within $1 / 0.0001.
- Property tests: increasing price never reduces profit; increasing build rate never increases profit.
- Reference comparison: the engine is run against `reference-engine.js` (loaded unchanged) over 500 seeded random scenarios and must agree exactly.

## 12. Implementation decisions (Phase 4, approved 6 Dec 2026)
Where this spec and `reference-engine.js` differed or were silent:

| # | Topic | Decision |
| --- | --- | --- |
| D1 | Duty on a bracket threshold | Lower bracket, as the reference ($103,000 → $1,662.50). No per-$100 rounding option. |
| D2 | Exit labels | Core takes `dwellings` and `sold` as numbers. Duplex accepts only 'Sell both' / 'Sell one, keep one'. |
| D3 | Break-even upper bound | As the reference: `max(1, 3 × price)`, or $5m when the price is 0. |
| D4 | RLV upper bound | As the reference: `max(1, 1.5 × GRV)`. |
| D5 | Height test | `proposedHeight` input, default 8.5 m, so the test can fail. Benchmarks unaffected. |
| D6 | Quick "sale price evidence" | Kept as a check: no override and no priced comp → unresolved. The "Sample comp" rule is dropped. |
| D7 | `mBuild = 0` | Input error (`mBuild` ≥ 1). Otherwise hard costs would drop out of the IRR cash flow. |
| Q1 | Verdict labels | "Review" renamed "Marginal". Thresholds unchanged; target from the org setting (default 20%). |
| Q2 | S-curve | As defined in §9; off by default. |
| Q3 | gstMode, timeAdjustComps, stagedSales | Deferred. gstMode is needed before any deal that doesn't use the margin scheme. Staged sales were built in Phase 4c (§9, `salesTiming`). |
| Q4 | Inputs | Strict: numbers must be finite numbers (no strings, no NaN), with no silent coercion. `withDefaults(partial, orgSettings)` fills missing keys (scenario → org settings → §1 defaults). |

### Phase 4b-1 additions (approved 6 Dec 2026)
| # | Topic | Decision |
| --- | --- | --- |
| Q3-4b | Unconfirmed values | `site.unconfirmed` lists values not yet confirmed (siteArea, frontage, minLot, minFront, maxFSR, maxHt, minSub). A standards test that depends on one is reported "unresolved" with `unconfirmed` set, so the verdict is at best Marginal. Dependencies: siteArea → siteArea, minLot; frontage → frontage, minFront; fsr → siteArea, maxFSR; height → maxHt; subdivision → siteArea, minSub; permissibility → none. Absent list → no change (benchmarks and reference unaffected). The app builds the list from `sites.site_area_accepted` / `sites.frontage_accepted` (4b-3) and each control's `accepted`; a missing flag counts as confirmed. Changing a value in the app unticks its Confirmed box; the user re-ticks it once checked. |
| V | `ENGINE_VERSION` | Exported from `index.ts` and stored with each saved result. Bump it whenever any result could change; saved results then show as out of date until recalculated. 1.1.0 (4b-1, unconfirmed values); 1.2.0 (4b-2, variation sought). |

### Phase 4b-2 additions (approved 6 Dec 2026)
| # | Topic | Decision |
| --- | --- | --- |
| V-4b | Variation sought | `site.variations` lists tests for which a variation is sought (e.g. under cl 4.6): siteArea, frontage, fsr, height, subdivision (never permissibility). A test that **fails** with a variation is reported "unresolved" with `variation: "sought"` and the reason "Fails: <test> (variation sought)", so the verdict is at best Marginal instead of No-go. On a test that passes the variation is ignored (`variation: "not-needed"`). With an unconfirmed value too, the test stays unresolved and shows both. Absent list → no change (benchmarks and reference unaffected). The app reminds: "Check the LEP doesn't exclude this standard from cl 4.6." No exclusions are hard-coded. |

### Phase 4c additions (approved 6 Dec 2026)
| # | Topic | Decision |
| --- | --- | --- |
| T-1 | Townhouse module | As §10 (townhouses), with the owner's placeholder rates. Architect and services scale as base + per dwelling; engineers, surveyor, reports and approval are fixed. |
| T-2 | Titles | Strata, Community and Torrens. The subdivision test applies to Torrens only. |
| T-3 | Staged sales | As §9 (`salesTiming`). Default "end" for townhouses (strata lots usually settle together on registration); "staged" is an option per scenario. Duplex refuses it. |
| T-4 | Site area per dwelling | A standards test where the control is set; can be unconfirmed and can take a variation. |
| T-5 | Target margin | Per development type: `organisations.defaults.targetMarginByType.townhouses`, falling back to `targetMarginPct`. Duplex keeps `targetMarginPct`. |
| T-6 | End-unit premium | Deferred (open item). |
| T-7 | `ENGINE_VERSION` | Not bumped: no stored result could change (every stored result was duplex, and duplex results are unchanged; pinned request hashes prove the duplex requests are too). |

Other input rules: all numeric inputs ≥ 0; months, `dwellings` and `sold` are whole numbers; `salesTiming` is optional ("end" or "staged"); `sold` ≤ `dwellings`; `lvr` ≤ 100.

### Adopted pathways (pathway engine P4, approved 19 Dec 2026)

Optional site keys for the duplex module, sent only after a pathway is adopted. Without them, requests and results are unchanged, so `ENGINE_VERSION` stays 1.2.0.
- `pathway: "semi_torrens"`: the tests are named for a semi-detached pair. The quick screen's gating tests include each lot's size.
- `omit`: leaves out tests the pathway has no rule for (`siteArea`, `frontage`, `subdivision`). A semi-detached pair never has the dual occupancy's minimum site area. Also sent, by either module, for a minimum recorded as "No minimum (council has none)" (owner, 24 Dec 2026): the test is left out rather than compared with 0.
- `frontageBasis`: `"each"` tests half the frontage against the minimum for each lot (equal lots). `"width"` means `frontage` is the width at the building line.
- `maxGfa`: a floor area limit for both dwellings, in place of site area × FSR. For complying development: 25% of the lot + 300 m² (the rule pack's formula), less 18 m² per dwelling for a second car space.
- `assumed`: `gfaEach` and/or `price` came from adopting and aren't confirmed. The floor area test shows Unconfirmed (one that fails still fails), and "Sale price has evidence for this product" is added as unresolved, so the verdict is at best Marginal. `contributions` (29 Dec 2026): the council's rules expect a contributions plan here that they don't hold, so "Contributions plan known for this land" is added as unresolved in the same way.
- **Price on adopting:** adopting never changes the price (Package D2, 27 Dec 2026; before that it wrote a scaled one). See "Sale price" below.

### Planning outputs (Package D3, approved 27 Dec 2026)

- **Permissibility unconfirmed:** "Permitted" that nobody has confirmed is sent as `permit: "Check"`, so the test is unresolved and the verdict is Marginal at best. Values with no entry in `field_meta` still count as confirmed, so existing requests don't move.
- `undetermined` (site input, both modules; `siteArea`, `subdivision`): a lot size minimum nobody knows yet, left blank and accepted to check later. No minimum is needed; the test is unresolved with the detail "Not known – check later", whatever variation or unconfirmed mark it would have had. Never a number, never 0. Absent unless used: no other request or result changes, so no `ENGINE_VERSION` bump.

### Sale price (Package D2, owner's option A, 27 Dec 2026)

`src/lib/pathways/price.ts` and `src/lib/sites/sale-price.ts`. The engine still reads `priceOverride`, else the plain median (§3).
- **Similar size:** a floor area within 25% of the dwelling's.
- **Median-adjusted price** (only once someone chooses it): with 3 or more similar-size sales in the price, their median adjusted price × (dwelling floor area ÷ their median floor area)^0.75, rounded to the dollar and sent as `priceOverride`. With fewer, the plain median, labelled as such and never scaled.
- **Comparing pathways:** options have different floor areas, so each is priced at base price × (option floor area ÷ base floor area)^0.75, labelled "Assumed, for comparison only". The base (owner, 27 Dec 2026, replacing D2's "never the product's size"): a typed price at the floor area recorded with it, else at the product's floor area when the price was set, unconfirmed. With no typed price, the median adjusted price of the sales in the price at their median floor area: those within 25% of the product's, else every sale with a floor area (rough), else all the sales at the product's floor area (unconfirmed). A missing floor area never stops the ranking; only having no price does. Sales of another size are never used to offer a price.
- **Provisional:** until 3 confirmed sales are in the price or an appraisal supports it, the ranking is labelled "Provisional – until sales evidence". A label only: nothing in the calculation changes.
- **Own price beside it:** where the site's own price differs, the RLV at that price is shown too.
- **Close calls:** options whose RLV is within 2% of the best option's are "Too close to call".
- 0.75 is `organisations.defaults.pathways.priceElasticity` when set.

## 13. Checklist issues and risk allowances (approved 20 Dec 2026)

A checklist item marked Issue is one of two things (`core/risk.ts`):
- **Deal-breaker** (`sev: "stop"`, or no `sev`: marked before the choice existed): the full verdict is No-go. The quick verdict doesn't read the checklist.
- **Allow for it** (`sev: "allow"`): a cost (AUD, ex GST), whole months (0–24) or both, with a note and a phase (`approval` or `construction`). It never sets the verdict itself. One that's incomplete or invalid counts as a deal-breaker.

Allowances add up per phase into `risk = {approvalCost, constructionCost, approvalMonths, constructionMonths}`, which only the checklist sets:
- `mApprove` and `mBuild` are lengthened by their phase's months before anything is calculated, so T, holding, finance and IRR all follow.
- `pre = land + soft + hard + holding + riskCost`. Debt is a share of `pre`, as usual.
- The approval cost is paid and drawn with the soft costs (spread over approval); the construction cost with the hard costs (spread over the build, or on the S-curve).
- `soft`, `hard`, preliminaries, HBCF, LSL, contingency and a council's percentage levy are worked out without it. The build-cost sensitivity doesn't scale it.
- Results carry `risk` only when there is an allowance. Without one, requests and results are unchanged, so `ENGINE_VERSION` stays 1.2.0.
