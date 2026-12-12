/**
 * Where things live on a site (Package A1). Pure, tested.
 *
 *   /sites/[id]                 overview
 *   /sites/[id]/quick           quick screen (editor or read-only)
 *   /sites/[id]/full?tab=…      full analysis tabs (A2 turns these into steps)
 *   /sites/[id]/research        planning lookup and Claude research
 *
 * Old links (/sites/[id]?tab=x) still work: `legacyTabHref` says where they go.
 */

export type FullTab = "site" | "product" | "sales" | "costs" | "finance";
export const FULL_TABS: readonly FullTab[] = ["site", "product", "sales", "costs", "finance"];

const base = (id: string) => `/sites/${encodeURIComponent(id)}`;
const hash = (anchor?: string) => (anchor ? `#${anchor}` : "");

export const siteHref = (id: string) => base(id);
export const quickHref = (id: string, anchor?: string) => `${base(id)}/quick${hash(anchor)}`;
export const fullHref = (id: string, tab: FullTab = "site", anchor?: string) => `${base(id)}/full?tab=${tab}${hash(anchor)}`;
export const researchHref = (id: string, anchor?: string) => `${base(id)}/research${hash(anchor)}`;

/** The working view for the site's mode: the quick screen, or the full analysis. */
export function workHref(id: string, mode: string | null | undefined): string {
  return mode === "full" ? fullHref(id) : quickHref(id);
}

export function readFullTab(v: string | string[] | undefined): FullTab {
  const t = Array.isArray(v) ? v[0] : v;
  return (FULL_TABS as readonly string[]).includes(t ?? "") ? (t as FullTab) : "site";
}

/** /sites/[id]?tab=x (before A1) → its new home; null when there's no tab (the overview). */
export function legacyTabHref(id: string, tab: string | string[] | undefined): string | null {
  const t = Array.isArray(tab) ? tab[0] : tab;
  if (!t) return null;
  if (t === "research") return researchHref(id);
  if ((FULL_TABS as readonly string[]).includes(t)) return fullHref(id, t as FullTab);
  return null;
}

/** A stable anchor for a checklist item ("Flood planning" → "field-check-flood-planning"). */
export function checkAnchor(item: string): string {
  const slug = item
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `field-check-${slug || "item"}`;
}

/** Where a site value is fixed. Site area and frontage are on the quick screen in quick mode; everything else on Site & planning. */
export function fieldHref(id: string, mode: string | null | undefined, field: string): string {
  if (mode !== "full") {
    if (field === "siteArea") return quickHref(id, "q-area");
    if (field === "frontage") return quickHref(id, "q-frontage");
    if (field === "permissibility") return quickHref(id, "q-permit");
    if (field === "purchase") return quickHref(id, "q-purchase");
  }
  if (field === "purchase") return fullHref(id, "costs", "cost-purchase");
  if (field === "permissibility") return fullHref(id, "site", "site-permit");
  if (field.startsWith("check:")) return fullHref(id, "site", checkAnchor(field.slice(6)));
  const META_INPUT: Record<string, string> = { zone: "site-zone", council: "site-council", lotDp: "site-lot_dp", pathway: "site-pathway", address: "site-address" };
  if (META_INPUT[field]) return fullHref(id, "site", META_INPUT[field]);
  if (field === "location") return fullHref(id, "site");
  return fullHref(id, "site", `field-${field}`);
}
