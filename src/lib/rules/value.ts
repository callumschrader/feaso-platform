/** Works out a rule's number for a site, and how the rule reads in words. Pure, tested. */
import type { Band, PackControl, Rule } from "./types.ts";

export type RuleContext = {
  siteArea?: number | null;
  /** The lot one dwelling stands on (semi-detached: each Torrens lot). */
  lotArea?: number | null;
  /** Bedrooms in each dwelling. */
  bedrooms?: number | null;
  lotSizeMap?: number | null;
  fsrMap?: number | null;
  heightMap?: number | null;
  /** The council pack's values, for state rules that point back to them. */
  council?: Partial<Record<PackControl, number | null>>;
};

export function bandValue(bands: readonly Band[], area: number): number | null {
  for (const b of bands) {
    if (b.upTo !== undefined ? area <= b.upTo : b.under !== undefined ? area < b.under : true) return b.value;
  }
  return null;
}

/** The rule's number, or null when it has none or something it needs isn't known. */
export function valueOf(rule: Rule, ctx: RuleContext): number | null {
  const v = rule.value;
  if (v.type === "number") return v.value;
  if (v.type === "text") return null;
  if (v.type === "bands") {
    const by = v.basis === "per_lot" ? ctx.lotArea : v.basis === "bedrooms" ? ctx.bedrooms : ctx.siteArea;
    return typeof by === "number" && by > 0 ? bandValue(v.bands, by) : null;
  }
  if (v.type === "linear") {
    const a = ctx.siteArea;
    if (typeof a !== "number" || (v.minLot !== undefined && a < v.minLot)) return null;
    if (v.maxLot !== undefined && a > v.maxLot) return v.above ?? null;
    return v.perM2 * a + v.plus;
  }
  const base =
    v.from === "lot_size_map"
      ? ctx.lotSizeMap
      : v.from === "fsr_map"
        ? ctx.fsrMap
        : v.from === "height_map"
          ? ctx.heightMap
          : ctx.council?.[v.from.slice("council:".length) as PackControl];
  const found = typeof base === "number" ? base : (v.fallback ?? null);
  if (found === null) return null;
  return v.atLeast !== undefined ? Math.max(v.atLeast, found) : found;
}

const show = (n: number, unit: string) => (unit === ":1" ? `${n}:1` : unit === "spaces" && n === 1 ? "1 space" : `${n.toLocaleString("en-AU")}${unit ? ` ${unit}` : ""}`);

const MAP_TEXT: Record<string, string> = {
  lot_size_map: "As the Lot Size Map",
  fsr_map: "As the Floor Space Ratio Map",
  height_map: "As the Height of Buildings Map",
};

/** The rule in words, e.g. "600 m²" or "Up to 150 m²: 1.1:1; …". */
export function ruleText(rule: Rule): string {
  const v = rule.value;
  const u = rule.unit;
  if (v.type === "number") return show(v.value, u);
  if (v.type === "text") return v.text;
  if (v.type === "bands" && v.basis === "bedrooms") return v.bands.map((b, i) => `${b.upTo !== undefined ? `Up to ${b.upTo}` : `${(v.bands[i - 1]?.upTo ?? 0) + 1} or more`} bedrooms: ${show(b.value, u)}`).join("; ");
  if (v.type === "bands") return v.bands.map((b) => `${b.upTo !== undefined ? `Up to ${b.upTo} m²` : b.under !== undefined ? `Under ${b.under} m²` : "Larger"}: ${show(b.value, u)}`).join("; ");
  if (v.type === "linear") {
    const tail = v.maxLot !== undefined && v.above !== undefined ? `; over ${v.maxLot.toLocaleString("en-AU")} m², ${show(v.above, u)}` : "";
    return `${v.perM2 * 100}% of the lot ${v.plus < 0 ? "less" : "plus"} ${show(Math.abs(v.plus), u)}${tail}`;
  }
  const atLeast = v.atLeast !== undefined ? `, at least ${show(v.atLeast, u)}` : "";
  const fallback = v.fallback !== undefined ? `, or ${show(v.fallback, u)} if none` : "";
  return `${MAP_TEXT[v.from] ?? "As the council's dual occupancy minimum"}${atLeast}${fallback}`;
}
