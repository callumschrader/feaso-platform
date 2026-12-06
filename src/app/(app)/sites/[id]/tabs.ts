/** Full-analysis tabs (shared by the server page and the client workspace). */
export const TABS = [
  ["research", "Research"],
  ["site", "Site & planning"],
  ["product", "Product"],
  ["sales", "Sales"],
  ["costs", "Costs"],
  ["finance", "Finance"],
] as const;
export type Tab = (typeof TABS)[number][0];
