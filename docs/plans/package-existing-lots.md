# Package "Existing lots": plan

**Status: plan only, 2 Jan 2027. Nothing is built, and no database change has been made.**

A site is sometimes sold as one property that is already two or more Torrens lots. Today the app treats it as one lot to be split: it tests new-lot sizes and the street's pattern, and charges for a subdivision nobody needs.

Test case: a 325 m² corner property in Marrickville (staging), believed to be Lots 61 and 62. Not yet confirmed by a title search.

## 0. What the free map data already shows
Read 2 Jan 2027 from the NSW cadastre. **Map data, not a title search or survey.**

| | Lot 61 | Lot 62 | Together |
|---|---|---|---|
| Advertised area | 164.4 m² | 164.4 m² | 328.8 m² |
| Cadastre area | 158.6 m² | 166.4 m² | 325 m² |
| Advertised width | 6.096 m | 6.096 m | 12.192 m |
| Cadastre street frontage | 5.70 m | 6.05 m | 11.75 m |
| **Used until the deposited plan is recorded** (the lower of each, owner, 2 Jan 2027) | **158.6 m², 5.70 m** | **164.4 m², 6.05 m** | **323.0 m², 11.75 m** |

Lot/DP on the cadastre: **Lot 61 Section 3 DP 1483** and **Lot 62 Section 3 DP 1483** (title references 61/3/1483 and 62/3/1483).

- The lookup already records that the property has 2 lots (`lotCount`), and only uses it in a note. It gives the Lot/DP of the one lot under the address point (Lot 62).
- **An app fault to fix here:** the lookup splits the street frontage at the lot boundary and reads Lot 62's half as "an unnamed road, rear". So the site's mapped frontage shows 5.7 m instead of 11.75 m, and the new width check raises a false alarm. Joining road boundaries that continue in one line, on the same side, fixes it. It can affect any property of several lots.
- Of the staging sites with a lookup, one other has more than one lot: a Bondi site with 5. Its area matches a strata plan (SP 11010), so those look like strata lots, not Torrens. Three sites have no lookup, so aren't known.

## 1. Recording the lots
Each lot holds: Lot/DP (with section), area, width, where each figure came from, and a status (Unconfirmed or Confirmed).

- **Filled by the lookup** from the cadastre: every lot inside the property boundary, with its own area and width, always Unconfirmed. Strata lots, common property and part lots are listed but never used.
- **Or typed**, with a source ("agent's advertised figures").
- **Both figures are kept** where the map and the advertised one differ, each with its source. The feasibility uses the lower of each until a deposited plan or survey is recorded, which then replaces both.
- **Totals** of area and width are shown, with a warning if they're more than 2% from the site's own figures. The totals never overwrite the site's figures.
- **Planning rules are tested on each lot.** The worst result decides, and the page names the lot.
- Two to six lots. The new option is offered for exactly two first (§8, decision 1).

## 2. The option: "One dwelling on each existing lot"
- Semi-detached if the two share a wall, otherwise two dwelling houses. The LEP defines a semi-detached dwelling as one "that is on its own lot of land and is attached to only one other dwelling".
- **Not applied:** minimum subdivision lot size (cl 4.1, 4.1A), street lot pattern, the "new lots aren't settled" hold, subdivision cost, and the subdivision's months.
- **Still applied, on each lot:** permissibility, FSR, height, setbacks, private open space (16 m², with the merit note under 8 m wide), parking, mapped land, heritage, flood, and the app's practical width (under 4 m is a No-go).
- **By DA.** Complying development needs a lot of at least 200 m² and 6 m wide (Codes SEPP cl 3.1(3)), so these lots fail on area. The test runs on each lot, so larger existing lots could pass.
- **Dual occupancy options** need one lot of land. On a site with several lots they say "the lots would have to be consolidated first", and are never recommended over this one without that being shown.
- **Moving the boundary between the lots** would be a boundary adjustment, with its own rules. This option doesn't cover it.

## 3. Confirming the lots
- Every lot stays Unconfirmed until a **title search or deposited plan** is recorded. Until then the option is at most Marginal, and the offer pack carries "Subject to a title search confirming Lots … are separate Torrens lots".
- A title search confirms that each lot exists and can be sold separately. It doesn't give dimensions: **area and width need the deposited plan or a survey.** So each lot has two ticks: "lot exists" and "size".
- The title search also has to be read for covenants, a party wall easement, and any condition or covenant joining the lots (§4).
- Recorded through the documents already built (contract, title, deposited plan), or by hand with a date and note. No names or reference numbers.

## 4. Floor space (Inner West LEP 2022, version in force from 29 Oct 2026)
**The app's labels and table are right.** I compared every band with the supplied LEP:

| Site area | LEP cl 4.4(2C), Area 8 | In the app |
|---|---|---|
| up to 150 m² | 1.1:1 | 1.1:1 |
| over 150 to 200 | 1:1 | 1:1 |
| over 200 to 250 | 0.9:1 | 0.9:1 |
| over 250 to 300 | 0.8:1 | 0.8:1 |
| over 300 to 350 | 0.7:1 | 0.7:1 |
| over 350 | 0.6:1 | 0.6:1 |

- The cl 4.4(2B) tables (Areas 2 to 7) match too. The app says "Area 8", not "F"; one research note mentions "F" only as the old name.
- The map service gives no area name for Area 8: the app finds it from "Clause 4.4 2C". The stored lookup for the test site has 0.6:1, 2C (Area 8) and 2D (Area 9), which agrees with the planning viewer.
- **0.6:1** is the general map figure. For semi-detached dwellings and dwelling houses on Area 8 land, the cl 4.4(2C) table sets the maximum instead.
- **Area 9** (cl 4.4(2D)) allows up to 0.25:1 more, for residential flat buildings only. It gives these options nothing. It should be shown as "Area 9: residential flat buildings only" so it isn't mistaken for a bonus.

**Both readings of cl 4.5(3), on the lower areas:**

| | Site area used | FSR | Floor area, total | Each dwelling |
|---|---|---|---|---|
| Combined, cl 4.5(3)(b): one development on 2 or more lots sharing a boundary | 323.0 m² | 0.7:1 | 226.1 m² | 113.1 m² |
| Lot by lot, cl 4.5(3)(a): each dwelling is a development on one lot | 158.6 and 164.4 m² | 1:1 | 323.0 m² | 158.6 and 164.4 m² |

The difference is 96.9 m². On the advertised areas it's 230.2 m² against 328.8 m².

- **The lower is used** for the feasibility, the verdict and the ranking, with the other shown beside it, until planning advice is recorded (who gave it as a role, date, note; no names). "Lower" is worked out each time, not assumed to be "combined".
- Advice lets the higher figure be used, but the option stays Marginal: only the council decides.
- One DA over both lots points to (b). Two separate DAs, one for each lot, points to (a). Ask the planner about this first, because it decides about 97 m².
- cl 4.5(9) lets the council require a covenant where floor area is moved between lots. Cl 4.5(8) counts any existing building that stays.
- **The same question affects today's semi-detached option** on every Area 8 site: see §4A.

## 4A. Semi-detached floor space on every Area 8 site (owner, 2 Jan 2027)
Today the app gives each new semi-detached lot its own FSR from the cl 4.4(2C) scale. That may be too generous: the DA is made while the land is still one lot, and cl 4.5(3)(a) then points to "the area of that lot".

**The rule to build:** work out both figures, use the lower in the feasibility, and show the other as the upside. Switch to the other only when planning advice is recorded (§4). It applies to semi-detached by DA on Area 8 land, and to §2's option. It doesn't touch dual occupancy (0.6:1, cl 4.4(2)), a single house, the low and mid-rise route or complying development.

**Effect on each staging site** (worked out 2 Jan 2027 without changing anything; residual land values are at assumed prices, unconfirmed):

| Site | Floor area now | Lower figure | Residual land value | Recommendation now | With the lower figure |
|---|---|---|---|---|---|
| 10 Cary St (645 m², semi-detached adopted) | 450 m² (0.7:1) | 387 m² (0.6:1) | $2.56m to $2.30m | None yet: semi-detached is worth the most, but its lots aren't settled | **Dual occupancy + Torrens, low and mid-rise route** ($2.43m; complying development is within 2%) |
| 59 Neville St (551.3 m², semi-detached adopted) | 440 m² (0.8:1) | 331 m² (0.6:1) | $2.73m to $2.23m | None yet: semi-detached's lots aren't settled | None yet. Semi-detached and dual occupancy by DA are worth the same, and neither's lots are settled |
| The 328.8 m² site (dual occupancy adopted) | 328 m² (1:1) | 230 m² (0.7:1) | $4.50m to $3.44m | None yet: width and lots | No change. Semi-detached is still worth the most |
| The 183.3 m² site (dual occupancy adopted) | 200 m² (1.1:1) | 183 m² (1:1) | $1.19m to $1.10m | None: too narrow to build | No change |

No other staging site is on Area 8 land. Production hasn't been read.

**Evidence the other way.** Three approvals in the precedent log used the lot-by-lot scale and went above the whole-site figure:

| Approval | Site | Approved floor area | Whole-site figure, today's LEP |
|---|---|---|---|
| 59 Neville St, DA/2025/0378 (2025) | 551.3 m² | 437.5 m² | 331 m² |
| 58 Livingstone Rd, DA/2022/0399 (2022, older LEP) | 545 m² | 381 m² | 327 m² |
| 19 Holmesdale St, DA/2024/0853 (2025, approximate) | 388 m² | about 306 to 344 m² | 233 m² |

So the lower figure is the cautious one, and the council's practice where the DA also subdivides looks like lot by lot. An approval isn't a ruling on the clause, so the planner should still answer it. The page shows these approvals beside the two figures.

**What changes for sites that have already adopted semi-detached** (10 Cary St and 59 Neville St):
- Their saved floor area (450 and 440 m²) would be over the new limit. Nothing is rewritten by itself: the site keeps its figures and shows "Floor area is above the whole-site figure: record planning advice, or adopt again".
- Until one of those is done, the floor space test is Unconfirmed, so the verdict is at best Marginal.
- **That does change those two sites' engine requests,** so their saved results need recalculating once. Every other site's request stays as it is.

**The pathway benchmark** pins semi-detached at 220 m² each for 59 Neville St and 226 m² each for 10 Cary St, and semi-detached first in both rankings. Those four pins would change, which needs your approval. I'd keep today's figures pinned too, as the result once planning advice is recorded.

## 5. Demolition and the existing building
- Demolition uses the site's own demolition line and any applied quote, with its asbestos allowance. It's counted once, not for each lot.
- **"Does the existing building cross the lot boundary?"** Yes, No or Not known. It starts at Not known and is never assumed to be No.
  - **Yes:** a flag. One lot can't be sold with the house on it until the house is demolished or cut back, which needs consent (cl 2.7).
  - **Not known:** an open item, answered by a survey. No free map shows building outlines reliably enough.
- A wall on or near the neighbour's boundary adds "party wall or support" to the checks.

## 6. Comparing it with the alternatives

| Option | Income | Costs and time | Needs from you |
|---|---|---|---|
| One dwelling on each lot | Two new dwellings | Demolition, build, DA; no subdivision | Nothing new |
| Keep the house | Resale or rent as it stands | Purchase, holding, any repairs, selling | Value as it stands, repairs, rent |
| Sell one lot, build on the other | One lot, one dwelling | Demolition if the house crosses, one build | Price for one lot |
| Sell both lots as land | Two lots | Demolition if the house crosses, selling | Price for each lot |

- Each shows profit, margin, months and the most you could pay at the target margin, on the same purchase price. Selling lots and keeping the house are **information only**: they never change the verdict or the recommended pathway.
- **No price is guessed.** Land and established houses aren't in the Sales list (it's for new dwellings), so each price is typed with its source and stays Unconfirmed. Blank means "add a price", not zero.
- **Tax needs advice:** the app only does GST under the margin scheme, and selling a lot or a lived-in house can be treated differently. These rows say so and show figures before that question is settled.
- Selling a lot separately also depends on §3 and §5.

**Contributions:** not the same as for a split, so none of today's figures are carried over without a check. The Housing and Productivity Contribution counts new dwellings less existing vacant lots, "which include a lot whose house the consent demolishes" (our note on cl 13(7)(b)). Two lots and two dwellings could therefore mean nothing to pay, against $13,000 now. The council's own plan may also give a credit for each lot. Both are shown as VERIFY, and the higher figure is used until they're confirmed.

## 7. Fields, migration and other sites
**Reused as they are:** site area and frontage (the totals), `lot_dp`, the planning lookup's property and lot data, `facts.title` and the document readings, the demolition line and quotes, the FSR rules in the Inner West pack, the practical width rule, the offer pack's conditions, the Confirmed rules.

**Not reused:** `facts.proposedLots`. It's for lots someone proposes to create, always two, with no Lot/DP. Using it for existing lots would mix the two up.

**One migration is needed** (approval and a staging dry run first):
1. `sites.facts` may hold `existingLots`: the lots and the building question.
2. `scenarios.dev_pathway` may be `existing_lots`, so the option can be adopted.
3. `scenarios.alternatives` (new, optional): the typed prices for §6.

No row changes, and no new table or access rule. Showing the option without adopting it would only need item 1, but the feasibility couldn't then follow it. Viewers can read all three, so there are no names, quotes or sales in them.

**Floor space advice on other sites (§4A)** needs its own home, because those sites have no existing lots. It can sit in `sites.field_meta.checks`, where the evidence for new lots is kept, so it needs no migration. Item 1 then holds only the lots and the building question.

**Engine:** the money side already handles two dwellings with a subdivision cost of 0. The duplex standards tests need to know this pathway, so that the site area and subdivision tests are left out and the others run on each lot. §6's land sales and keep-the-house rows are a small separate calculation with their own unit tests and a worked example for your sign-off. `ENGINE_VERSION` shouldn't need to change, because the calculation itself doesn't change.

**Other sites:** recording existing lots changes nothing on any other site. §4A does change the Area 8 sites, as listed there.
- Everywhere else, request hashes, saved results and verdicts stay as they are; a before and after of every staging site is part of the build.
- The frontage fix (§0) changes only what a **new** lookup measures on properties of several lots.
- A site whose lookup says it has several lots gets one new To resolve item: "The map shows N lots: are they separate Torrens lots?" It blocks no gate. The Sites list shows "—" until each site is next opened, as usual.

## 8. Decisions I need
1. **How many lots?** I recommend two for the first build, with three to six recorded and totalled but not modelled. Three or more attached dwellings are "attached dwellings" in the LEP, with their own permissibility.
2. **Demolition and the "lower" floor area while unconfirmed:** use the combined 226.1 m² as the feasibility figure, as you asked. Each dwelling would then be about 113 m², which needs its own sale price evidence.
3. **§4A on approved sites:** does an approved DA for the same site count as planning advice? I recommend yes: 59 Neville St would then keep its lot-by-lot figure. Do you also approve changing the four benchmark pins?
4. **The frontage fault (§0):** fix it in this package, or first as its own small change? I recommend first, because it's a false alarm in the width check.
5. **Keep the house:** resale only, or rent as well? I recommend resale only in the first build.

## 9. Build order
1. The frontage fix, tested on a recorded lookup of a two-lot property.
2. Recording lots: the lookup, the form, confirming, totals. Migration.
3. The option: tests on each lot, both floor areas, costs and months, adopting and undoing.
4. Both floor areas for semi-detached on Area 8 land (§4A), with the benchmark change and the two recalculations.
5. The building question, offer conditions and contributions.
6. The comparison, with a worked example for sign-off.
7. Before and after on staging, docs, full suite, preview.

Steps 1 to 5 are useful without step 6, so that could be a second release. Step 4 doesn't depend on the others, and could go first.

**Before relying on the test case:** a title search of both lots, the deposited plan, and the planner's answer on cl 4.5(3).
