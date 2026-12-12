import type { FullTab } from "@/lib/sites/routes";

/** Full-analysis tabs (shared by the server pages and the client workspace). Research has its own page (Package A1). */
export const TABS: readonly (readonly [FullTab, string])[] = [
  ["site", "Site & planning"],
  ["product", "Product"],
  ["sales", "Sales"],
  ["costs", "Costs"],
  ["finance", "Finance"],
] as const;
export type Tab = FullTab;
