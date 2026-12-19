/**
 * Prior to offer (Package A2 placeholder; Package C makes it a checklist).
 * Pure, tested: the due-diligence items from docs/decisions/ux-principles-and-stages.md,
 * and the checks the best pathway option leaves for before an offer.
 */
import type { PathwayEvaluation } from "../pathways/types.ts";

export const PRIOR_ITEMS: readonly string[] = [
  "s10.7 certificate: upload and read as the authority",
  "Vendor's contract: title, deposited plan, 88B instrument, sewer diagram",
  "Contributions: the council's plan (or the Inner West defaults)",
  "Street lot survey",
  "Precedents in the street",
  "Lender terms",
  "Quotes: demolition (with a hazmat allowance) and build",
  "Pre-DA meeting notes",
  "Reports the DA is likely to need",
];

/** Constraints no website settles, and what answers them (5c-2.9): shown here and on the Research page, never researched. */
export const DOCUMENT_CHECKS: readonly { item: string; answeredBy: string }[] = [
  { item: "Easements, covenants and restrictions on title", answeredBy: "Title search, deposited plan and 88B instrument (in the vendor's contract), and the Sydney Water sewer diagram" },
  { item: "Street trees, and trees on or next to the site", answeredBy: "Site visit, the council's tree register and the survey" },
  { item: "Council flood and overland flow mapping (not on the Planning Portal)", answeredBy: "The s10.7 certificate or a council flood certificate" },
  { item: "Bushland next to the site (a planting buffer may be needed)", answeredBy: "Site visit, the council's vegetation mapping and the DCP's landscape chapter" },
];

/** The adopted option's own checks, else the best ranked one's (unmapped CDC exclusions, s10.7, rear parking); none when nothing is ranked. */
export function pathwayChecks(ev: PathwayEvaluation | null, adopted: string | null = null): { option: string; checks: string[] } | null {
  if (!ev || ev.state !== "evaluated" || !ev.ranking.length) return null;
  const best = ev.options.find((o) => o.key === (adopted ?? ev.ranking[0]));
  return best ? { option: best.label, checks: [...best.checks] } : null;
}
