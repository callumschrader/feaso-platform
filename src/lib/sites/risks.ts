/**
 * Top risks and next actions for the site overview (Package A1). Pure, tested.
 *
 * Severity:
 *   HIGH    a failed standard with no variation; a checklist deal-breaker; not permitted; purchase price
 *           above the residual land value; a hazard the map couldn't check;
 *           results that can't be calculated
 *   MEDIUM  an unconfirmed value a standards test relies on; a variation
 *           sought; a hazard found on the map; no sales evidence; an
 *           checklist allowance not firmed up (on the Check later list, D4);
 *           possible duplicate sales
 *   LOW     everything else still to resolve (differences, other unconfirmed
 *           values, gaps, research not run)
 */
import { packsOf } from "../rules/versions.ts";
import { readPlanningRun } from "./planning-view.ts";
import type { StoredResults } from "./results.ts";
import { researchHref, workHref } from "./routes.ts";
import { ALLOWANCE_ITEM, PRICE_EVIDENCE_ITEM, type ToResolve, type ResolveItem } from "./to-resolve.ts";
import type { SiteBundle } from "./types.ts";
import { money } from "./format.ts";

export type Severity = "HIGH" | "MEDIUM" | "LOW";
export type Risk = { severity: Severity; text: string; href: string };

const RANK: Record<Severity, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

function severityOf(i: ResolveItem, reliedOn: Set<string>): Severity {
  if (i.id.startsWith("flags:fail:") || i.id.startsWith("flags:check:") || i.id === "flags:permissibility" || i.id.startsWith("flags:Purchase price")) return "HIGH";
  if (i.status === "Couldn't check" || i.id.startsWith("gaps:engine:")) return "HIGH";
  if (i.group === "unconfirmed" && reliedOn.has(i.field)) return "MEDIUM";
  if (i.id.startsWith("flags:")) return i.id.startsWith("flags:Address not yet") ? "LOW" : "MEDIUM";
  if (i.group === "duplicates") return "MEDIUM";
  return "LOW";
}

export function topRisks(bundle: SiteBundle, results: StoredResults | null, open: ToResolve, limit = 3): Risk[] {
  const reliedOn = new Set((results?.standards ?? []).flatMap((t) => t.unconfirmed ?? []));
  const risks: (Risk & { order: number })[] = [];
  let order = 0;
  const push = (severity: Severity, text: string, href: string) => risks.push({ severity, text, href, order: order++ });

  for (const i of open.items) {
    const sev = severityOf(i, reliedOn);
    let text = i.text;
    if (i.group === "unconfirmed" && reliedOn.has(i.field)) text = `${i.text}. The standards test relies on it`;
    if (i.status === "Couldn't check") text = `${i.text}: hazard unknown`;
    push(sev, text, i.href);
  }
  // Allowed for, so nothing to resolve, but still a risk until a quote or report firms it up.
  for (const i of open.checkLater) if (i.id.startsWith(ALLOWANCE_ITEM)) push("MEDIUM", i.text, i.href);
  // Hazards found on the map are risks without being "to resolve".
  for (const f of readPlanningRun(bundle.planning ?? null, packsOf(bundle))?.findings ?? []) {
    if (f.group === "hazards" && f.state === "found") push("MEDIUM", `${f.label}: found on the map`, researchHref(bundle.site.id, "planning-findings"));
  }

  return risks
    .sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.order - b.order)
    .slice(0, limit)
    .map(({ severity, text, href }) => ({ severity, text, href }));
}

export type Action = { label: string; href: string };

const shortLabel = (text: string) => text.split(": ")[0];

/**
 * The next 3 things to do, as buttons. Differences come first (one button for
 * all of them), then the riskiest items. With nothing open, the working view.
 */
export function nextActions(bundle: SiteBundle, results: StoredResults | null, open: ToResolve, limit = 3): Action[] {
  // Research waits for Full feasibility (owner, 2 Jan 2027): To resolve still lists it, but it isn't the next thing to do.
  const early = bundle.site.status === "screening";
  const reliedOn = new Set((results?.standards ?? []).flatMap((t) => t.unconfirmed ?? []));
  const out: { label: string; href: string }[] = [];
  const diffs = open.items.filter((i) => i.group === "differences");
  if (diffs.length) out.push({ label: `Review ${diffs.length} research ${diffs.length === 1 ? "change" : "changes"}`, href: diffs[0].href });

  const rest = open.items
    .filter((i) => i.group !== "differences" && !(early && i.id.startsWith("flags:Address not yet")))
    .map((i, n) => ({ i, n, sev: severityOf(i, reliedOn) }))
    .sort((a, b) => RANK[a.sev] - RANK[b.sev] || a.n - b.n);
  let duplicatesDone = false;
  let unconfirmedSales = 0;
  for (const { i } of rest) {
    if (out.length >= limit) break;
    if (i.group === "duplicates") {
      if (duplicatesDone) continue;
      duplicatesDone = true;
      out.push({ label: "Check possible duplicate sales", href: i.href });
    } else if (i.id === PRICE_EVIDENCE_ITEM) {
      out.push({ label: "Support the sale price with evidence", href: i.href });
    } else if (i.field === "sales" && i.group === "unconfirmed") {
      if (unconfirmedSales++) continue;
      const n = open.items.filter((x) => x.id.startsWith("unconfirmed:sale:")).length;
      out.push({ label: `Confirm ${n} research ${n === 1 ? "sale" : "sales"}`, href: i.href });
    } else if (i.group === "unconfirmed") {
      out.push({ label: `Confirm ${shortLabel(i.text).replace(/ [\d.,:]+( m²| m|:1)?$/, "")}`, href: i.href });
    } else if (i.status === "Couldn't check") {
      out.push({ label: "Look up the planning maps again", href: i.href });
    } else if (i.status === "Gap") {
      out.push({ label: i.id.startsWith("gaps:engine:") ? "Fill in what's missing" : `Enter ${shortLabel(i.text).toLowerCase()}`, href: i.href });
    } else if (i.id.startsWith("flags:Address not yet")) {
      out.push({ label: "Research the address", href: i.href });
    } else if (i.id.startsWith("flags:Purchase price")) {
      const rlv = results?.summary?.residualLandValue;
      out.push({ label: rlv ? `Review the price against ${money(rlv)}` : "Review the purchase price", href: i.href });
    } else {
      out.push({ label: `Review ${shortLabel(i.text)}`, href: i.href });
    }
  }
  // Same label twice (e.g. two gaps of one kind) adds nothing.
  const unique = out.filter((a, n) => out.findIndex((b) => b.label === a.label) === n).slice(0, limit);
  if (!unique.length) {
    const mode = bundle.scenario?.mode;
    unique.push({ label: mode === "full" ? "Open the full feasibility" : "Open the quick screen", href: workHref(bundle.site.id, mode) });
  }
  return unique;
}
