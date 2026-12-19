/**
 * Whether a site fronts a road the council's DCP gives a deeper front setback
 * (Canterbury-Bankstown Ch 5.2 s3.5 C1). Pure, tested.
 *
 * Roads are matched by name. Some apply to one stretch only, and a name can't
 * say which, so a match always asks for the street section to be confirmed.
 * Only the primary frontage changes the setback: a side or rear street on the
 * list is noted.
 */
import { roadKey, type BoundaryAnalysis } from "../planning/boundaries.ts";
import type { RulePack } from "./types.ts";

export type SiteRoads = { primary: string[]; other: string[]; /** The matched address, used only when the lookup found no frontage. */ address: string | null };

export type MajorRoad = { road: string; setback: number; /** False: a side or rear street, so the front setback stays. */ front: boolean; text: string };

export function siteRoads(analysis: Pick<BoundaryAnalysis, "frontages"> | null | undefined, address: string | null): SiteRoads {
  const fs = (analysis?.frontages ?? []).filter((f) => f.role !== "minor");
  return { primary: fs.filter((f) => f.role === "primary").map((f) => f.road), other: fs.filter((f) => f.role !== "primary").map((f) => f.road), address };
}

export function majorRoadAt(pack: Pick<RulePack, "majorRoads">, roads: SiteRoads | null | undefined): MajorRoad | null {
  const list = pack.majorRoads;
  if (!list || !roads) return null;
  const on = (names: readonly string[]) => list.roads.find((r) => names.some((n) => roadKey(n) === roadKey(r.name)));
  // "24C WARDELL ROAD EARLWOOD" → "WARDELL ROAD EARLWOOD"
  const street = roads.address ? roadKey(roads.address.replace(/^.*?\d\S*\s+/, "")) : "";
  const first = on(roads.primary) ?? (roads.primary.length || !street ? undefined : list.roads.find((r) => `${street} `.startsWith(`${roadKey(r.name)} `)));
  const r = first ?? on(roads.other);
  if (!r) return null;
  const confirm = `Confirm the street section${r.section ? `: the list covers ${r.section} only` : ""}`;
  const text = first
    ? `${r.name} is on the council's major road list: ${list.setback} m front setback (${list.clause}). ${confirm}.`
    : `${r.name}, at the side or rear, is on the council's major road list (${list.clause}). The front setback here isn't changed. ${confirm}, and check the setback to that street.`;
  return { road: r.name, setback: list.setback, front: !!first, text };
}
