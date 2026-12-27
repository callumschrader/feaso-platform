/**
 * Where things live on a site (Package A1). Pure, tested.
 *
 *   /sites/[id]                 overview
 *   /sites/[id]/quick           quick screen (editor or read-only)
 *   /sites/[id]/full/[step]     full feasibility steps (A2; order D3): site, pathway, product, sales, costs, finance
 *   /sites/[id]/prior           prior to offer; /prior/[runId] reviews one document's findings (C1)
 *   /sites/[id]/research        planning lookup and Claude research
 *
 * Old links still work: /sites/[id]?tab=x (before A1) and /sites/[id]/full?tab=x
 * (A1) redirect; `legacyTabHref` says where they go.
 */

export type FullStep = "pathway" | "site" | "product" | "sales" | "costs" | "finance";
/** The pathway follows the planning facts it's worked out from (owner, 27 Dec 2026). */
export const FULL_STEPS: readonly FullStep[] = ["site", "pathway", "product", "sales", "costs", "finance"];
const FIRST_STEP = FULL_STEPS[0];
export const STEP_LABELS: Record<FullStep, string> = {
  pathway: "Pathway",
  site: "Site and planning",
  product: "Product",
  sales: "Sales",
  costs: "Costs",
  finance: "Finance and review",
};

const base = (id: string) => `/sites/${encodeURIComponent(id)}`;
const hash = (anchor?: string) => (anchor ? `#${anchor}` : "");

export const siteHref = (id: string) => base(id);
export const quickHref = (id: string, anchor?: string) => `${base(id)}/quick${hash(anchor)}`;
export const fullHref = (id: string, step: FullStep = FIRST_STEP, anchor?: string) => `${base(id)}/full/${step}${hash(anchor)}`;
export const priorHref = (id: string, anchor?: string) => `${base(id)}/prior${hash(anchor)}`;
/** Reviewing what one document said (C1). */
export const documentHref = (id: string, runId: string) => `${base(id)}/prior/${encodeURIComponent(runId)}`;
export const researchHref = (id: string, anchor?: string) => `${base(id)}/research${hash(anchor)}`;

/** The working view for the site's mode: the quick screen, or the full feasibility (from its first step). */
export function workHref(id: string, mode: string | null | undefined): string {
  return mode === "full" ? fullHref(id) : quickHref(id);
}

export function isFullStep(v: string | undefined): v is FullStep {
  return (FULL_STEPS as readonly string[]).includes(v ?? "");
}

/** The steps either side of one (null at the ends). */
export function stepNeighbours(step: FullStep): { back: FullStep | null; next: FullStep | null } {
  const i = FULL_STEPS.indexOf(step);
  return { back: FULL_STEPS[i - 1] ?? null, next: FULL_STEPS[i + 1] ?? null };
}

/** /sites/[id]?tab=x (before A1) or /sites/[id]/full?tab=x (A1) → its new home; null when there's no tab. */
export function legacyTabHref(id: string, tab: string | string[] | undefined): string | null {
  const t = Array.isArray(tab) ? tab[0] : tab;
  if (!t) return null;
  if (t === "research") return researchHref(id);
  if (isFullStep(t)) return fullHref(id, t);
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

/**
 * The planning lookup's panel (`planning`), its differences or its findings:
 * on the quick screen in quick mode, else on Research.
 */
export function planningHref(id: string, mode: string | null | undefined, anchor: "planning" | "planning-differences" | "planning-findings" = "planning"): string {
  return mode === "full" ? researchHref(id, anchor) : quickHref(id, anchor);
}

/** Where a site value is fixed. Address, zone, site area, frontage, permissibility and price are on the quick screen in quick mode; everything else on Site & planning. */
export function fieldHref(id: string, mode: string | null | undefined, field: string): string {
  if (mode !== "full") {
    if (field === "siteArea") return quickHref(id, "q-area");
    if (field === "frontage") return quickHref(id, "q-frontage");
    if (field === "permissibility") return quickHref(id, "q-permit");
    if (field === "purchase") return quickHref(id, "q-purchase");
    if (field === "address") return quickHref(id, "q-address");
    if (field === "zone") return quickHref(id, "q-zone");
  }
  if (field === "purchase" || field === "contrib") return fullHref(id, "costs", `cost-${field}`);
  if (field === "permissibility") return fullHref(id, "site", "site-permit");
  if (field.startsWith("check:")) return fullHref(id, "site", checkAnchor(field.slice(6)));
  return fullHref(id, "site", fieldAnchor(field));
}

/** The editor's inputs for these site values. The read-only view puts the same ids on its rows. */
const FIELD_ANCHOR: Record<string, string> = { zone: "site-zone", council: "site-council", lotDp: "site-lot_dp", pathway: "site-pathway", address: "site-address", permissibility: "site-permit" };

/** The anchor of a site value's row or input on the Site and planning step. */
export function fieldAnchor(field: string): string {
  return FIELD_ANCHOR[field] ?? `field-${field}`;
}

/**
 * The full feasibility step a To resolve item's field belongs to, for the step
 * rail's counts. Null for items with no step (Claude research, the engine's
 * own reasons): they still count on the overview and at the gate.
 */
export function stepOfField(field: string): FullStep | null {
  if (field === "pathwayOptions") return "pathway";
  if (field === "sales") return "sales";
  if (field === "purchase" || field === "contrib") return "costs";
  if (field === "research" || field === "inputs" || field === "documents" || field === "contributions" || field === "quotes" || field === "lenderTerms") return null;
  return "site";
}

/** Open To resolve items per step (the step rail's counts; zero shows a tick). */
export function stepCounts(items: readonly { field: string }[]): Record<FullStep, number> {
  const out = Object.fromEntries(FULL_STEPS.map((s) => [s, 0])) as Record<FullStep, number>;
  for (const i of items) {
    const s = stepOfField(i.field);
    if (s) out[s] += 1;
  }
  return out;
}

/**
 * Where the Sites list opens a site (A3): its current stage, and in Full
 * feasibility the first step with something open (`step`, saved with the
 * results). Stages with no page of their own open the overview.
 */
export function openHref(id: string, status: string, step: FullStep | null): string {
  return status === "full" ? fullHref(id, step ?? FIRST_STEP) : (stageHref(id, status) ?? siteHref(id));
}

/**
 * The page a stage opens in the stage tracker (A2): Quick screen → the quick
 * screen, Full feasibility → its first step, Prior to offer → its page. Offer
 * made, Acquired and Not proceeding have no page of their own: null.
 */
export function stageHref(id: string, stage: string): string | null {
  if (stage === "screening") return quickHref(id);
  if (stage === "full") return fullHref(id);
  if (stage === "prior_to_offer") return priorHref(id);
  return null;
}
