/**
 * The overview's "Continue: <stage → step>" button (owner, 2 Jan 2027): the
 * site's current stage, and the first thing on it that isn't resolved. Worked
 * out from the same To resolve items and gates as everything else. Pure, tested.
 */
import type { Gate } from "./gates.ts";
import { FULL_STEPS, fullHref, isFullStep, priorHref, quickHref, researchHref, stepCounts, STEP_LABELS } from "./routes.ts";
import { STAGE_LABELS, type GateKey } from "./stages.ts";
import type { ToResolve } from "./to-resolve.ts";

export type Continue = { label: string; href: string };

/** Prior to offer's sections, by the anchor its gate items link to. */
const PRIOR_SECTION: Record<string, string> = {
  documents: "Documents",
  contributions: "Contributions",
  "lender-terms": "Lender terms",
  quotes: "Quotes",
  "street-survey": "Street lot survey",
  flood: "Flood",
  "offer-pack": "Offer pack",
};

const to = (stage: string, step: string | null, href: string): Continue => ({ label: step ? `${stage} → ${step}` : stage, href });

/**
 * `gates`: for editors only (a reader's bundle can't judge them). Null when
 * there's nowhere to go on to: acquired, not proceeding, or an offer made and
 * a reader who can't see the pack.
 */
export function continueTo(id: string, status: string, resolve: ToResolve, gates: Record<GateKey, Gate> | null): Continue | null {
  if (status === "screening") {
    const first = gates?.quick.items.find((i) => i.state === "open");
    const href = first?.items[0]?.href ?? first?.href;
    // Only onto the Quick screen itself: its gate can also point at the Research page.
    return to(STAGE_LABELS.screening, null, href?.startsWith(quickHref(id)) ? href : quickHref(id));
  }
  if (status === "full") {
    const counts = stepCounts(resolve.items);
    const step = FULL_STEPS.find((s) => counts[s] > 0);
    if (step) return to(STAGE_LABELS.full, STEP_LABELS[step], fullHref(id, step));
    // Every step is clear: what else holds the gate (research not run, too few sales), else the review.
    const held = gates?.full.items.find((i) => i.state === "open" && i.href);
    if (held?.href?.startsWith(researchHref(id))) return to(STAGE_LABELS.full, "Research", held.href);
    const at = held?.href?.match(/\/full\/([a-z]+)/)?.[1];
    return isFullStep(at) ? to(STAGE_LABELS.full, STEP_LABELS[at], held!.href!) : to(STAGE_LABELS.full, STEP_LABELS.finance, fullHref(id, "finance"));
  }
  if (status === "prior_to_offer") {
    const held = gates?.offer.items.find((i) => i.state === "open" && i.href?.startsWith(`${priorHref(id)}#`));
    const section = held && PRIOR_SECTION[held.href!.split("#")[1]];
    return to(STAGE_LABELS.prior_to_offer, section ?? null, section ? held!.href! : priorHref(id));
  }
  if (status === "offer" && gates) return to(STAGE_LABELS.offer, "Offer pack", priorHref(id, "offer-pack"));
  return null;
}
