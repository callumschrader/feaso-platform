# Worked example: 4 townhouses (Phase 4c)

**Status: SIGNED OFF by the owner, 6 Dec 2026.** It is now the townhouse benchmark: `docs/benchmarks-townhouses.json` holds the script's figures (at the end and staged), checked by `src/lib/engine/benchmarks-townhouses.test.ts` to $1 / 0.0001. (The script's header comment still says "candidate"; the script is left exactly as signed off.)

- **Invented data.** No real site.
- **Independent calculation:** `townhouses-4.mjs` is written from `docs/calc-spec.md` and doesn't use the engine. Run `node docs/worked-examples/townhouses-4.mjs` to print every step and rewrite the CSV.
- **Month-by-month cash flows:** `townhouses-4-cashflow.csv`, for both sales timings.
- **Engine agreement:** on 6 Dec 2026 the engine (`runFeasibility("townhouses", …)`, average draw) gave the same figures to the cent and to 6 decimal places.

## Inputs

Defaults marked † are the Phase 4c placeholders the owner approved.

| Group | Values |
| --- | --- |
| Site | 1,000 m²; frontage 20 m; Permitted. Controls: min lot 700 m², min frontage 15 m, site area per dwelling 200 m², FSR 0.6, max height 9.5 m. Proposed height 8.5 m. Everything confirmed, no variations |
| Product | 4 dwellings; Terraces facing street (layout adjustment 1.00†); Strata; Premium ($4,100/m²†); 4 bed, 3 bath, 2 car |
| Acquisition | Purchase $1,500,000; legals $3,500; due diligence $8,000†; duty from table NSW-2026-27 |
| Soft costs | Engineers $35,000†, surveyor $8,000†, reports $25,000†, approval $35,000† (fixed). Architect, services, contributions and subdivision come from the product rules (below) |
| Build | Demolition $45,000; extras $0; prelims 6%; HBCF 1.2%; LSL 0.25%; contingency 7.5% |
| Holding (per year) | Rates $5,000†; land tax $18,000† (depends on the owning entity: company vs trust); insurance $8,000† |
| Programme | 4 / 12 / 3 months† (T = 19) |
| Finance | Debt 70%; interest 8.5% p.a.; fees 1%; target margin 20% |
| Sales | $1,750,000 per dwelling (override); agent 2%; marketing $40,000†; legals $3,500 per dwelling; sell all |

## Product lines

| Line | Working | Result |
| --- | --- | --- |
| Build rate | round(4,100 × 1.00 / 50) × 50 | 4,100 |
| GFA each | min(150 + (3 − 2) × 6, floor(1,000 × 0.6 / 4)) = min(156, 150) | **150** (capped by FSR) |
| Title creation (`subdiv`) | Strata 15,000 + 2,500 × 4 | 25,000 |
| Common driveway and landscaping (`external`) | 45,000 + 8,000 × 4 | 77,000 |
| Contributions (`contrib`) | 20,000 × (4 − 1). Check each site against the council's contributions plan | 60,000 |
| Architect | 40,000 + 10,000 × 4 | 80,000 |
| Services | 8,000 + 10,000 × 4 | 48,000 |

## Sales all at the end (the townhouse default)

| Step | Working | Result |
| --- | --- | --- |
| Duty | 52,237 + (1,500,000 − 1,290,000) × 5.5% | 63,787.00 |
| Land | 1,500,000 + 63,787 + 3,500 + 8,000 | 1,575,287.00 |
| Soft | 80,000 + 35,000 + 8,000 + 25,000 + 35,000 + 60,000 + 48,000 + 25,000 | 316,000.00 |
| Base build | 4 × 150 × 4,100 + 77,000 + 0 | 2,537,000.00 |
| buildNet | 2,537,000 × 1.06 + 45,000 | 2,734,220.00 |
| HBCF | 1.2% of buildNet | 32,810.64 |
| LSL | 0.25% of buildNet (over $250,000) | 6,835.55 |
| Contingency | 7.5% of buildNet | 205,066.50 |
| Hard | buildNet + HBCF + LSL + contingency | 2,978,932.69 |
| Holding | (5,000 + 18,000 + 8,000) × 19 / 12 | 49,083.33 |
| Pre-finance cost | land + soft + hard + holding | 4,919,303.02 |
| Debt | 70% of pre-finance | 3,443,512.12 |
| Equity | pre-finance − debt | 1,475,790.91 |
| Debt in land | land − equity (equity is used on land first) | 99,496.09 |
| Debt in soft + holding | 316,000 + 49,083.33 | 365,083.33 |
| Debt in hard | all of it | 2,978,932.69 |
| Interest (r = 8.5% / 12) | 99,496.09·r·19 + 365,083.33·r·(4/2 + 12 + 3) + 2,978,932.69·r·(12/2 + 3) | 247,259.59 |
| Fees | 1% of debt | 34,435.12 |
| TDC | pre-finance + interest + fees | 5,200,997.74 |
| GRV | 4 × 1,750,000 | 7,000,000.00 |
| Selling costs | 2% × 7,000,000 + 40,000 + 3,500 × 4 | 194,000.00 |
| GST (margin scheme) | (7,000,000 − 1,500,000 × 4/4) / 11 | 500,000.00 |
| Net revenue | 7,000,000 − 194,000 − 500,000 | 6,306,000.00 |
| **Profit** | net revenue − TDC | **1,105,002.26** |
| Margin on cost | profit / TDC | 0.212460 |
| Margin on revenue | profit / GRV | 0.157857 |
| Return on equity | profit / equity | 0.748753 |
| Project IRR | monthly IRR of the CSV's AT_END_project_cf, then (1 + r)^12 − 1 | 0.264653 |
| Equity IRR | the same, on AT_END_equity_cf | 0.423319 |
| Residual land value at 20% | purchase price where profit = 20% × TDC (bisection; duty recalculated) | 1,549,725.05 |
| Land headroom | RLV − purchase | 49,725.05 |
| Break-even price per dwelling | TDC doesn't depend on price here, so 5,200,997.74 = 4p × (0.98 − 1/11) − 54,000 + 1,500,000/11 | 1,439,288.73 |

## Sales staged over the selling months (option)

Settlements: whole dwellings, spread evenly over months 17–19, with the remainder last. That gives 1, 1 and 2 dwellings. Each dwelling nets 6,306,000 / 4 = 1,576,500. Costs and revenue are the same as above; only interest and the cash flows change.

| Step | Working | Result |
| --- | --- | --- |
| Principal repaid | month 17: 1,576,500; month 18: 1,576,500; month 19: the remaining 290,512.12 | — |
| Interest saved | 1,576,500·r·(19 − 17) + 1,576,500·r·(19 − 18) | 33,500.63 |
| Interest | 247,259.59 − 33,500.63 | 213,758.97 |
| TDC | 4,919,303.02 + 213,758.97 + 34,435.12 | 5,167,497.11 |
| **Profit** | 6,306,000 − 5,167,497.11 | **1,138,502.89** |
| Margin on cost / on revenue / return on equity | | 0.220320 / 0.162643 / 0.771453 |
| Project IRR / equity IRR | the CSV's STAGED_ columns | 0.283123 / 0.434960 |
| Residual land value / headroom | | 1,580,608.13 / 80,608.13 |
| Break-even price per dwelling | | 1,431,560.53 |

Equity cash flow at month 19: 3,153,000 − what's still owed to the lender (290,512.12 principal + 213,758.97 interest + 34,435.12 fees) = 2,614,293.79.

## Standards and verdicts

| Test | Working | Result |
| --- | --- | --- |
| Multi dwelling housing permitted | Permitted | Pass |
| Site area ≥ min lot | 1,000 ≥ 700 | Pass |
| Site area per dwelling ≥ min | 1,000 / 4 = 250 ≥ 200 | Pass |
| Frontage ≥ min | 20 ≥ 15 | Pass |
| GFA within FSR | 600 ≤ 1,000 × 0.6 = 600 | Pass (exactly on the limit) |
| Height within limit | 8.5 ≤ 9.5 | Pass |
| Torrens lots ≥ min | Strata title | Not tested |

- **Quick screen:** Go (margin 21.25% ≥ 20% target; sale price evidence from the override).
- **Full analysis:** Marginal, because the 25-item checklist hasn't been reviewed.
