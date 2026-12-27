/**
 * What the planning layers say about a site, in the app's terms (Phase 5a).
 * Pure, tested against recorded responses.
 *
 * Each value carries the layer, the instrument (e.g. "Canterbury-Bankstown
 * LEP 2023"), the clause where the layer gives one, and the query URL. When
 * the map is unclear (no value mapped, several values, or an area whose value
 * is set by a clause) no value is proposed and a note says what to check.
 */
import { CHECKLIST_FOR, type LayerKey } from "./layers.ts";
import type { LmrScreen, LmrState } from "./lmr.ts";
import type { MapArea } from "../rules/resolve.ts";

export type LayerStatus = "found" | "not found" | "failed";

export type LayerResult = {
  key: LayerKey;
  label: string;
  status: LayerStatus;
  /** Attributes of each feature at the point (trimmed to the fields asked for). */
  features: Record<string, unknown>[];
  url: string;
  error?: string;
};

export type Sourced<T> = {
  value: T;
  /** Plain-English source, e.g. "NSW Planning Portal, Height of Building (Canterbury-Bankstown LEP 2023, Clause 4.3)". */
  source: string;
  sourceUrl: string;
  /** Anything to check before relying on it. */
  note?: string;
};

export type ChecklistFinding = { item: string; status: "" | "Needs review"; note: string; source: string; sourceUrl: string };

export type Interpreted = {
  zone?: Sourced<string>;
  /** The LEP's Clause Application Map class (e.g. "Area 2"), which picks a council's sub-area rules (pathway engine P1). */
  localProvisions?: Sourced<string>;
  council?: Sourced<string>;
  maxFSR?: Sourced<number>;
  maxHt?: Sourced<number>;
  minSub?: Sourced<number>;
  /**
   * Areas on the FSR and Lot Size maps ("Area 7"), which pick a council's rules (rule packs, P2).
   * Null when the map wasn't read. Some carry no label, only the clause that uses them.
   */
  areas: { fsr: MapArea[] | null; lotSize: MapArea[] | null };
  /** The Lot Size Map was read and the land isn't on it (D3). */
  offLotSizeMap?: true;
  /** Values the map couldn't give, with why (e.g. FSR set by clause). */
  gaps: { field: "zone" | "council" | "maxFSR" | "maxHt" | "minSub" | "localProvisions"; note: string; sourceUrl: string }[];
  checklist: ChecklistFinding[];
  /**
   * Low and mid-rise housing. From the straight-line screen (pathway engine P1): "outside" can be relied on,
   * "check" needs walking distance (the user records the LMR viewer's answer). Runs before P1 have no screen ("unread").
   */
  lmr: { state: LmrState; nearTownCentre: boolean | null; excluded: boolean | null; note: string };
  /** Other mapped areas worth knowing (e.g. coastal use area). */
  notes: string[];
};

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** "Canterbury-Bankstown Local Environmental Plan 2023" → "Canterbury-Bankstown LEP 2023". */
export function shortInstrument(name: string): string {
  return name
    .replace(/\bLocal Environmental Plan\b/i, "LEP")
    .replace(/\bState Environmental Planning Policy\b/i, "SEPP")
    .replace(/\s+/g, " ")
    .trim();
}

function describe(layer: LayerResult, f?: Record<string, unknown>): string {
  const inst = f ? shortInstrument(str(f.EPI_NAME)) : "";
  const clause = f ? str(f.LEGIS_REF_CLAUSE) : "";
  const detail = [inst, clause].filter(Boolean).join(", ");
  return `NSW Planning Portal, ${layer.label}${detail ? ` (${detail})` : ""}`;
}

/** The LEP map areas at the site, e.g. "Area 7" under cl 4.4(2B); null when the map wasn't read. */
function mapAreas(layer: LayerResult | undefined): MapArea[] | null {
  if (!layer || layer.status === "failed") return null;
  const out = layer.features.filter((f) => str(f.LEGIS_REF_AREA) || str(f.LAY_CLASS) === "CA").map((f) => ({ label: str(f.LEGIS_REF_AREA) || null, clause: str(f.LEGIS_REF_CLAUSE) }));
  return [...new Map(out.map((a) => [`${a.label}|${a.clause}`, a])).values()];
}

/** One numeric control from a layer: a single distinct value, or a gap with the reason. */
function numeric(
  layer: LayerResult | undefined,
  field: "maxFSR" | "maxHt" | "minSub",
  read: (f: Record<string, unknown>) => number | null,
  what: string,
  out: Interpreted,
): Sourced<number> | undefined {
  if (!layer || layer.status === "failed") return undefined;
  if (layer.status === "not found") {
    out.gaps.push({
      field,
      note: `No ${what} is mapped at this address. The LEP may set it by clause (for example for dual occupancies), or none applies. Check the LEP.`,
      sourceUrl: layer.url,
    });
    return undefined;
  }
  const valued = layer.features.map((f) => ({ f, v: read(f) })).filter((x) => x.v !== null) as { f: Record<string, unknown>; v: number }[];
  const others = layer.features.filter((f) => read(f) === null);
  const distinct = [...new Set(valued.map((x) => x.v))];
  const areas = others.map((f) => [str(f.LAY_CLASS) || "an area", str(f.LEGIS_REF_CLAUSE)].filter(Boolean).join(" under ")).join("; ");
  if (distinct.length === 1) {
    const note = areas ? `Also mapped here: ${areas}. A clause may change the value: check it.` : undefined;
    return { value: distinct[0], source: describe(layer, valued[0].f), sourceUrl: layer.url, note };
  }
  out.gaps.push({
    field,
    note:
      distinct.length > 1
        ? `More than one ${what} is mapped at this address (${distinct.join(", ")}). Check which applies.`
        : `The map shows ${areas || "an area"} here, so the ${what} is set by clause. Check the LEP.`,
    sourceUrl: layer.url,
  });
  return undefined;
}

export function interpret(layers: readonly LayerResult[], checkedOn: string, lmr: LmrScreen | null = null): Interpreted {
  const by = new Map(layers.map((l) => [l.key, l]));
  const out: Interpreted = { areas: { fsr: mapAreas(by.get("fsr")), lotSize: mapAreas(by.get("lotSize")) }, gaps: [], checklist: [], lmr: { state: "unread", nearTownCentre: null, excluded: null, note: "" }, notes: [] };

  if (by.get("lotSize")?.status === "not found") out.offLotSizeMap = true;

  // Zone and the LEP that applies.
  const zoning = by.get("zoning");
  if (zoning?.status === "found") {
    const zones = [...new Map(zoning.features.map((f) => [`${str(f.SYM_CODE)} ${str(f.LAY_CLASS)}`.trim(), f])).entries()].filter(([z]) => z);
    if (zones.length === 1) out.zone = { value: zones[0][0], source: describe(zoning, zones[0][1]), sourceUrl: zoning.url };
    else if (zones.length > 1) out.gaps.push({ field: "zone", note: `More than one zone is mapped at this address (${zones.map(([z]) => z).join("; ")}). Check which applies.`, sourceUrl: zoning.url });
    const lep = zoning.features.find((f) => str(f.EPI_NAME) && (str(f.EPI_TYPE) === "LEP" || /Local Environmental Plan/i.test(str(f.EPI_NAME))));
    if (lep) out.council = { value: shortInstrument(str(lep.EPI_NAME)), source: describe(zoning, lep), sourceUrl: zoning.url };
  } else if (zoning?.status === "not found") {
    out.gaps.push({ field: "zone", note: "No zone is mapped at this address. Check the address point and the LEP map.", sourceUrl: zoning.url });
  }

  // Clause Application Map (Local Provisions): one class, e.g. "Area 2".
  const lp = by.get("localProvisions");
  if (lp?.status === "found") {
    const cap = lp.features.filter((f) => /clause application/i.test(str(f.LAY_NAME)) || str(f.MAP_TYPE) === "CAP");
    const classes = [...new Map(cap.map((f) => [str(f.LAY_CLASS) || str(f.LABEL), f])).entries()].filter(([c]) => c);
    if (classes.length === 1) out.localProvisions = { value: classes[0][0], source: describe(lp, classes[0][1]), sourceUrl: lp.url };
    else
      out.gaps.push({
        field: "localProvisions",
        note: classes.length ? `More than one Clause Application area is mapped here (${classes.map(([c]) => c).join(", ")}). Check which applies.` : "No Clause Application area is mapped here. The LEP may not use one.",
        sourceUrl: lp.url,
      });
  } else if (lp?.status === "not found") {
    out.gaps.push({ field: "localProvisions", note: "No Clause Application area is mapped here. The LEP may not use one.", sourceUrl: lp.url });
  }

  out.maxFSR = numeric(by.get("fsr"), "maxFSR", (f) => num(f.FSR), "floor space ratio", out);
  out.maxHt = numeric(by.get("height"), "maxHt", (f) => num(f.MAX_B_H_M) ?? num(f.MAX_B_H), "height of building", out);
  out.minSub = numeric(
    by.get("lotSize"),
    "minSub",
    (f) => {
      const v = num(f.LOT_SIZE);
      if (v === null) return null;
      return /ha/i.test(str(f.UNITS)) ? v * 10000 : v;
    },
    "minimum subdivision lot size",
    out,
  );

  // Hazards and constraints → checklist items.
  for (const [key, item] of Object.entries(CHECKLIST_FOR) as [LayerKey, string][]) {
    const layer = by.get(key);
    if (!layer || layer.status === "failed") continue;
    const source = describe(layer, layer.features[0]);
    if (layer.status === "not found") {
      out.checklist.push({ item, status: "", note: `Not affected per map (confirm via s10.7): nothing mapped on the Planning Portal ${layer.label} layer (checked ${checkedOn}).`, source, sourceUrl: layer.url });
      continue;
    }
    const what = layer.features
      .map((f) => {
        if (key === "heritage") return [str(f.LAY_CLASS), str(f.H_NAME), str(f.SIG) && `${str(f.SIG)} significance`, str(f.H_ID) && `item ${str(f.H_ID)}`].filter(Boolean).join(", ");
        if (key === "bushfire") return str(f.d_Category) || str(f.Category);
        if (key === "airportNoise") return [str(f.LAY_NAME), str(f.ANEF_CODE) && `ANEF ${str(f.ANEF_CODE)}`].filter(Boolean).join(", ");
        return str(f.LAY_CLASS);
      })
      .filter(Boolean);
    const detail = [...new Set(what)].join("; ");
    out.checklist.push({
      item,
      status: "Needs review",
      note: `Mapped on the Planning Portal ${layer.label} layer${detail ? `: ${detail}` : ""} (checked ${checkedOn}).`,
      source,
      sourceUrl: layer.url,
    });
  }

  // Coastal areas: no checklist item, so a note.
  for (const key of ["coastalEnvironment", "coastalUse"] as const) {
    const layer = by.get(key);
    if (layer?.status === "found") out.notes.push(`In the ${layer.label} (Resilience and Hazards SEPP).`);
  }

  // Low and mid-rise housing: the straight-line screen (P1). Older runs have none.
  const ex = by.get("lmrExclusion");
  out.lmr.excluded = lmr?.excluded ?? (ex && ex.status !== "failed" ? ex.status === "found" : null);
  if (lmr) {
    out.lmr.state = lmr.state;
    out.lmr.nearTownCentre = lmr.townCentre ? lmr.townCentre.distanceM <= 800 : lmr.state === "unread" ? null : false;
    out.lmr.note = lmr.note;
  } else {
    out.lmr.note = "The low and mid-rise housing screen hasn't run for this lookup. Look up again.";
  }
  return out;
}
