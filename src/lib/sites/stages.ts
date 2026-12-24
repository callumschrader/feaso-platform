/**
 * Site stages (Package A2). Pure, tested.
 *
 *   screening → full → prior_to_offer → offer → acquired
 *   not_proceeding from any stage; reopened by moving the stage back.
 *
 * A move to a later stage passes every gate on the way from the Quick screen
 * to it, except the ones the site has already passed (it's moving forward from
 * its current stage). Moving back never passes a gate. A site that isn't
 * proceeding moves from the stage it was archived at (A3, `movesFrom` in
 * archive.ts), so restoring it there passes no gate; when that stage isn't
 * known it has passed nothing.
 *
 * The working mode follows the stage: the Quick screen is the quick page,
 * every later stage the full one. Not proceeding leaves the mode as it was.
 */

export const SITE_STATUSES = ["screening", "full", "prior_to_offer", "offer", "acquired", "not_proceeding"] as const;
export type SiteStatus = (typeof SITE_STATUSES)[number];

/** The stages in order (not proceeding is off the line). */
export const STAGE_LINE: readonly SiteStatus[] = ["screening", "full", "prior_to_offer", "offer", "acquired"];

export const STAGE_LABELS: Record<SiteStatus, string> = {
  screening: "Quick screen",
  full: "Full feasibility",
  prior_to_offer: "Prior to offer",
  offer: "Offer made",
  acquired: "Acquired",
  not_proceeding: "Not proceeding",
};

export type GateKey = "quick" | "full" | "offer";

/** The gate you pass to reach a stage: Quick screen → Full feasibility, Full feasibility → Prior to offer, Prior to offer → Offer made (C3). */
export const GATE_INTO: Partial<Record<SiteStatus, GateKey>> = { full: "quick", prior_to_offer: "full", offer: "offer" };

export function isSiteStatus(v: string): v is SiteStatus {
  return (SITE_STATUSES as readonly string[]).includes(v);
}

/** Position on the line; -1 for not proceeding or an unknown value. */
export function stageIndex(status: string): number {
  return STAGE_LINE.indexOf(status as SiteStatus);
}

/** The gates a move from `from` to `to` must pass, in order. Empty when moving back or sideways. */
export function gatesCrossed(from: string, to: SiteStatus): GateKey[] {
  const target = stageIndex(to);
  if (target < 0) return [];
  const start = stageIndex(from);
  if (start >= target) return [];
  return STAGE_LINE.slice(Math.max(start, 0) + 1, target + 1).flatMap((s) => GATE_INTO[s] ?? []);
}

/** The next stage on the line; null at the end or when not proceeding. */
export function nextStage(status: string): SiteStatus | null {
  const i = stageIndex(status);
  return i < 0 || i >= STAGE_LINE.length - 1 ? null : STAGE_LINE[i + 1];
}

/** The working mode a stage opens in; null leaves it as it is. */
export function modeFor(status: SiteStatus): "quick" | "full" | null {
  if (status === "not_proceeding") return null;
  return status === "screening" ? "quick" : "full";
}
