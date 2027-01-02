# State rules for two dwellings: CDC (Low Rise Housing Diversity Code) and LMR (Housing SEPP)

Captured 12 Dec 2026 from documents Callum supplied:
- **Codes SEPP** (Exempt and Complying Development Codes) 2008, consolidated version current from **4 Dec 2026** (accessed 12 Dec 2026). Does not include the Planning System Reforms amendment (No 691) commencing 1 Feb 2027 – check that amendment when it starts.
- **SEPP (Housing) 2021**, consolidated version current from 9 Dec 2026. Does not include amendment No 692 commencing 1 Feb 2027.
- Low Rise Housing Diversity Design Guide for complying development (adopted by the Codes SEPP).
- DPIE summary tables for dual occupancies and terraces (Sep 2020).

**Rechecked 2 Jan 2027** against the versions of 16 and 18 Dec 2026 and both amendments (Nos 691 and 692). What changes on 1 February, clause by clause: `docs/research/state-rules-2027-02-01.md`. Notes marked "from 1 Feb 2027" below come from there.

**Status: the CDC and LMR rules below are read from the current legislation text → Confirmed** (except items marked VERIFY).

These are the shared rule packs `STATE-LRHDC` and `STATE-LMR` referred to in `pathway-engine-and-council-rule-packs.md`. They apply in every council; the council pack supplies the LEP values they point to.

---

## 1. Dual occupancy permitted in R2 everywhere (Housing SEPP s 166)
- Dual occupancies and semi-detached dwellings are permitted with consent in Zone R2 on all land to which Chapter 6 applies.
- Chapter 6 excludes (s 164): bushfire prone land; coastal vulnerability / wetland areas; land to which Chapter 5 (TOD) applies; **heritage items**; some regional LGAs; Hawkesbury-Nepean PMF land; **Georges River catchment land susceptible to the PMF in Canterbury-Bankstown** (and other LGAs); flood planning areas in listed regional LGAs; **ANEF 25+ / ANEC 20+**; land within 200 m of certain pipelines; Marsden Park North / West Schofields; land within 800 m of a deferred TOD station (Sch 12); Accelerated TOD precincts; the LMR Exclusion Map.
- Effect: dual occ is permissible in R2 even where the LEP prohibits it.
- **The text** (version from 16 Dec 2026) is in `docs/research/housing-sepp-ch6-extract.md`. s 166: "Development for the purposes of dual occupancies or semi-detached dwellings is permitted with development consent on land to which this chapter applies in Zone R2 Low Density Residential."
- **In the app (D3):** `excluded_land.chapter` in `STATE-LMR` lists s 164(a)–(m). Read from maps: bush fire, coastal wetlands and littoral rainforest, TOD sites, heritage items, Hawkesbury-Nepean and Georges River flood land, flood planning areas (listed councils only), ANEF 25+ (ANEC 20+), Accelerated TOD precincts. Schedule 12 stations (s 164(k): Cockle Creek, Punchbowl, Wiley Park) are measured in a straight line. Never answered by a map we read: pipelines (s 164(i)), so an s 166 answer is Unconfirmed until a person ticks it or an s10.7 says permitted.
- **Semi-detached** has no LMR route: ss 168 and 169 are for dual occupancies only.

## 2. LMR dual occupancy – non-refusal standards (Housing SEPP ss 163, 167–169)
**Where:** a "low and mid rise housing area" = land within **800 m walking distance** of land marked "Town Centre" on the Housing SEPP Town Centres Map, or of a public entrance to a station listed in Schedule 11. (Inner area = within 400 m; outer = 400–800 m.)

**Schedule 11 stations relevant to our areas:** Ashfield, Bankstown, Beverly Hills, **Bexley North**, Croydon, **Dulwich Hill**, **Marrickville**, Petersham, Regents Park, St Peters, Stanmore, **Turrella**, Arncliffe, Banksia, Lilyfield light rail. (Sch 11 has 59 stations; it is a closed list. The Department's other "station and town centre" entries are measured from the Town Centres Map.)

**Dual occupancy, zones R1–R4 (s 168), DA route.** If these are met, council can't refuse on these grounds or ask for more:
| Standard | Value |
|---|---|
| Minimum lot size | 450 m² |
| Minimum lot width at the front building line | 12 m |
| Car parking (if no plan sets a maximum) | min 1 space per dwelling |
| Maximum FSR | **0.65:1** |
| Maximum height | 9.5 m |
- Landscaping: council must consider the Tree Canopy Guide for Low and Mid Rise Housing (Feb 2025).

**Subdivision of a dual occupancy (s 169), zones R1–R3:** applies "despite the provisions of another EPI". Only for consents granted on or after 28 Feb 2025, or DAs lodged from that date for the subdivision + dual occ together.
| Standard | Value |
|---|---|
| Dwellings per resulting lot | max 1 |
| Width of each lot at the front building line | ≥ 6 m |
| Access | lawful access and frontage to a public road; not a battle-axe lot |
| Area of each lot | **≥ 225 m²** |
- Torrens only (s 169 doesn't apply to strata).

**What this does:** inside an LMR area the LEP's lot sizes, frontages and FSR stop being the binding constraint for a dual occupancy DA. Example: 624 m² × 0.65 = ~406 m² vs 312 m² at the LEP's 0.5:1, with 225 m² lots and 6 m frontages.

### How the tool checks LMR status (data access tested 12 Dec 2026)
| Source | What it gives | Access |
|---|---|---|
| Planning Portal `layerintersect` (the API used for zoning etc.) | nothing on LMR | – |
| **NSW Planning GIS, production:** `mapprod3.environment.nsw.gov.au/arcgis/rest/services/Planning/SEPP_Housing_2021/MapServer` | layer 6 **Town Centres Map** (polygons with LABEL, commenced 28 Feb 2025); layers 3–5 TOD sites / accelerated / deferred areas | **Works** – public, queryable by attribute and by geometry. Test: no Town Centre labelled "Earlwood" |
| Same service, LMR Exclusion Map | exists as layer 9 on the department's *test* server only | not on production |
| **Department test server:** `maptest2.environment.nsw.gov.au/.../Planning/LMR_Stations_Centres_CatchmentLandZone/MapServer` | the viewer's layers: station precincts, centre precincts, TOD areas, and **"LMR Precinct WalkCatchShellGen RZones 20241016"** (the walking-catchment land, by zone) | **Unreliable** – test server, data dated Oct 2024, queries returned errors. Don't build on it |
| Department **LMR viewer** (Planning Portal) | the official answer, per site | manual check by the user |
| Council-made catchments (e.g. Randwick publishes a traced copy of the department's 800 m area) | indicative | per council only |
| Commercial (Landchecker has an LMR layer) | official layer, paid | not used |

**Tool logic:**
1. Query the production Town Centres layer within ~1.2 km of the site, plus the Sch 11 station entrances (station entrance coordinates: TfNSW open data – to source).
2. Straight-line distance to the nearest centre boundary / station entrance > 800 m → **Outside (Confirmed)**. Straight line can't be shorter than the walk, so this is safe.
3. ≤ 800 m straight line → **"Couldn't check – walking distance needed"**. Either compute the walk on a road/footpath network (OpenStreetMap routing), or the user checks the LMR viewer and records the result.
4. User entry from the LMR viewer is stored as Confirmed with the date checked; it overrides the computed screen.
5. Exclusions still apply even inside the catchment (§1 list, LMR Exclusion Map).

## 3. CDC dual occupancy – Low Rise Housing Diversity Code (Codes SEPP Part 3B), current text
**Applies in Canterbury-Bankstown and Inner West:** both were "deferred areas" under cl 3B.63, which ceased on 1 July 2020. **No council-specific variation** to Part 3B for either LGA in Schedule 4 (variations exist only for e.g. Blue Mountains, where the LEP FSR replaces cl 3B.10).

| Standard | Current text | Clause |
|---|---|---|
| What's covered | erection/alteration of a 1 or 2 storey dual occupancy (no dwelling above another), conversion of a house to a dual occ, related attached/detached development | 3B.1(1) |
| Zone / access | lot in RU5, R1, R2 or R3, with lawful access to a public road on completion | 3B.1(3) |
| Not covered | battle-axe lot; building over a **registered easement**; lot with a secondary dwelling or group home; roof terraces; garage alterations forward of the building line; unsewered land; land identified as susceptible to landslide risk in an EPI | 3B.2 |
| **Min parent lot** | **greater of 400 m² and the LEP's dual occ minimum – the Housing SEPP LMR 450 m² standard is expressly ignored** (CB Area 2 → 600 m²; Area 1 → 500/700 m²) | 3B.8(1) |
| Min width at the building line | 15 m; **12 m if the car parking is accessed only from a secondary road, parallel road or lane**. From 1 Feb 2027 the council may allow 12 to 15 m with front parking (variation certificate) | 3B.8(2), Sch 12 cl 1 and 19 |
| Width of each dwelling | 6.5 m with parking from a primary road, otherwise 5 m. **From 1 Feb 2027** 6.5 m only if the lot is also 15 m or wider | 3B.13(4) |
| Gap between detached dwellings | 3 m. **From 1 Feb 2027** 1.8 m up to 4.5 m high, 3 m above | 3B.13(3) |
| Height | 8.5 m above existing ground level. From 1 Feb 2027 up to 9 m with a variation certificate, within the LEP height | 3B.9, Sch 12 cl 2 |
| **Max GFA (all buildings)** | parent lot 400–2,000 m²: **25% of lot + 300 m²**; > 2,000 m²: 800 m² | 3B.10 |
| Setbacks | primary road: average of nearby dwellings, else by lot size (4.5 m for 400–900 m²); side 0.9 m rising above 4.5 m height (lot width 12–24 m); rear 3 m up to 4.5 m height / **8 m above** (lot 400–900 m²); lane 0 m for 7 m | 3B.11–3B.12 (values per Design Guide 2.1A) |
| Landscaped area | ≥ 50% of parent lot − 100 m²; ≥ 25% forward of the building line; ≥ 50% of the required area behind it | 3B.15 |
| Parking | ≥ 1 space per dwelling | 3B.18 |
| Garage doors facing the road | lot width 15–20 m: max 6 m total; 20–25 m: 9.2 m | Design Guide 2.1N |

**GFA definition (cl 1.5, applies to Part 3B):** measured to the internal face of external walls at 1.4 m above floor, including habitable rooms in a basement or attic, but **excluding**: basement storage, vehicle access, loading, garbage and services; **1 car space per dwelling including its access, up to 18 m²**; terraces/balconies with outer walls < 1.4 m; voids; common stairs/lifts.
- So a double garage counts ~18 m² per dwelling against GFA. Model CDC dual occs with single garages, or deduct the second space.

**Land where no CDC is possible (cl 1.17A, 1.19(1)):** heritage items (LEP or State Register) or land subject to an interim heritage order; **heritage conservation areas** (incl. draft HCAs); land reserved for a public purpose; **acid sulfate soils Class 1 or 2**; significantly contaminated land; land in ANEF 25+; buffer, river front, ecologically or environmentally sensitive areas; coastal hazard land; foreshore areas; critical habitat; unsewered land; special areas under the Water NSW Act; development needing another authority's concurrence. Bushfire land and flood control lots have their own standards (3B.4, 3B.5). On a flood control lot the council or a hydraulic engineer must certify the part built on isn't a flood storage area, floodway, flow path, high hazard area or high risk area.

**Torrens subdivision by CDC (cl 6.3, 6.4):**
- Only for a dual occ **that was itself approved by a CDC under this code** (either a later subdivision CDC, or one CDC covering the build and the subdivision). A DA-approved dual occ can't be subdivided by CDC.
- Each lot: 1 dwelling; zone RU5/R1/R2/R3; **≥ 6 m wide at the building line**; lawful access and frontage to a public road.
- Each lot's area ≥ **the minimum specified for subdivision of a dual occupancy in the EPI that applies** (CB: cl 4.1A(5) → **300 m²** in Area 2, 250/350 m² in Area 1; consistent with 44 Bayview's ~397/451 m² lots). 200 m² if no EPI specifies one.
  - VERIFY: whether the Housing SEPP s 169 225 m² (LMR areas) counts as such a minimum for a CDC subdivision. Cl 6.4 doesn't exclude the Housing SEPP (unlike cl 3B.8). Until confirmed, use the council figure.
- Dual occ must be permissible under an EPI (at the time the build CDC was issued).

**Also in the Codes SEPP:** Part 3BA **Pattern Book Development Code** – a further CDC route using the state's low-rise pattern book designs. Not modelled. It bars flood control lots altogether (cl 3BA.6(b)).

**Floor area can't be varied:** the 10% extra proposed in 2026 isn't in No 691.

## 4. Which route wins (two dwellings in R2), for the pathway engine
| | LEP DA (e.g. CB Area 2) | LMR DA | CDC |
|---|---|---|---|
| Where | anywhere | ≤ 800 m walk to a Sch 11 station or mapped Town Centre | anywhere not excluded (no HCA, heritage item, ASS 1–2, ANEF 25+, easement under the building, battle-axe) |
| Lot / width | council LEP + DCP (CB Area 2: 600 m², 15 m DCP) | 450 m², 12 m | max(400, LEP dual occ min), 15 m (12 m with lane/secondary-road parking) |
| Floor area | LEP FSR (CB: 0.5:1) | 0.65:1 | 25% of lot + 300 m² (1 car space excluded) |
| Torrens lots | council minimum (CB: 300 m²) | 225 m², 6 m | council dual occ subdivision minimum, 6 m |
| Height | LEP map | 9.5 m | 8.5 m, 2 storeys |
| Time / certainty | 4–7 months, merit | DA, but non-refusal standards | ~20 days, no merit; subdivision after OC |

Floor area per route at common lot sizes:
| Lot | 0.5:1 | LMR 0.65:1 | CDC 25% + 300 |
|---|---|---|---|
| 450 m² | 225 | 293 | 413 (CB: lot below 600 m² min → n/a) |
| 600 m² | 300 | 390 | 450 |
| 624 m² | 312 | 406 | 456 |
| 700 m² | 350 | 455 | 475 |
| 850 m² | 425 | 553 | 513 |
The CDC formula gives the most floor area up to 750 m² (where 0.65 × lot = 25% × lot + 300); above that, LMR's 0.65:1 overtakes it. The CDC's 8.5 m height, 2 storeys, setbacks and landscaped area may stop the full GFA fitting – the engine should cap GFA by a simple envelope check.

## 5. Applying this to current sites
- **43 Prince Edward Ave, Earlwood (~624 m², ~14 m frontage, mid-block, ASS Class 5, no HCA/heritage layer):** **outside any LMR area** (LMR viewer, checked by Callum 12 Dec 2026; no Earlwood town centre on the Town Centres Map). Mid-block lot with a single street frontage (Spatial Viewer), so no secondary-road parking → **CDC fails** the 15 m width. From 1 Feb 2027 it may qualify with a variation certificate, attached with one car space each. Route: **LEP DA** (0.5:1, ~312 m²) with a DCP frontage argument.
- **Marrickville precedents (59 Neville, Holmesdale):** Marrickville and Dulwich Hill stations are on Schedule 11, so LMR may apply there – run the LMR check. Check for HCAs, which rule out the CDC route. The semi-detached pathway (0.8:1 per lot) still gives more floor area than LMR 0.65:1.
