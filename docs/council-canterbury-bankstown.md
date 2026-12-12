# Canterbury-Bankstown – planning and contributions rules for the feasibility model

First pass captured 12 Dec 2026; updated the same day with Earlwood precedents (see `precedents/earlwood-cb-area2.md`), the current state rules (see `state-rules-cdc-and-lmr.md`) and the current DCP. Sources: CBLEP 2023 (consolidated text via Planning Portal, as at Aug 2024) and amendments No 3, 4 and 9 (Sep 2025); **CB DCP 2023 Chapter 5.2 – Former Canterbury LGA (Amendment 11, March 2026)**; CB Local Infrastructure Contributions Plan 2022; Council's Feb 2025 IPART submission; Codes SEPP (current 4 Dec 2026); Housing SEPP (current 9 Dec 2026); SEEs, consents and assessment reports from CB dual occupancy DAs and CDCs. Items marked VERIFY need to be checked before the model relies on them.

## Key difference from Inner West
Inner West approves Torrens subdivision + semi-detached with no minimum lot size. Canterbury-Bankstown instead uses **dual occupancy + Torrens subdivision**, with hard LEP minimum lot sizes (cl 4.1A) and a DCP frontage test. There are **three approval routes** for two dwellings: an LEP DA, an LMR DA (near listed stations / town centres only), or a CDC under the Low Rise Housing Diversity Code.

## Two former-council areas (Clause Application Map)
CBLEP 2023 merged Bankstown LEP 2015 and Canterbury LEP 2012. Many controls depend on whether the site is "Area 1" or "Area 2" on the Clause Application Map (the "Local Provisions" layer in the Planning Portal API).
- **Area 1** appears to be the former Bankstown area; **Area 2** the former Canterbury area (confirmed at Earlwood). The DCP follows the same split: Chapter 5.2 covers the former Canterbury LGA.

## Dual occupancy lot size – cl 4.1A
| | Area 1 (R2) | Area 2 |
|---|---|---|
| Attached dual occ – parent lot | 500 m², 15 m frontage | 600 m² (LEP sets no frontage) |
| Detached dual occ – parent lot | 700 m², 20 m frontage | 600 m² |
| Each lot after Torrens subdivision | 250 m² (attached) / 350 m² (detached) | 300 m² |
- Amendment No 9 (Sep 2025) added "Despite clauses 4.1 and 4.1AA" to cl 4.1A(3) and (5), so the dual occ subdivision minimums override the Lot Size Map (often 460 m²). Before the clause existed, a cl 4.6 was needed (22 Wellington Rd, 2014).

## DCP 2023 Chapter 5.2 (former Canterbury) – Section 3 Dual occupancies and semi-detached dwellings – Confirmed (Amendment 11, Mar 2026)
- **3.1 Lot size and frontage:** C1 street frontage required. **C2 minimum 15 m width measured at the street boundary** (corner lots: the short boundary). **C3 each dwelling ≥ 7.5 m frontage.** C4 irregular blocks: width measured at the required front setback. C5 detached dual occ only where each dwelling faces the street (e.g. corner sites).
- **3.2 Private open space:** 50 m² per dwelling (frontage ≥ 7.5 m; 40 m² for semis < 7.5 m); one area ≥ 4 m in every direction; a 2.5 × 2.5 m dining area; at ground level behind the building; max gradient 1:50.
- **3.4 Height:** max 2 storeys; **external wall height 7 m where the LEP height is 8.5 m** (8 m where it is 9.5 m); ground floor ≤ 1 m above natural ground. Attics and mezzanines are not storeys; no roof terraces. Retaining/cut/fill limits (1 m typical).
- **3.5 Setbacks:** major road frontage 9 m. Table 8 (dual occ and semis, frontage ≥ 12.5 m): **front 6 m, side 1.2 m, rear 6 m**. Table 7 (semis < 12.5 m): front 5.5 m, side 0.9 m, rear 6 m. Front and rear setbacks are deep soil (driveways may cross). Pools ≥ 1 m from side/rear, not in the front setback.
- **3.6 Building depth:** max 25 m (35 m on corner sites with one dwelling facing the secondary street).
- **3.7 Separation (detached):** 2.4 m between dwellings.
- **3.15 Torrens subdivision of old dual occs** (approved before 1 Nov 2005): merit, ≥ 230 m² lots, not for converted garages/granny flats.
- Also in Chapter 5.2: basement size controls (3.16) – not yet captured.

## LMR route (Housing SEPP) – see `state-rules-cdc-and-lmr.md` §2
- Inside a low and mid rise housing area (800 m walk to a Sch 11 station or a mapped Town Centre): dual occ DA with non-refusal standards 450 m², 12 m, FSR 0.65:1, 9.5 m; Torrens lots 225 m² / 6 m.
- CB stations on Sch 11: Bankstown, Beverly Hills, Regents Park; near Earlwood: Turrella, Bexley North (Bayside). Riverwood is also an LMR area. **No Earlwood town centre** on the Town Centres Map (production GIS query, 12 Dec 2026). **43 Prince Edward confirmed outside** (LMR viewer, 12 Dec 2026).
- How the tool checks: production Town Centres layer + station entrances for a straight-line screen; walking distance or the LMR viewer for anything within 800 m straight line (details in the state doc).

## CDC route (Codes SEPP Part 3B) – Confirmed from the current text; full table in `state-rules-cdc-and-lmr.md` §3
Used in Earlwood: CD-1106/2024 (76 Minnamorra Ave) and CD-730/2025 (44 Bayview Ave, Torrens subdivision CDC).
- No CB-specific variation to Part 3B; the code has applied in CB since 1 July 2020.
- **Parent lot ≥ the greater of 400 m² and the LEP dual occ minimum** (Area 2: 600 m²; Area 1: 500/700 m²). The LMR 450 m² doesn't apply to CDCs.
- **Width ≥ 15 m at the building line**, or 12 m if parking is reached only from a secondary road, parallel road or lane.
- Height 8.5 m, 2 storeys. **Max GFA = 25% of the parent lot + 300 m²** (only 1 car space per dwelling, up to 18 m², is excluded from GFA).
- Landscaped ≥ 50% of the lot − 100 m². ≥ 1 car space per dwelling.
- **Excluded:** heritage items and **heritage conservation areas**, acid sulfate Class 1–2, ANEF 25+, battle-axe lots, building over a registered easement, landslide-risk land, land reserved for a public purpose.
- **Torrens subdivision by CDC** only for a CDC-approved dual occ, after the OC; each lot ≥ 6 m wide and ≥ the LEP dual occ subdivision minimum (Area 2: 300 m²).
- ~20 days via a private certifier. No notification, no cl 4.6. Contributions are still payable.

## FSR – cl 4.4
- (2) General rule: the FSR on the Floor Space Ratio Map.
- (2A) Narrow lots in FSR-map Areas 1–4 (centres) get lower FSRs.
- (2B) Fixed FSRs that apply despite the map:
  - Area 2, dwelling houses and semi-detached dwellings, by site area: < 200 m² 0.65:1 · 200–600 m² 0.55:1 · ≥ 600 m² 0.5:1.
  - Area 2, R2 dual occupancies: 0.5:1. **Enforced strictly** (precedents: mezzanines refused; voids conditioned).
  - Non-residential buildings: 0.4:1 (R2 Area 1), 0.5:1 (R2/R3 Area 2), 0.75:1 (R4 Area 2).
- **Land with no FSR on the map:** check (2B) first. Residential land in the former Canterbury area has no mapped FSR because (2B) sets it. If neither applies, there is no LEP FSR standard; bulk is controlled by the DCP (or by the Code on the CDC route).
- Former Bankstown R2 land is generally mapped at 0.5:1 (seen in a 2025 SEE). VERIFY per site.
- The semi-detached Torrens route must meet the Lot Size Map for each lot (460 m² at Earlwood), so it isn't available on a ~600 m² site.

## Other rules
- cl 4.1 Lot Size Map: 450–460 m² is common in R2.
- cl 4.1B table: e.g. Area 8 allows semi-detached dwellings at 210 m² and attached dwellings at 140 m² lots; Area 1 allows attached dwellings on 750 m² / 20 m frontage sites.
- cl 4.3: height from the map; in R2 Area 1, 7 m wall height for dwelling houses and dual occs.
- Former Bankstown area: DCP Chapter 5.1 – not yet captured.

## How to check a site's controls (for the platform's site lookup)
1. NSW Planning Portal address API → propId: `api.apps1.nsw.gov.au/planning/viewersf/V1/ePlanningApi/address?a=<address>`
2. Layer intersect → zoning, height, lot size, FSR (if mapped), Clause Application Map area: `.../ePlanningApi/layerintersect?type=property&id=<propId>&layers=epi`
3. Lot/DP: `.../ePlanningApi/lot?propId=<propId>`
4. Site area and frontage: NSW Cadastre `maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Cadastre/MapServer/9/query` with `outSR=28356` (MGA56) and compute the polygon area. The layer's `shape_Area` is in Web Mercator and overstates the area by ~45% in Sydney – don't use it directly. `planlotarea` is often null.
5. If no FSR layer is returned and the site is in Area 2 → apply cl 4.4(2B). Otherwise flag "no LEP FSR".
6. LMR status: production Town Centres layer (`mapprod3.environment.nsw.gov.au/.../Planning/SEPP_Housing_2021/MapServer/6`) + Sch 11 station entrances → straight-line screen; within 800 m → walking distance or the LMR viewer (user).
7. Street frontages: identify which boundaries adjoin a road (cadastre + road layer). One frontage = mid-block; two = corner (opens the 12 m CDC width test if parking is off the secondary road). Don't infer a corner from an odd boundary segment – a short segment can be a step in the rear boundary between neighbours.
8. Confirm with a s10.7 certificate (and the deposited plan for exact area) before buying.

## Worked example – 43 Prince Edward Ave, Earlwood (Lot 15 DP 13843), checked 12 Dec 2026
- R2 Low Density · height 8.5 m · Lot Size Map 460 m² · Clause Application Map **Area 2** · **no FSR on the map** · acid sulfate Class 5 · no heritage, flood or aircraft noise layer returned · **outside any LMR area** (LMR viewer, Callum; no Earlwood town centre mapped).
- Site area ≈ **624 m²**. **Mid-block lot, essentially a quadrilateral** with a single frontage to Prince Edward Ave (~14.0 m). The 3.97 m segment is a step in the rear boundary where the neighbouring lots (34/36) meet – not a corner splay (Spatial Viewer screenshot, Callum). Neighbours: 41 and 45 on the sides.
- **LMR DA:** not available.
- **CDC: fails** the 15 m width at the building line; no secondary road or lane to take parking from.
- **LEP DA, dual occ + Torrens:** LEP passes (624 ≥ 600; 2 × ~312 ≥ 300, both with ~4% margin). **DCP 3.1 fails: C2 ≈ 14.0 m vs 15 m at the street boundary (−6.5%); C3 ≈ 7.0 m vs 7.5 m per dwelling** → merit argument needed. FSR 0.5:1 → ~312 m² total (~156 m² per dwelling). Other DCP: 2 storeys, 7 m wall height (LEP 8.5 m), front 6 m / side 1.2 m / rear 6 m (Table 8 applies at ≥ 12.5 m frontage), depth 25 m, POS 50 m² per dwelling.
- **Semi-detached Torrens:** fails the 460 m² Lot Size Map.
- **Result:** **dual occupancy DA under the LEP**, ~312 m² total, with a DCP frontage variation as the main approval risk. Only remaining upside: a survey showing ≥ 15 m at the building line would open the CDC (~456 m², +144 m²). Worth a survey before an offer, but model the DA.

## Contributions
- **s7.11:** CB Local Infrastructure Contributions Plan 2022 (commenced 1 Sep 2022). Council told IPART (Feb 2025) that no residential rate exceeds $20,000 per additional dwelling or lot. Precedents: ~$18k (2013–2018), **$20,000 at 68 Bayview (2022)**. **Model default: $20,000 per additional dwelling.** VERIFY current indexed rates.
- **s7.12:** applies to knockdown-rebuilds and alterations and additions (no new dwellings). Levy % not yet confirmed. VERIFY.
- **HPC:** state-wide, as per the Inner West note (~$13k per additional dwelling). VERIFY against the current HPC Order.
- Bankstown City Centre has separate s7.11 rates.

## Still to research
- Precedents where Council accepted a frontage under 15 m for a dual occupancy (how far below, on what grounds) – sets the risk level for 43 Prince Edward.
- Whether the Housing SEPP 225 m² LMR subdivision minimum counts for CDC subdivisions inside LMR areas.
- Pattern Book Development Code (Codes SEPP Part 3BA).
- Codes SEPP / Housing SEPP amendments commencing 1 Feb 2027.
- DCP Chapter 5.1 (former Bankstown) and Chapter 5.2 basement controls.
- Aircraft noise (cl 6.7) and flood mapping, common in the LGA.
