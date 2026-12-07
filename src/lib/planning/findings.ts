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
import type { Interpreted, LayerResult } from "./interpret.ts";
import { CHECKLIST_FOR, type LayerKey } from "./layers.ts";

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
};

export type FindingsInput = {
  layers: readonly LayerResult[];
  lot: { status: string; lotDp: string | null; url: string } | null;
  property: { status: string; areaM2: number | null; url: string } | null;
};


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

  const control = (field: "zone" | "council" | "maxFSR" | "maxHt" | "minSub", label: string, layerKey: LayerKey, unit = "") => {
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
  control("maxFSR", "Max FSR", "fsr", ":1");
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
