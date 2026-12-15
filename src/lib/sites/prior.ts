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

/** The best ranked option's own checks (unmapped CDC exclusions, s10.7, rear parking); none when nothing is ranked. */
export function pathwayChecks(ev: PathwayEvaluation | null): { option: string; checks: string[] } | null {
  if (!ev || ev.state !== "evaluated" || !ev.ranking.length) return null;
  const best = ev.options.find((o) => o.key === ev.ranking[0]);
  return best ? { option: best.label, checks: [...best.checks] } : null;
}
