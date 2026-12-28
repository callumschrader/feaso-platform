/** How a council's rules and contributions differ by area (Package D5c). Pure, tested; the browser uses it too. */
export const AREA_METHODS = ["none", "clause_map", "lep_maps", "suburbs"] as const;
export type AreaMethod = (typeof AREA_METHODS)[number];
export const AREA_LABELS: Record<AreaMethod, string> = {
  none: "One set of rules for the whole council",
  clause_map: "By area on the LEP's Clause Application Map, one draft for each area",
  lep_maps: "By area on the FSR Map or Lot Size Map",
  suburbs: "By areas on no map, such as a former council area",
};

/** `contributions`: the contributions plans (document ids) for this land only. Without it, an area the planning rules differ by. */
export type Area = { name: string; suburbs?: string[]; contributions?: string[]; part?: boolean };
export type ContributionsArea = Area & { suburbs: string[]; contributions: string[] };

export const ruleAreas = (areas: readonly Area[]): Area[] => areas.filter((a) => !a.contributions);
export const contributionsAreas = (areas: readonly Area[]): ContributionsArea[] => areas.filter((a): a is ContributionsArea => !!a.contributions && !!a.suburbs);

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The contributions areas a suburb is in: more than one where a plan covers only part of a suburb. */
export const areasIn = (areas: readonly Area[], suburb: string | null | undefined): ContributionsArea[] => (suburb ? contributionsAreas(areas).filter((a) => a.suburbs.some((s) => same(s, suburb))) : []);

/** Suburbs that two plans both cover in full, so nothing could say which applies. */
export function areaOverlaps(areas: readonly Area[]): string[] {
  const list = contributionsAreas(areas).filter((a) => !a.part);
  return list.flatMap((a, i) => list.slice(i + 1).flatMap((b) => a.suburbs.filter((s) => b.suburbs.some((x) => same(x, s))).map((s) => `${s} is in both ${a.name} and ${b.name}. Take it out of one, or mark the smaller as covering only part of its suburbs.`)));
}
