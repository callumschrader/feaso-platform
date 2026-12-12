# Decision: "Two dwellings" with a pathway choice (12 Dec 2026)

## Why
All four Inner West precedents were approved as **demolition + Torrens subdivision into 2 lots + one semi-detached dwelling per lot**, not as a dual occupancy. See `../research/precedents/`. Under that pathway:
- the FSR applies **per lot** from the "F" sliding scale (IWLEP 2022 cl 4.4(2C) applies it to dwelling houses, semi-detached and attached dwellings, NOT dual occupancy);
- there is no LEP or DCP minimum lot size in the former Marrickville area (the test is the street's lot pattern);
- the product is two Torrens titles.

Dual occupancy remains valid elsewhere (e.g. Canterbury-Bankstown cl 4.1A: 43 Prince Edward Ave) and as the Housing SEPP alternative (Low and Mid-Rise non-refusal standards: 450 m² / 12 m / 0.65:1 / 9.5 m).

## Decision (amends Callum's original change request below)
- **One product, "Two dwellings", with a pathway choice:**
  - **Semi-detached (Torrens):** 2 lots. The default for Inner West.
  - **Dual occupancy:** 1 lot. The current model; it keeps the existing benchmarks and pinned hashes unchanged.
- The screening rules suggest the likely pathway; the user can switch, and the site page compares both side by side.
- **Display rename only.** "Duplex" no longer appears as a product name in the UI (use "Semi-detached (Torrens)" / "Dual occupancy"); "duplex" stays as a search alias. **Do not rename internal identifiers or migrate dev_type** unless there's a strong reason; propose first.
- **No SEO work, meta keywords or 301 redirects:** the platform is private and invite-only. Keep any old in-app routes working.
- Version 1 product list: Two dwellings (Semi-detached (Torrens) / Dual occupancy), Townhouses.

## Semi-detached (Torrens) model (from the change request)
- **New site inputs:**
  - depth;
  - rear lane (Y/N);
  - classified road frontage (Y/N);
  - street tree in frontage (Y/N);
  - ANEF contour;
  - heritage item / conservation area;
  - former council area (Marrickville / Leichhardt / Ashfield).
- **Split:** lot area = site area / 2 and lot frontage = frontage / 2 by default, but allow unequal lots (precedents had 278.6 / 272.7 m²).
- **FSR per lot** from the sliding scale (land marked "F"):

  | Lot area (m²) | FSR |
  |---|---|
  | ≤ 150 | 1.1 |
  | 150–200 | 1.0 (VERIFY: Council applied 0.9 at ~193 m²) |
  | 200–250 | 0.9 |
  | 250–300 | 0.8 (confirmed 2022 and 2025) |
  | 300–350 | 0.7 |
  | 350–400 | 0.6 |
  | > 400 | 0.5 |

  Floor area per dwelling = lot area × FSR. Show the yield per dwelling and in total.
- **Height:** 9.5 m by default (editable).
- **Minimum lot size check:**
  - former Marrickville: none, with a performance test against the street's lot pattern (street lot survey table);
  - former Leichhardt / Ashfield: 200 m² minimum, with the flag "cl 4.6 variation needed; Local Planning Panel if > 10%".
- **Parking flag:** (classified road OR street tree in frontage) AND no rear lane gives "Risk: one dwelling without parking", and a user-set resale discount applies to that dwelling.
- **Rear lane** is a positive flag (rear parking, ancillary studio).
- **Secondary dwelling over the garage:** assume NOT approvable. Allow an "ancillary studio" only (no income, no kitchen).
- **Revenue and costs per dwelling** (2 separate titles), plus Torrens subdivision costs:
  - surveyor;
  - subdivision certificate (Council as Principal Certifier for subdivision works);
  - separate services and drainage per lot;
  - Sydney Water s73 for each lot.
- **POS check:** max(45 m², 20% of lot area), min dimension 3 m, ≥ 50% pervious (VERIFY the DCP wording).

## Statutory contributions (Inner West defaults; see `../research/contributions-inner-west.md`)
- **s7.11:** $20,000 per ADDITIONAL dwelling (existing house credited); $20,000 for a 2-lot scheme replacing one house. CPI-indexed to payment.
- **HPC:** ~$13,000 per additional dwelling (PPI-indexed). VERIFY against the current HPC Order.
- **Optional sensitivity:** uncapped s7.11 ~$45k per additional 3-bed dwelling.
- **Other items:** tree bond $10,000, Council security deposit $8k–$22.8k, long service levy 0.25%.

## Benchmarks and defaults
- DA timeframe 4–7 months; a pre-DA meeting step in the programme (recommended: it shortened 58 Livingstone).
- Expect 1–2 requests for further information.
- Reports likely needed: arborist, acoustic (ANEF 20–25, AS 2021), shadow diagrams (21 June + equinox), street lot-pattern table, BASIX, stormwater, waste management plan.
- Screening flags from the precedents:
  - historic boarding house registration (SEPP Housing affordable housing check);
  - neighbour trees overhanging (owner's consent);
  - east–west orientation (solar; equinox diagrams);
  - neighbour already non-compliant on solar.

## Precedent library
A "Precedents" table: address, DA number, council area, site area, frontage, lot areas and frontages, FSR approved, floor area per dwelling, parking outcome, approval route, timeframe, contributions, key issues. Seed it with:
- 19 Holmesdale St, Marrickville (DA/2024/0853);
- 21 Holmesdale St (DA201900267.01);
- 59 Neville St, Marrickville (DA/2025/0378);
- 58 Livingstone Rd, Petersham (DA/2022/0399).

## Acceptance
- No user-facing product name "Duplex" (alias only).
- Existing saved sites open correctly, as Dual occupancy (unchanged results) unless switched.
- The split-lot FSR calculation is tested against 58 Livingstone: 545 m² gives 2 × 272.5 m², × 0.8, = ~218 m² max per dwelling.
