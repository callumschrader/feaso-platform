/**
 * Checks a rule pack file's shape, so a typo in a council's data fails the
 * tests instead of reaching a site. Pure, tested. Returns the problems found.
 */
import { CHECKLIST_ITEMS } from "../engine/core/checklist.ts";
import { roadKey } from "../planning/boundaries.ts";
import type { Rule, RulePack } from "./types.ts";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES = ["Confirmed", "VERIFY"];
const KINDS = ["standard", "dcp", "non_refusal", "code"];
const CONTROLS = ["minLot", "minFront", "maxFSR", "minSub"];
const SOURCES = ["lot_size_map", "fsr_map", "height_map", "council:minLot", "council:minSub"];

const MEASURES = ["site_area", "lot", "frontage", "frontage_each", "width", "width_each", "height", "landscaped", "open_space", "gfa", "dwelling_width"];
const LAYERS = ["heritage", "flood", "bushfire", "landslide", "acidSulfate", "airportNoise", "lmrExclusion", "coastalWetlands", "littoralRainforest", "todSites", "todAccelerated", "georgesRiver", "hawkesburyNepean", "schedule12"];

const isDate = (v: unknown) => typeof v === "string" && DATE.test(v) && !Number.isNaN(Date.parse(v));
const isText = (v: unknown) => typeof v === "string" && v.trim() !== "";
const isNum = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;

export function valueIssues(r: Pick<Rule, "value">): string[] {
  const v = r.value;
  switch (v?.type) {
    case "number":
      return isNum(v.value) ? [] : ["value must be a number, 0 or more"];
    case "bands": {
      const out: string[] = [];
      if (!["whole_site", "per_lot", "bedrooms", "lot_width", "height_map"].includes(v.basis)) out.push("bands need a basis");
      if (!v.bands.length) out.push("no bands");
      if (v.from !== undefined && !(v.from > 0)) out.push("from must be more than 0");
      let last = v.from ?? 0;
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
    case "by_height": {
      const out: string[] = isText(v.text) && v.height > 0 && v.bands.length ? [] : ["by_height needs its text, a height and bands"];
      v.bands.forEach((b, i) => {
        if ((b.under === undefined) !== (i === v.bands.length - 1)) out.push(`band ${i + 1}: the last band, and only the last, is open`);
        if (i && b.under !== undefined && b.under <= v.bands[i - 1].under!) out.push(`band ${i + 1}: out of order`);
        if (b.steps.length && (b.steps.at(-1)!.upTo !== undefined || b.steps.some((s) => !isNum(s.value)))) out.push(`band ${i + 1}: steps need values, the last one open`);
      });
      return out;
    }
    case "depth_share":
      return v.share > 0 && v.share < 1 && v.max > 0 ? [] : ["depth_share needs a share and a max"];
    case "from":
      return SOURCES.includes(v.from) ? [] : [`unknown source "${v.from}"`];
    case "linear":
      return Number.isFinite(v.perM2) && Number.isFinite(v.plus) ? [] : ["linear needs perM2 and plus"];
    case "dwelling_width":
      return v.frontParking > 0 && v.other > 0 && (v.lotFrom === undefined || v.lotFrom > 0) ? [] : ["dwelling_width needs its two widths"];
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
    if (r.page !== undefined && (!Number.isInteger(r.page) || r.page < 1)) at("page must be a whole number from 1");
    if (r.noVariation && r.kind !== "standard") at("noVariation is only for an LEP standard");
    if (r.control && !CONTROLS.includes(r.control)) at(`can't fill "${r.control}"`);
    if (r.control && p.kind !== "council") at("only a council pack fills controls");
    if (r.measure && !MEASURES.includes(r.measure)) at(`unknown measure "${r.measure}"`);
    if (r.topic && !["parking", "landscaping", "building", "land"].includes(r.topic)) at(`unknown topic "${r.topic}"`);
    if (r.topic && (r.measure || r.control)) at("a parking, landscaping, building or land rule is information only");
    if (r.envelope && !["front", "side", "rear", "depth", "separation", "separation_ground"].includes(r.envelope)) at(`unknown envelope side "${r.envelope}"`);
    if (r.envelope && (r.topic || r.measure)) at("an envelope rule isn't tested or listed under a topic");
    if (r.measureOnSite && (!isText(r.measureOnSite.item) || !CHECKLIST_ITEMS.includes(r.measureOnSite.check))) at("measureOnSite needs an item and a checklist item");
    for (const x of r.excludes ?? []) if (!LAYERS.includes(x.layer)) at(`unknown map layer "${x.layer}"`);
    if (r.chapter && r.excludes) at("use chapter or excludes, not both");
    for (const c of r.chapter ?? []) {
      if (!isText(c.clause) || !isText(c.text)) at("a chapter exclusion needs its clause and text");
      for (const x of [...(c.layers ?? []).map((l) => l.layer), ...(c.within ? [c.within] : [])]) if (!LAYERS.includes(x)) at(`unknown map layer "${x}"`);
      if (!c.layers && !c.unmapped && !c.lgas) at(`${c.clause}: nothing decides it`);
      if (c.layers && c.unmapped) at(`${c.clause}: mapped or unmapped, not both`);
    }
    if (r.lodged && !(isDate(r.lodged.from) || isDate(r.lodged.before))) at("lodged needs a from or before date");
    if (r.mustMeet && r.kind !== "standard") at("mustMeet is only for an LEP standard");
    if (r.meritUnder !== undefined && !(r.measure === "open_space" && r.meritUnder > 0)) at("meritUnder is a width, for private open space");
    if (r.streetOnly && !(r.kind === "dcp" && r.value.type === "text" && (r.measure === "lot" || r.measure === "frontage_each"))) at("streetOnly is for a DCP's lot area or frontage with no figure");
    if (r.varies && (r.kind !== "code" || !isDate(r.varies.from) || !(r.varies.to > 0) || !r.varies.standards.length || !r.varies.standards.every((s) => p.variations?.standards.some((x) => x.clause === s)))) at("varies needs a complying development rule, a date, a limit and standards the pack lists");
    if (r.offMap && !(r.value.type === "from" && r.value.from === "lot_size_map")) at("offMap is only for the Lot Size Map");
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
  if (p.variations && (!isDate(p.variations.from) || p.variations.fees.length !== p.variations.max)) bad("variations need a date and a fee for each number of standards");
  for (const id of ids) if (!used.has(id)) bad(`${id}: not used by any route`);
  for (const c of p.contributions) {
    if (c.area && (!isText(c.area.name) || !c.area.suburbs?.length || !c.area.suburbs.every(isText))) bad(`${c.id}: an area needs a name and its suburbs`);
    const b = c.percentOfCost;
    if (b && (c.perAdditionalDwelling !== null || !b.length || b.some((x, i) => !isNum(x.percent) || x.percent > 100 || (x.upTo === undefined) !== (i === b.length - 1) || (i > 0 && x.upTo !== undefined && x.upTo <= b[i - 1].upTo!)))) bad(`${c.id}: a levy needs rates by cost, in order, the last one open, and no amount per dwelling`);
  }
  const others = p.otherPlans ?? [];
  for (const o of others) {
    if (!isText(o.title) || !Array.isArray(o.suburbs) || !o.suburbs.length || !o.suburbs.every(isText)) bad(`${isText(o.title) ? o.title : "another plan"}: a plan the pack doesn't hold needs its name and suburbs`);
    if (o.part !== undefined && typeof o.part !== "boolean") bad(`${o.title}: "only part" is yes or no`);
    if (o.missing !== undefined && o.missing !== true) bad(`${o.title}: "missing" is only ever true`);
    if (o.zones && (!o.zones.length || !o.zones.every(isText))) bad(`${o.title}: zones can't be empty`);
    if (o.url !== null && !/^https?:\/\//i.test(o.url)) bad(`${o.title}: its link must start with https://`);
  }
  if (new Set(others.map((o) => o.title)).size !== others.length) bad("a plan the pack doesn't hold is listed twice");
  if (p.newer) bad("newer documents are kept apart from the pack");
  if (p.majorRoads && (!(p.majorRoads.setback > 0) || !isText(p.majorRoads.clause) || !p.majorRoads.roads.length || new Set(p.majorRoads.roads.map((r) => roadKey(r.name))).size !== p.majorRoads.roads.length)) bad("major roads need a setback, a clause and each road once");
  for (const c of p.priorChecks ?? []) {
    if (!isText(c.item) || !isText(c.answeredBy)) bad("a check before an offer needs what answers it");
    if (c.byda && (c.byda.asset !== "pole" || !isNum(c.byda.withinM) || !(c.byda.withinM > 0))) bad("a check a BYDA plan helps with needs an asset and a distance");
  }
  for (const c of p.contributions) if (!STATUSES.includes(c.status) || !isDate(c.checked)) bad(`${c.id}: a contribution needs a status and date`);
  return out;
}
