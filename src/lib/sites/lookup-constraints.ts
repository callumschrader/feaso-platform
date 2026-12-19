/**
 * The site's constraints after research (5c-2.9): the web research's own
 * findings, completed from the planning lookup. Pure, tested.
 *
 * - Roads come from the lookup's road network. A motorway, primary or
 *   arterial road is found; a sub-arterial or distributor road may still be
 *   classified, so it stays open; local roads, lanes and below are not found.
 *   An unread or unmatched road is never shown as clear.
 * - A hazard mapped on the Planning Portal is found whatever the web says. One
 *   the map was read for fills in where the web settled nothing.
 * - Easements and trees can't be settled from the web: they are checks for
 *   before an offer (prior.ts) and appear here only if a page showed one.
 */
import type { Interpreted } from "../planning/interpret.ts";
import type { PlanningLookup } from "../planning/lookup.ts";
import { CONSTRAINT_ITEMS, WEB_CONSTRAINTS, type ConstraintKey } from "../research/prompt.ts";
import type { ResearchOutput } from "../research/validate.ts";

type Constraint = ResearchOutput["constraints"][number];

const CLASS: Record<number, string> = { 1: "a motorway", 2: "a primary road", 3: "an arterial road", 4: "a sub-arterial road", 5: "a distributor road", 6: "a local road", 7: "a service lane" };
const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

export function roadConstraint(lookup: PlanningLookup | null | undefined): Constraint {
  const open = (note: string): Constraint => ({ item: "roads", status: "not checked", note: `${note} Check Transport for NSW's schedule of classified roads and the s10.7 certificate.`, sourceUrl: null });
  const frontages = (lookup?.site?.analysis?.frontages ?? []).filter((f) => f.role !== "minor");
  if (!frontages.length) return open("The lookup has no road frontage for this site.");
  const sourceUrl = lookup?.site?.urls?.[2] ?? null;
  const say = (fs: typeof frontages) => fs.map((f) => `${title(f.road)} as ${CLASS[f.hierarchy!] ?? "a minor way"}`).join(" and ");
  const major = frontages.filter((f) => f.majorRoad);
  if (major.length) {
    const named = major.every((f) => typeof f.hierarchy === "number") ? `The NSW road network classes ${say(major)}.` : `${major.map((f) => title(f.road)).join(" and ")} is a major road on the NSW road network.`;
    return { item: "roads", status: "found", note: `${named} Check access and road widening.`, sourceUrl, from: "lookup" };
  }
  if (frontages.some((f) => typeof f.hierarchy !== "number")) return open("The road network gave no class for a road this site adjoins.");
  const maybe = frontages.filter((f) => f.hierarchy! <= 5);
  if (maybe.length) return { ...open(`The NSW road network classes ${say(maybe)}, which may be a classified road.`), sourceUrl, from: "lookup" };
  return { item: "roads", status: "not found", note: `The NSW road network classes ${say(frontages)}. Road widening isn't shown on it.`, sourceUrl, from: "lookup" };
}

export function settleConstraints(web: readonly Constraint[], lookup: PlanningLookup | null | undefined, found: Pick<Interpreted, "checklist"> | null | undefined): Constraint[] {
  const by = new Map(web.map((c) => [c.item, c]));
  const out: Constraint[] = WEB_CONSTRAINTS.map((item) => {
    const mine = by.get(item) ?? { item, status: "not checked" as const, note: "", sourceUrl: null };
    const map = found?.checklist.find((c) => c.item === CONSTRAINT_ITEMS[item]);
    if (map?.status === "Needs review" && mine.status !== "found") return { item, status: "found", note: map.note, sourceUrl: map.sourceUrl, from: "lookup" };
    // No landslide map says little about slope or fill, so that one stays open.
    if (map && mine.status === "not checked" && item !== "slope") return { item, status: "not found", note: map.note, sourceUrl: map.sourceUrl, from: "lookup" };
    return mine;
  });
  const road = roadConstraint(lookup);
  const webRoad = by.get("roads");
  out.push(road.status === "not checked" && webRoad?.status === "found" ? webRoad : road);
  for (const k of ["easements", "trees"] as ConstraintKey[]) if (by.get(k)?.status === "found") out.push(by.get(k)!);
  return out;
}
