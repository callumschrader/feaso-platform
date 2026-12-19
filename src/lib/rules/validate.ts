/**
 * Checks a rule pack file's shape, so a typo in a council's data fails the
 * tests instead of reaching a site. Pure, tested. Returns the problems found.
 */
import type { Rule, RulePack } from "./types.ts";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES = ["Confirmed", "VERIFY"];
const KINDS = ["standard", "dcp", "non_refusal", "code"];
const CONTROLS = ["minLot", "minFront", "maxFSR", "minSub"];
const SOURCES = ["lot_size_map", "fsr_map", "height_map", "council:minLot", "council:minSub"];

const MEASURES = ["site_area", "lot", "frontage", "frontage_each", "width", "width_each", "height", "landscaped", "open_space", "gfa"];
const LAYERS = ["heritage", "flood", "bushfire", "landslide", "acidSulfate", "airportNoise", "lmrExclusion"];

const isDate = (v: unknown) => typeof v === "string" && DATE.test(v) && !Number.isNaN(Date.parse(v));
const isText = (v: unknown) => typeof v === "string" && v.trim() !== "";
const isNum = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;

function valueIssues(r: Rule): string[] {
  const v = r.value;
  switch (v?.type) {
    case "number":
      return isNum(v.value) ? [] : ["value must be a number, 0 or more"];
    case "bands": {
      const out: string[] = [];
      if (!["whole_site", "per_lot", "bedrooms"].includes(v.basis)) out.push("bands need a basis");
      if (!v.bands.length) out.push("no bands");
      let last = 0;
      v.bands.forEach((b, i) => {
        const open = b.upTo === undefined && b.under === undefined;
        const edge = b.upTo ?? b.under;
        if (!isNum(b.value)) out.push(`band ${i + 1}: value must be a number`);
        if (b.upTo !== undefined && b.under !== undefined) out.push(`band ${i + 1}: use upTo or under, not both`);
        if (open !== (i === v.bands.length - 1)) out.push(`band ${i + 1}: the last band, and only the last, is open`);
        if (edge !== undefined && edge <= last) out.push(`band ${i + 1}: out of order`);
        last = edge ?? last;
      });
      return out;
    }
    case "from":
      return SOURCES.includes(v.from) ? [] : [`unknown source "${v.from}"`];
    case "linear":
      return Number.isFinite(v.perM2) && Number.isFinite(v.plus) ? [] : ["linear needs perM2 and plus"];
    case "text":
      return isText(v.text) ? [] : ["text is empty"];
    default:
      return ["unknown value type"];
  }
}

export function packIssues(p: RulePack, packIds: readonly string[]): string[] {
  const out: string[] = [];
  const bad = (m: string) => out.push(`${p.id}: ${m}`);
  if (!/^[A-Z][A-Za-z0-9-]*$/.test(p.id)) bad("id must be letters, digits and dashes");
  if (!Number.isInteger(p.version) || p.version < 1) bad("version must be a whole number from 1");
  if (!isText(p.name)) bad("name missing");
  if (!isDate(p.checked)) bad("checked must be a date");
  if (p.recheckBy !== null && !isDate(p.recheckBy)) bad("recheckBy must be a date or null");
  if (p.kind === "council" && (!p.applies || !isText(p.applies.lep) || !p.applies.zones.length)) bad("a council pack needs its LEP and zones");
  if (p.kind === "state" && p.applies) bad("a state pack doesn't name an LEP");

  const ids = new Set<string>();
  for (const r of p.rules) {
    const at = (m: string) => bad(`${r.id}: ${m}`);
    if (ids.has(r.id)) at("used twice");
    ids.add(r.id);
    for (const k of ["label", "clause", "instrument", "source"] as const) if (!isText(r[k])) at(`${k} missing`);
    if (!isDate(r.checked)) at("checked must be a date");
    if (!STATUSES.includes(r.status)) at("status must be Confirmed or VERIFY");
    if (!KINDS.includes(r.kind)) at("unknown kind");
    if (typeof r.unit !== "string") at("unit missing");
    if (r.control && !CONTROLS.includes(r.control)) at(`can't fill "${r.control}"`);
    if (r.control && p.kind !== "council") at("only a council pack fills controls");
    if (r.measure && !MEASURES.includes(r.measure)) at(`unknown measure "${r.measure}"`);
    if (r.topic && !["parking", "landscaping"].includes(r.topic)) at(`unknown topic "${r.topic}"`);
    if (r.topic && (r.measure || r.control)) at("a parking or landscaping rule is information only");
    for (const x of r.excludes ?? []) if (!LAYERS.includes(x.layer)) at(`unknown map layer "${x.layer}"`);
    for (const m of valueIssues(r)) at(m);
  }
  for (const r of p.rules) for (const id of r.unless ?? []) if (!ids.has(id) || id === r.id) bad(`${r.id}: unless names no other rule "${id}"`);
  const used = new Set<string>();
  for (const [pid, pathway] of Object.entries(p.pathways)) {
    for (const [route, def] of Object.entries(pathway.routes)) {
      if (!def.ref === !def.rules) bad(`${pid}.${route}: needs rules or a ref, not both`);
      if (def.ref && !packIds.includes(def.ref)) bad(`${pid}.${route}: no pack "${def.ref}"`);
      const g = def.programme;
      if (g && ![g.approve, g.approveWithVariation ?? 0, g.subdivision ?? 0].every((m) => Number.isInteger(m) && m >= 0)) bad(`${pid}.${route}: programme months must be whole numbers`);
      for (const id of def.rules ?? []) {
        used.add(id);
        if (!ids.has(id)) bad(`${pid}.${route}: no rule "${id}"`);
      }
    }
  }
  for (const id of ids) if (!used.has(id)) bad(`${id}: not used by any route`);
  for (const c of p.contributions) if (!STATUSES.includes(c.status) || !isDate(c.checked)) bad(`${c.id}: a contribution needs a status and date`);
  return out;
}
