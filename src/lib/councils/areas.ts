/** How a council's rules differ by area (Package D5c). Data only: the browser uses it too. */
export const AREA_METHODS = ["none", "clause_map", "lep_maps", "suburbs"] as const;
export type AreaMethod = (typeof AREA_METHODS)[number];
export const AREA_LABELS: Record<AreaMethod, string> = {
  none: "One set of rules for the whole council",
  clause_map: "By area on the LEP's Clause Application Map, one draft for each area",
  lep_maps: "By area on the FSR Map or Lot Size Map",
  suburbs: "By areas on no map, such as a former council area",
};
