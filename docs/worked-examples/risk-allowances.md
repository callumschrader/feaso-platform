# Worked example: checklist risk allowances

**Status: CANDIDATE.** Not a benchmark until the owner has checked it.

The Earlwood benchmark inputs with two allowances: acid sulfate soils ($40,000 and 2 months, Construction) and flood ($15,000 and 1 month, Approval). `risk-allowances.mjs` is written from `docs/calc-spec.md` §13 and doesn't use the engine. Run `node docs/worked-examples/risk-allowances.mjs`.

| | Without | With |
| --- | --- | --- |
| Programme | 15 months (3 / 10 / 2) | 18 months (4 / 12 / 2) |
| Holding | $28,125 | $33,750 |
| Risk allowances | $0 | $55,000 |
| Finance | $230,710 | $269,930 |
| Total development cost | $4,062,488 | $4,162,334 |
| Profit | $808,602 | $708,757 |
| Margin on cost | 19.90% | 17.03% |
| Max offer at 20% | $2,096,952 | $2,004,615 |

The engine gives the same figures to the cent (`src/lib/engine/core/risk.test.ts`).
