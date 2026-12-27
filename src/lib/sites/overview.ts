/**
 * One-line summaries for the site overview's collapsed sections, and the
 * summary card's "why" line (Package A1). Pure, tested.
 */
import { packsOf } from "../rules/versions.ts";
import { adoptedOf, configForSite } from "./adopted.ts";
import { devTypeOf } from "./dev-types.ts";
import { controlKeysFor, readControls, siteAllowances } from "./engine-request.ts";
import { formatUpdated } from "./labels.ts";
import { money, monthsText } from "./format.ts";
import { pathwayEvaluation, pathwayLines } from "./pathways.ts";
import { fsrOptions, fsrText } from "./planning-view.ts";
import type { StoredResults } from "./results.ts";
import { priceOverrideOf, requestPrice } from "./sale-price.ts";
import type { SiteBundle } from "./types.ts";

export type SectionKey = "planning" | "product" | "sales" | "costs" | "finance" | "research";
export type SectionSummary = { key: SectionKey; title: string; line: string };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const join = (parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(" · ");

/** The adopted pathway (P4), else the development type in words. */
export function pathwayLabel(devType: string | null | undefined, adopted?: string | null): string {
  if (adopted) return adopted;
  if (devType === "townhouses") return "Townhouses";
  if (devType === "duplex") return "Dual occupancy";
  return "—";
}

export function sectionSummaries(bundle: SiteBundle, inputs: Record<string, unknown>, opts: { canReadResearch: boolean }): SectionSummary[] {
  const s = bundle.site;
  const devType = devTypeOf(bundle);
  const cfg = configForSite(bundle);
  const c = readControls(s.controls, packsOf(bundle));
  const ctl = (k: string, show: (v: number) => string) => {
    const e = c[k];
    if (e?.none) return k === "minLot" ? "no min lot" : null;
    if (typeof e?.value !== "number") return null;
    return `${show(e.value)}${e.accepted === false ? " (unconfirmed)" : ""}`;
  };
  const keys = controlKeysFor(bundle);
  // The semi-detached FSR sits beside the dual occupancy's: it's per lot, so it can differ (P2).
  const options = fsrOptions(bundle);
  const dual = options.find((o) => o.pathway === "dual_occ_torrens");
  const semi = options.find((o) => o.pathway === "semi_torrens");
  // Which pathway is best comes from every planning test and the RLV, never the FSR alone (P3).
  const pathway = pathwayLines(pathwayEvaluation(bundle));
  const adopted = adoptedOf(bundle);
  const fsrFor = devType !== "duplex" ? "" : adopted?.pathway === "semi_torrens" ? "semi-detached (per lot) " : "dual occupancy (whole site) ";
  const maxFSR = keys.includes("maxFSR") && ctl("maxFSR", (v) => `${fsrFor}FSR ${v}:1${dual && s.site_area_m2 ? `, ~${Math.round(s.site_area_m2 * v).toLocaleString("en-AU")} m²` : ""}`);
  const planning = join([
    s.zone?.trim() || "Zone not entered",
    keys.includes("maxHt") && ctl("maxHt", (v) => `height ${v} m`),
    maxFSR,
    semi && adopted?.pathway !== "semi_torrens" && `semi-detached (per lot) FSR ${fsrText(semi).replace(" · ", ", ")}`,
    keys.includes("minLot") && ctl("minLot", (v) => `min lot ${v.toLocaleString("en-AU")} m²`),
    adopted && `Adopted: ${adopted.label}`,
    (!adopted || pathway?.recommended !== adopted.key) && pathway?.best,
    ...(pathway?.unlocks ?? []),
  ]);

  const p = (bundle.scenario?.product && typeof bundle.scenario.product === "object" && !Array.isArray(bundle.scenario.product) ? bundle.scenario.product : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof p[k] === "string" && (p[k] as string).trim() ? (p[k] as string) : null);
  const product =
    devType === "townhouses"
      ? join([str("dwellings") && `${str("dwellings")} × ${str("beds") ?? "?"} bed`, str("layout"), str("title"), str("quality")])
      : join([str("beds") && `2 × ${str("beds")} bed`, str("type"), str("title"), str("quality")]);

  const included = bundle.sales.filter((x) => x.included).length;
  const override = priceOverrideOf(bundle.scenario);
  const scaled = requestPrice(bundle);
  const sales = join([
    `${bundle.sales.length} ${bundle.sales.length === 1 ? "comparable" : "comparables"}`,
    `${included} used in price`,
    override ? `price set at ${money(override)} each` : scaled ? `median-adjusted price ${money(scaled)} each` : null,
  ]);

  const allowances = siteAllowances(bundle);
  const riskCost = allowances.reduce((t, a) => t + a.cost, 0);
  const riskMonths = allowances.reduce((t, a) => t + a.months, 0);
  const purchase = num(inputs.purchase);
  const buildRate = num(inputs.buildRate);
  const costs = join([purchase ? `Purchase ${money(purchase)}` : "Purchase price not entered", buildRate ? `build ${money(buildRate)}/m²` : null, riskCost ? `risk allowances ${money(riskCost)}` : null]);

  const months = [num(inputs.mApprove), num(inputs.mBuild), num(inputs.mSell)];
  const finance = join([
    num(inputs.lvr) !== null && `LVR ${num(inputs.lvr)}%`,
    num(inputs.rate) !== null && `${num(inputs.rate)}%`,
    months.every((m) => m !== null) && `${months.join(" + ")} months${riskMonths ? `, +${monthsText(riskMonths)} risk allowance` : ""}`,
  ]);

  let research: string;
  if (!opts.canReadResearch) research = s.research_status === "done" ? "Researched" : "Not researched yet";
  else {
    const run = bundle.researchRun;
    const lookup = bundle.planning;
    const runPart = run ? (run.status === "running" ? "Research running" : `Research ${run.status === "failed" ? "failed" : "run"} ${formatUpdated(run.finished_at ?? run.started_at).split(",")[0]}`) : bundle.research ? "Earlier research (imported)" : "Not researched yet";
    const lookupPart = lookup ? `planning lookup ${formatUpdated(lookup.finished_at ?? lookup.started_at).split(",")[0]}` : null;
    research = join([runPart, lookupPart]);
  }

  return [
    { key: "planning", title: "Planning and controls", line: planning },
    { key: "product", title: "Product", line: product || cfg.scenarioName },
    { key: "sales", title: "Sales", line: sales },
    { key: "costs", title: "Costs", line: costs },
    { key: "finance", title: "Finance and programme", line: finance || "Defaults" },
    { key: "research", title: "Research", line: research },
  ];
}

/**
 * Why the verdict is what it is, in one line: "Held at Marginal by 2
 * unconfirmed values", "Purchase price is above the residual land value", or
 * the verdict's first reason.
 */
export function verdictWhy(results: StoredResults | null, mode: string): string | null {
  if (!results) return null;
  if (results.status === "incomplete") return "Can't calculate yet: values are missing";
  const v = mode === "full" ? results.full : results.quick;
  if (!v) return null;
  const unconfirmed = new Set((results.standards ?? []).filter((t) => t.status !== "fail").flatMap((t) => t.unconfirmed ?? [])).size;
  const sought = (results.standards ?? []).filter((t) => t.variation === "sought").length;
  if (mode === "full" && v.verdict === "marginal" && (unconfirmed || sought)) {
    const parts = [unconfirmed && `${unconfirmed} unconfirmed ${unconfirmed === 1 ? "value" : "values"}`, sought && `${sought} ${sought === 1 ? "variation" : "variations"} sought`].filter(Boolean);
    return `Held at Marginal by ${parts.join(" and ")}`;
  }
  return v.reasons[0] ?? null;
}
