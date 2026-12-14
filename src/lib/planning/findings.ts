/**
 * One line per value and hazard the planning lookup checks, each in exactly
 * one of four states (Phase 5a):
 *
 *   found     "Found on map"
 *   clear     "Not affected per map (confirm via s10.7)": a hazard layer was
 *             read and nothing is mapped at the site
 *   unmapped  "Not on the map — check the LEP/DCP or council": no usable
 *             value, several values, a layer that couldn't be read, or a
 *             value the map doesn't give
 *   unread    "Couldn't check — the map didn't load. Look up again.": the
 *             layer (or lot or boundary) query failed or never ran
 *
 * Only a hazard layer that was actually read can be "clear". A missing or
 * unread value is never shown as clear. Pure, tested.
 */
import { SITE_TYPE_TEXT, type BoundaryAnalysis } from "./boundaries.ts";
import type { Interpreted, LayerResult } from "./interpret.ts";
import { CHECKLIST_FOR, type LayerKey } from "./layers.ts";
import type { LmrScreen } from "./lmr.ts";

export type FindingState = "found" | "clear" | "unmapped" | "unread";

export const FINDING_STATE_TEXT: Record<FindingState, string> = {
  found: "Found on map",
  clear: "Not affected per map (confirm via s10.7)",
  unmapped: "Not on the map — check the LEP/DCP or council",
  unread: "Couldn't check — the map didn't load. Look up again.",
};

export type Finding = {
  /** The site field it relates to: zone, council, maxFSR, maxHt, minSub, lotDp, siteArea, check:<item>, or the layer key. */
  field: string;
  group: "controls" | "hazards";
  label: string;
  state: FindingState;
  /** The value found (controls only). */
  value: string | null;
  detail: string | null;
  url: string | null;
  /**
   * Replaces the state's usual wording for this row only, never with anything that reads as clear
   * (the low and mid-rise housing screen: "Couldn't check: walking distance needed").
   */
  stateText?: string;
};

export type FindingsInput = {
  layers: readonly LayerResult[];
  lot: { status: string; lotDp: string | null; url: string } | null;
  property: { status: string; areaM2: number | null; url: string } | null;
  /** Boundaries and road frontages (pathway engine P1); absent on older runs. */
  site?: { status: string; url: string; analysis: BoundaryAnalysis | null } | null;
  /** The low and mid-rise housing screen (P1); absent on older runs. */
  lmr?: { status: string; url: string; screen: LmrScreen | null } | null;
};

/** Setbacks shown for the width at the building line: the CDC's usual front setback and the Canterbury DCP's. */
export const WIDTH_SHOWN_AT_M = [4.5, 6] as const;

const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());


const HAZARDS: { key: LayerKey; label: string; field: string | null }[] = [
  ...(Object.entries(CHECKLIST_FOR) as [LayerKey, string][]).map(([key, item]) => ({ key, label: item, field: `check:${item}` })),
  { key: "coastalEnvironment", label: "Coastal environment area", field: null },
  { key: "coastalUse", label: "Coastal use area", field: null },
];

const fmt = (n: number, unit: string) => (unit === ":1" ? `${n}:1` : `${n.toLocaleString("en-AU")}${unit}`);

export function mapFindings(input: FindingsInput, found: Interpreted): Finding[] {
  const by = new Map(input.layers.map((l) => [l.key, l]));
  const gap = (field: string) => found.gaps.find((g) => g.field === field)?.note ?? null;
  const out: Finding[] = [];

  const control = (field: "zone" | "council" | "maxFSR" | "maxHt" | "minSub" | "localProvisions", label: string, layerKey: LayerKey, unit = "") => {
    const layer = by.get(layerKey);
    const v = found[field];
    if (v) {
      out.push({ field, group: "controls", label, state: "found", value: typeof v.value === "number" ? fmt(v.value, unit) : v.value, detail: v.note ?? null, url: v.sourceUrl });
      return;
    }
    if (!layer || layer.status === "failed") {
      out.push({ field, group: "controls", label, state: "unread", value: null, detail: null, url: layer?.url ?? null });
      return;
    }
    const why = gap(field) ?? (field === "council" ? "The zoning layer didn't name the LEP." : null);
    out.push({ field, group: "controls", label, state: "unmapped", value: null, detail: why, url: layer.url });
  };

  control("zone", "Zoning", "zoning");
  control("council", "Council / LEP", "zoning");
  control("maxFSR", "Mapped FSR", "fsr", ":1");
  control("maxHt", "Max height", "height", " m");
  control("minSub", "Min subdivision lot size", "lotSize", " m²");

  const lot = input.lot;
  out.push(
    lot?.status === "found" && lot.lotDp
      ? { field: "lotDp", group: "controls", label: "Lot / DP", state: "found", value: lot.lotDp, detail: null, url: lot.url }
      : !lot || lot.status === "failed"
        ? { field: "lotDp", group: "controls", label: "Lot / DP", state: "unread", value: null, detail: null, url: lot?.url ?? null }
        : { field: "lotDp", group: "controls", label: "Lot / DP", state: "unmapped", value: null, detail: "No lot was found at the address point.", url: lot.url },
  );
  const prop = input.property;
  out.push(
    prop?.status === "found" && prop.areaM2
      ? { field: "siteArea", group: "controls", label: "Site area", state: "found", value: fmt(prop.areaM2, " m²"), detail: "Calculated from the property boundary, not a survey.", url: prop.url }
      : !prop || prop.status === "failed"
        ? { field: "siteArea", group: "controls", label: "Site area", state: "unread", value: null, detail: null, url: prop?.url ?? null }
        : { field: "siteArea", group: "controls", label: "Site area", state: "unmapped", value: null, detail: "No property boundary was found at the address point.", url: prop.url },
  );

  // Pathway engine P1: Clause Application area, road frontages, width, low and mid-rise housing.
  control("localProvisions", "Clause Application area", "localProvisions");
  // Areas on the FSR and Lot Size maps (P2): shown only where there are some, since most LEPs have none.
  for (const [field, label, key, layerKey] of [["fsrArea", "FSR Map area", "fsr", "fsr"], ["lotSizeArea", "Lot Size Map area", "lotSize", "lotSize"]] as const) {
    const areas = found.areas[key];
    if (!areas?.length) continue;
    const cl = (c: string) => c.replace(/^Clause /i, "cl ");
    out.push({
      field,
      group: "controls",
      label,
      state: "found",
      value: areas.map((x) => (x.label ? `${x.label}${x.clause ? ` (${cl(x.clause)})` : ""}` : cl(x.clause) || "unnamed")).join(", "),
      detail: null,
      url: by.get(layerKey)?.url ?? null,
    });
  }
  const site = input.site;
  const a = site?.analysis ?? null;
  const unreadSite = !site || site.status === "failed" || !a;
  const primary = a?.frontages.find((f) => f.role === "primary") ?? null;
  const siteUrl = site?.url || null;
  if (unreadSite) {
    for (const [field, label] of [["frontage", "Street frontage"], ["siteType", "Site type"], ["widthAtBuildingLine", "Width at the building line"]] as const) {
      out.push({ field, group: "controls", label, state: "unread", value: null, detail: site?.status === "failed" ? null : "Needs the property boundary.", url: siteUrl });
    }
  } else if (!primary) {
    out.push({ field: "frontage", group: "controls", label: "Street frontage", state: "unmapped", value: null, detail: "No boundary adjoins a road on the cadastre (a battle-axe or landlocked lot?). Check the deposited plan.", url: siteUrl });
    out.push({ field: "siteType", group: "controls", label: "Site type", state: "found", value: SITE_TYPE_TEXT.no_road, detail: a.notes.join(" ") || null, url: siteUrl });
    out.push({ field: "widthAtBuildingLine", group: "controls", label: "Width at the building line", state: "unmapped", value: null, detail: "Needs a street frontage.", url: siteUrl });
  } else {
    const others = a.frontages.filter((f) => f !== primary && f.role !== "minor");
    out.push({
      field: "frontage",
      group: "controls",
      label: "Street frontage",
      state: "found",
      value: fmt(primary.lengthM, " m"),
      detail: `To ${title(primary.road)}${primary.majorRoad ? " (a major road)" : ""}, measured along the boundary on the cadastre, not a survey.`,
      url: siteUrl,
    });
    out.push({
      field: "siteType",
      group: "controls",
      label: "Site type",
      state: "found",
      value: SITE_TYPE_TEXT[a.siteType],
      detail:
        [
          ...others.map((f) => `${title(f.road)}: ${f.lengthM} m${f.role === "corner" ? " (side street)" : f.lane ? " (rear lane)" : " (at the rear)"}${f.majorRoad ? ", a major road" : ""}.`),
          ...a.notes,
          "Confirm which side is the street.",
        ].join(" ") || null,
      url: siteUrl,
    });
    const ws = WIDTH_SHOWN_AT_M.map((sb) => ({ sb, w: a.widths.find((x) => x.setbackM === sb)?.widthM ?? null }));
    const shown = ws.filter((x) => x.w !== null);
    out.push(
      shown.length
        ? {
            field: "widthAtBuildingLine",
            group: "controls",
            label: "Width at the building line",
            state: "found",
            value: shown.map((x) => `${fmt(x.w!, " m")} at ${x.sb} m`).join(", "),
            detail: "Parallel to the street frontage, the given distance in from it (cadastre, not a survey).",
            url: siteUrl,
          }
        : { field: "widthAtBuildingLine", group: "controls", label: "Width at the building line", state: "unmapped", value: null, detail: "The lot's shape didn't allow a width to be measured. Check the deposited plan.", url: siteUrl },
    );
  }
  const lmr = input.lmr;
  const screen = lmr?.screen ?? null;
  if (!lmr || !screen || screen.state === "unread") {
    out.push({ field: "lmr", group: "controls", label: "Low and mid-rise housing area", state: "unread", value: null, detail: screen?.note ?? null, url: lmr?.url || null });
  } else if (screen.state === "outside") {
    out.push({ field: "lmr", group: "controls", label: "Low and mid-rise housing area", state: "found", value: "Outside", detail: screen.note, url: lmr.url || null });
  } else {
    out.push({
      field: "lmr",
      group: "controls",
      label: "Low and mid-rise housing area",
      state: "unmapped",
      stateText: "Couldn't check: walking distance needed",
      value: null,
      detail: screen.note,
      url: lmr.url || null,
    });
  }

  for (const h of HAZARDS) {
    const layer = by.get(h.key);
    const field = h.field ?? h.key;
    if (!layer || layer.status === "failed") {
      out.push({ field, group: "hazards", label: h.label, state: "unread", value: null, detail: null, url: layer?.url ?? null });
      continue;
    }
    const finding = found.checklist.find((c) => c.item === h.label);
    if (layer.status === "found") {
      out.push({ field, group: "hazards", label: h.label, state: "found", value: null, detail: finding?.note ?? `Mapped on the Planning Portal ${layer.label} layer.`, url: layer.url });
    } else {
      out.push({ field, group: "hazards", label: h.label, state: "clear", value: null, detail: `Nothing mapped on the Planning Portal ${layer.label} layer.`, url: layer.url });
    }
  }
  return out;
}
