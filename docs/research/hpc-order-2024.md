# Housing and Productivity Contribution: which rate a two-dwelling site pays

Read 21 Dec 2026 for Package C2a. Sources:
- [HPC Order 2024, consolidated](https://planning.nsw.gov.au/sites/default/files/2026-09/epaa-housing-and-productivity-contribution-order-2024.pdf): cl 6–7, 11–13, Sch 1, Sch 2.
- [DPHI transition FAQ, June 2026](https://www.planning.nsw.gov.au/sites/default/files/2026-06/housing-and-productivity-contribution-special-infrastructure-contribution-transition-faq.pdf): Greater Sydney base component **$13,000 per new dwelling lot** and **$10,833 per new medium- or high-density dwelling**, "rates as at 1 July 2026 and subject to indexation" (quarterly, PPI Road and Bridge Construction NSW). The Planning Portal showed $12,974.62 and $10,812.18 at 1 January 2026.

## What the Order says
- **Classes** (cl 6): residential subdivision (not strata) and medium or high-density residential development, among others. Sch 1 lists **dual occupancy, semi-detached dwellings, attached dwellings and multi dwelling housing** as medium or high-density.
- **Medium-density units** (cl 13): dwellings the consent authorises, less retained dwellings, less existing vacant lots, which include a lot whose house the consent demolishes (cl 13(7)(b)). Knocking down one house for two dwellings is therefore **1 new dwelling**, about $10,833. The Order's own example: adding a dwelling beside an existing house to make a detached dual occupancy is 1.
- **Subdivision units** (cl 12): lots authorised, less existing potential dwelling lots, less excluded lots. A lot is excluded where **the consent authorises medium-density development on it** (cl 12(3)(c)), or where **medium-density accommodation is already on it when the application is made** and isn't being demolished (cl 12(3)(d)). Cl 12(4) adds that it doesn't matter if the subdivision means the accommodation is no longer medium density.
- **CDCs count as consents** (Sch 1 cl 5).

## Reading for each pathway (VERIFY)
| Pathway | Reading | HPC |
| --- | --- | --- |
| One DA or CDC: demolish, two dwellings, Torrens subdivision | 1 medium-density dwelling; both lots excluded under cl 12(3)(c) | ~$10,833 |
| CDC dual occupancy, then a separate Torrens subdivision after it's built | 1 medium-density dwelling at the CDC; at the subdivision both lots already hold the dual occupancy, so excluded under cl 12(3)(d) and (4) | ~$10,833, once |
| Subdivision first (vacant lots), dwellings later | 1 new dwelling lot at the subdivision; each later house is a dwelling house, not medium density | ~$13,000 |

**The precedents don't all agree with this reading.** 59 Neville St (Inner West, Nov 2025: demolition, Torrens subdivision and a semi-detached dwelling on each lot) paid $12,974.61, the **lot** rate. 19 Holmesdale St (Feb 2025) paid $10,623.63, which fits the medium-density rate with the transitional discount then in force. So the reading isn't settled. Ask the council, or check the consent's HPC condition, before relying on the lower figure.

## What the platform does (C2a)
- The itemised contributions list offers the medium-density rate (the owner's decision 2, 21 Dec 2026), from `src/lib/rules/data/hpc.json`, with the lot rate as an alternative and this note's caveat.
- The rule packs still use $13,000 (VERIFY) for the pathway evaluator. Changing them moves every option's residual land value and the pathway benchmark, so it's a separate change for the owner to approve.
