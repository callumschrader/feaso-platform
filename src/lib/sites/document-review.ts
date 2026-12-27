/**
 * From what a document says to what the site would hold (Package C1). Pure,
 * tested. Reading changes nothing: `reviewItems` lists each finding against
 * the site as it is now, and `planApply` works out every value that Apply
 * writes, from the stored reading and the person's decisions only. Each row is
 * saved on its own with its Undo (D1): `decideRows`, `undoRow`.
 *
 *   same       the site agrees: Apply confirms it, with the document as source
 *   differs    the person has to accept or reject it
 *   new        the site has no value: Apply fills it, confirmed
 *   checklist  a constraint: a severity and allowance to choose, or "clear"
 *   info       shown only, never written
 *
 * Text from a document stays in the run, which Viewers can't read. Site
 * columns get the value, the source line and the person's own note.
 */
import { packsOf } from "../rules/versions.ts";
import { CHECKLIST_ITEMS, type ChecklistEntry } from "../engine/core/checklist.ts";
import { allowanceOf, defaultPhase, defaultSeverity, ISSUE_NOTE_MIN, MAX_RISK_MONTHS, RISK_PHASES, type Severity } from "../engine/core/risk.ts";
import { KIND_LABELS, type DocumentKind } from "../documents/files.ts";
import type { MoneyOutput } from "../documents/money.ts";
import type { PartType, Topic, ValueKey } from "../documents/prompt.ts";
import { lotKeys, propertyMatch, valueName, type DocFinding, type DocumentOutput, type PropertyMatch } from "../documents/validate.ts";
import { affectsSite, ASSET_LABELS, type Asset } from "../documents/services.ts";
import { adoptedOf, configForSite } from "./adopted.ts";
import { isPolicyTopic, notCleared } from "./certificate-policy.ts";
import { prefillFor, prefillForAssets, readDefaultAllowances, SERVICES_ITEM, type Prefill } from "./default-allowances.ts";
import { devTypeOf } from "./dev-types.ts";
import { controlKeysFor, readChecks, readControls } from "./engine-request.ts";
import { readCertificate, readFacts, writeFacts, type Authority } from "./facts.ts";
import { readFieldMeta, writeFieldMeta, type FieldMetaKey } from "./field-meta.ts";
import { checkText } from "./format.ts";
import { sydneyDay } from "../rules/label.ts";
import { permissibilityOf } from "./pathways.ts";
import { FLOOD_ITEM, floodNeedsCost, floodNote, floodSeverity, hazardOf, readFlood, type Flood } from "./site-evidence.ts";
import { canonicalJson, hash53 } from "./results.ts";
import type { ControlKey, Json, SiteBundle } from "./types.ts";

export const DOCUMENT_SCHEMA = 1;

/** The site's figures around one decision, as shown beside it. */
export type ReviewFigures = { verdict: string | null; incomplete: boolean; marginOnCost: number | null; maxOffer: number | null; pathway: string | null };
/** One place on the site a decision wrote: what was there (null: nothing) and a hash of what it wrote. */
type Slice = { path: string[]; before: Json; wrote: string };
export type ReviewedItem = {
  id: string;
  label: string;
  display: string;
  decision: "applied" | "rejected";
  /** Saved row by row (D1): what Undo puts back, and the figures around it. Missing on older reviews, which can't be undone. */
  slices?: Slice[];
  figures?: { before: ReviewFigures; after: ReviewFigures };
};
/** `left`: findings still to decide (D1); missing on a review finished in one go. `certificate`: the certificate fact before the first decision. */
export type ReviewRecord = { at: string; by: string; items: ReviewedItem[]; left?: number; certificate?: Json };
/** research_runs.step_document */
export type StepDocument = {
  schema: typeof DOCUMENT_SCHEMA;
  promptVersion: string;
  model: string;
  fallbackModel: string | null;
  kind: DocumentKind;
  pages: number[];
  output: DocumentOutput | null;
  /** A quote, term sheet or report (C2a): read here, applied on its own review page. */
  money?: MoneyOutput | null;
  issues: string[];
  review: ReviewRecord | null;
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function readStepDocument(json: unknown): StepDocument | null {
  return isObj(json) && json.schema === DOCUMENT_SCHEMA && typeof json.kind === "string" && json.kind in KIND_LABELS ? (json as unknown as StepDocument) : null;
}

/** Every finding has been decided. A review part-way through isn't done. */
export const reviewDone = (step: StepDocument | null | undefined): boolean => !!step?.review && !step.review.left;

const PART_TEXT: Record<PartType, string> = {
  "s10.7": "s10.7 certificate", title: "Title search", deposited_plan: "Deposited plan", survey: "Survey", "88B": "88B instrument", sewer_diagram: "Sewer diagram", contract: "Contract", flood_certificate: "Council flood certificate", byda: "BYDA response", other: "Document",
};
/** The part, not the upload, sets the authority. A council flood certificate gives only flood findings, where it outranks the s10.7 (C2b). */
export const authorityOf = (part: PartType): Authority => (part === "s10.7" ? "s10.7" : part === "flood_certificate" ? "flood_certificate" : "plan");

const TOPICS: Record<Topic, { label: string; item: string | null }> = {
  heritage: { label: "Heritage", item: "Heritage item or conservation area" },
  flood: { label: "Flood", item: "Flood planning area" },
  overlandFlow: { label: "Overland flow", item: "Flood planning area" },
  bushfire: { label: "Bushfire", item: "Bushfire prone land" },
  aircraftNoise: { label: "Aircraft noise", item: "Aircraft noise (ANEF 20+) – acoustic report" },
  acidSulfate: { label: "Acid sulfate soils", item: "Acid sulfate soils" },
  contamination: { label: "Contamination", item: "Contamination (previous uses)" },
  landslip: { label: "Landslip", item: "Slope, fill or geotech issues" },
  roadWidening: { label: "Road widening", item: "Classified road, road widening or access" },
  trees: { label: "Trees", item: "Significant trees / tree controls" },
  complyingDevelopment: { label: "Complying development", item: null },
  easement: { label: "Easement", item: "Easements / Sydney Water sewer or stormwater assets" },
  sewer: { label: "Sewer", item: "Easements / Sydney Water sewer or stormwater assets" },
  restriction: { label: "Restriction on title", item: "Title search and deposited plan" },
  utility: { label: "Service", item: SERVICES_ITEM },
};
/** One document showing nothing doesn't clear these: another may. */
const NEVER_CLEARS: readonly Topic[] = ["easement", "sewer", "restriction", "utility"];
/** A trunk or major main, transmission cable or high-pressure main inside the site: allowing for it needs a cost (D4). */
const majorInSite = (a: Asset) => a.major && a.position === "in site";
const PIPES = ["sewer", "water", "stormwater"];
/** Each item covers more than the certificate's own question (a station nearby, trees next door), so "not affected" doesn't clear it. */
const PARTLY: readonly Topic[] = ["trees", "landslip", "roadWidening", "contamination"];

export type Evidence = { page: number; quote: string; part: string; status?: string };
export type ReviewItem = {
  id: string;
  group: "same" | "differs" | "new" | "checklist" | "info";
  label: string;
  display: string;
  /** The site's value now ("" when empty). */
  current: string;
  evidence: Evidence[];
  why?: string;
  check?: { item: string; action: "issue" | "note" | "clear"; note: string; severity: Severity; phase: string; needsCost?: true; /** The organisation's default allowance (D4). */ prefill?: Prefill };
};

type Target = { kind: "meta"; key: Extract<FieldMetaKey, "zone" | "council" | "permissibility" | "lotDp">; column: "zone" | "council" | "permissibility" | "lot_dp" } | { kind: "control"; key: ControlKey } | { kind: "size"; key: "siteArea" | "frontage" };
type Write = { id: string; target: Target; value: string | number; part: PartType; page: number };
type CheckWrite = { id: string; item: string; findings: DocFinding[]; /** From a council flood certificate (C2b): the flood fact Apply writes. */ flood?: Flood };

const SAME_AREA = 0.01;
const SAME_FRONTAGE_M = 0.1;
const CONTROL_OF = { maxFSR: "maxFSR", maxHeight: "maxHt", minLotSize: "minSub" } as const;
const sourceOf = (part: PartType, page: number, date: string | null) => `${PART_TEXT[part]}${date ? ` dated ${date}` : ""}, p. ${page}`;

export type Review = { match: PropertyMatch; items: ReviewItem[]; writes: Write[]; checks: CheckWrite[]; dates: Partial<Record<PartType, string>> };

function targetOf(bundle: SiteBundle, key: ValueKey): Target | string {
  if (key === "zone") return { kind: "meta", key: "zone", column: "zone" };
  if (key === "lep") return { kind: "meta", key: "council", column: "council" };
  const type = devTypeOf(bundle);
  const adopted = adoptedOf(bundle);
  if (key === "dualOccupancy" || key === "multiDwelling") {
    if ((type === "townhouses") !== (key === "multiDwelling")) return "Not this site's development type";
    if (adopted?.key.startsWith("semi")) return "The adopted pathway is semi-detached, not dual occupancy";
    return { kind: "meta", key: "permissibility", column: "permissibility" };
  }
  if (key === "siteArea" || key === "frontage") return { kind: "size", key };
  if (key === "floodPlanningLevel" || key === "aep1Level") return "Recorded with the flood findings";
  const control = CONTROL_OF[key];
  if (!controlKeysFor(bundle).includes(control)) return "Not a control this pathway uses";
  if (adopted && control in adopted.decision.wrote.rules.values) return "Set by the adopted pathway";
  return { kind: "control", key: control };
}

function currentValue(bundle: SiteBundle, t: Target): { value: string | number | null; display: string } {
  const s = bundle.site;
  if (t.kind === "meta") {
    const v = s[t.column]?.trim() || null;
    const empty = !v || (t.key === "permissibility" && v === "Check");
    return { value: empty ? null : v, display: empty ? "" : v! };
  }
  if (t.kind === "size") {
    const v = t.key === "siteArea" ? s.site_area_m2 : s.frontage_m;
    return { value: v, display: v === null ? "" : `${v.toLocaleString("en-AU")} ${t.key === "siteArea" ? "m²" : "m"}` };
  }
  const c = readControls(s.controls, packsOf(bundle))[t.key];
  // An answer, not a blank: a certificate's figure is then a difference to decide.
  if (c?.none) return { value: "No minimum", display: "No minimum" };
  const v = c?.value ?? null;
  return { value: v, display: v === null ? "" : t.key === "maxFSR" ? `${v}:1` : `${v.toLocaleString("en-AU")} ${t.key === "maxHt" ? "m" : "m²"}` };
}

const zoneCode = (v: string) => /^[A-Z]{1,3}\d{0,2}/.exec(v.trim().toUpperCase())?.[0] ?? v;
const lepName = (v: string) => v.toLowerCase().replace(/local environmental plan|\blep\b|\d{4}|council|city of|[^a-z]/g, "");

function agrees(t: Target, mine: string | number, theirs: string | number): boolean {
  if (t.kind === "size") return t.key === "siteArea" ? Math.abs(Number(mine) - Number(theirs)) <= SAME_AREA * Number(mine) : Math.abs(Number(mine) - Number(theirs)) <= SAME_FRONTAGE_M + 1e-9;
  if (t.kind === "control") return Math.abs(Number(mine) - Number(theirs)) < 1e-6;
  const [a, b] = [String(mine), String(theirs)];
  if (t.key === "zone") return zoneCode(a) === zoneCode(b);
  if (t.key === "council") return lepName(a) === lepName(b) || (!!lepName(a) && !!lepName(b) && (lepName(a).includes(lepName(b)) || lepName(b).includes(lepName(a))));
  if (t.key === "lotDp") return lotKeys(a).some((k) => lotKeys(b).includes(k));
  return a.toLowerCase() === b.toLowerCase();
}

const LABEL: Partial<Record<ValueKey, string>> = { dualOccupancy: "Dual occupancy permitted", multiDwelling: "Multi dwelling housing permitted" };

/** The flood fact a council flood certificate gives: its two findings, hazard and levels. "Not stated" where it says nothing. */
export function floodFrom(findings: readonly DocFinding[], output: DocumentOutput, date: string | null): Flood {
  const answer = (topic: Topic) => findings.find((f) => f.topic === topic)?.status ?? "not stated";
  const level = (key: ValueKey) => {
    const v = output.values.find((x) => x.key === key && x.part === "flood_certificate");
    return typeof v?.value === "number" ? v.value : null;
  };
  const hazards = findings.filter((f) => f.status === "affected").map((f) => hazardOf(`${f.class ?? ""} ${f.detail}`));
  const hazard = (["floodway", "high", "medium", "low"] as const).find((h) => hazards.includes(h)) ?? null;
  return { mapping: answer("flood"), overland: answer("overlandFlow"), hazard, fplM: level("floodPlanningLevel"), aep1M: level("aep1Level"), from: "flood_certificate", date };
}

/** What the document says, against the site as it is now. */
export function reviewOf(bundle: SiteBundle, output: DocumentOutput): Review {
  const items: ReviewItem[] = [];
  const writes: Write[] = [];
  const dates = Object.fromEntries(output.parts.flatMap((p) => (p.date ? [[p.type, p.date]] : []))) as Review["dates"];
  const cfg = configForSite(bundle);
  const compare = (id: string, label: string, t: Target, value: string | number, display: string, part: PartType, page: number, quote: string) => {
    const now = currentValue(bundle, t);
    const group = now.value === null ? "new" : agrees(t, now.value, value) ? "same" : "differs";
    // The LEP's own table prohibiting it doesn't defeat Housing SEPP s 166 (D3): recorded, not a difference.
    const despite = t.kind === "meta" && t.key === "permissibility" && value === "Prohibited" && permissibilityOf(bundle)?.via === "sepp";
    if (despite) items.push({ id, group: "new", label, display, current: now.display, why: "The certificate repeats the LEP's table. Housing SEPP s 166 still permits it, so accepting records the certificate and the answer stays", evidence: [{ page, quote, part: PART_TEXT[part] }] });
    else items.push({ id, group, label, display, current: now.display, evidence: [{ page, quote, part: PART_TEXT[part] }] });
    // The same zone or plan keeps the site's own wording.
    writes.push({ id, target: t, value: group === "same" && t.kind === "meta" ? (now.value as string) : value, part, page });
  };

  for (const v of output.values) {
    const t = targetOf(bundle, v.key);
    const label = t !== null && typeof t === "object" && t.kind === "control" ? (cfg.controlLabels[t.key] ?? valueName(v.key)) : (LABEL[v.key] ?? valueName(v.key));
    if (typeof t === "string") items.push({ id: `value:${v.key}`, group: "info", label, display: v.display, current: "", why: t, evidence: [{ page: v.page, quote: v.quote, part: PART_TEXT[v.part] }] });
    else compare(`value:${v.key}`, label, t, v.value, v.display, v.part, v.page, v.quote);
  }
  // Only the property's own single lot fills an empty Lot / DP.
  const lots = [...new Set(output.property.flatMap((p) => lotKeys(p.lotDp)))];
  // A BYDA response only repeats the property the enquirer typed, so it fills nothing (D4).
  if (!bundle.site.lot_dp?.trim() && lots.length === 1 && !output.parts.some((p) => p.type === "byda")) {
    const p = output.property.find((x) => lotKeys(x.lotDp).length)!;
    const part = output.parts.find((x) => p.page >= x.from && p.page <= x.to)?.type ?? "other";
    const text = `Lot ${lots[0].replace("/", " DP ")}`;
    compare("value:lotDp", "Lot / DP", { kind: "meta", key: "lotDp", column: "lot_dp" }, text, text, part, p.page, p.lotDp!);
  }

  // Constraints, one entry per checklist item.
  const checks = readChecks(bundle.site.checks);
  const byItem = new Map<string, DocFinding[]>();
  const checkWrites: CheckWrite[] = [];
  const defaults = readDefaultAllowances(bundle.orgDefaults);
  const evidence = (f: DocFinding): Evidence => ({ page: f.page, quote: f.quote, part: PART_TEXT[f.part], status: f.asset ? f.detail : `${TOPICS[f.topic].label}${f.class ? ` (${f.class})` : ""}: ${f.status}` });
  for (const f of output.findings) {
    const item = TOPICS[f.topic].item;
    // Only what is in the site or on its boundary bears on the checklist item (D4).
    if (f.topic === "utility" && !(f.asset && affectsSite(f.asset))) {
      const why = !f.asset ? "One owner having nothing here doesn't clear the item" : f.asset.kind === "pole" ? "Poles are answered under Services and easements, where the council asks" : "In the street or nearby, so nothing to decide";
      items.push({ id: `utility:${items.length}`, group: "info", label: f.asset ? ASSET_LABELS[f.asset.kind] : "Services", display: f.detail, current: "", why, evidence: [evidence(f)] });
      continue;
    }
    if (item) byItem.set(item, [...(byItem.get(item) ?? []), f]);
    else items.push({ id: `topic:${f.topic}`, group: "info", label: TOPICS[f.topic].label, display: f.detail || f.status, current: "", why: "Recorded with the certificate; check the pathway's approval route", evidence: [evidence(f)] });
  }
  for (const item of CHECKLIST_ITEMS) {
    let found = byItem.get(item);
    if (!found) continue;
    const id = `check:${item}`;
    const was = checks[item];
    let flood: Flood | undefined;
    if (item === FLOOD_ITEM) {
      // A council flood certificate outranks the s10.7 for flood (owner, 22 Dec 2026): in this reading, or already on file.
      const council = found.filter((f) => f.part === "flood_certificate");
      const onFile = readFlood(bundle)?.entry.authority === "flood_certificate";
      const outranked = council.length ? found.filter((f) => f.part !== "flood_certificate") : onFile ? found : [];
      for (const f of outranked) items.push({ id: `topic:${f.topic}:${f.part}`, group: "info", label: TOPICS[f.topic].label, display: f.status, current: "", why: "A council flood certificate outranks the s10.7 for flood", evidence: [evidence(f)] });
      if (!council.length && onFile) continue;
      if (council.length) {
        found = council;
        flood = floodFrom(council, output, dates.flood_certificate ?? null);
      }
    }
    const hit = found.filter((f) => f.status === "affected");
    const current = [checkText(was), was?.n].filter(Boolean).join(": ");
    if (!hit.length && was?.s !== "Issue" && found.some((f) => NEVER_CLEARS.includes(f.topic) || PARTLY.includes(f.topic))) {
      const why = found.some((f) => NEVER_CLEARS.includes(f.topic)) ? "One document showing nothing doesn't clear it" : "The certificate answers only part of this, so it isn't cleared";
      items.push({ id, group: "info", label: item, display: "Not affected, per this document", current, why, evidence: found.map(evidence) });
      continue;
    }
    // No council policy isn't "not mapped": only a map that was read and shows nothing lets it clear (D1).
    const kept = hit.length || was?.s === "Issue" ? null : (found.flatMap((f) => (isPolicyTopic(f.topic) ? [notCleared(bundle, f.topic)] : [])).find((w) => w !== null) ?? null);
    if (kept) {
      items.push({ id, group: "info", label: item, display: "No council policy restriction, per this document", current, why: kept, evidence: found.map(evidence) });
      continue;
    }
    const about = hit.length ? hit : found;
    const note = [...new Set(about.map((f) => {
      const text = hit.length ? f.detail || `${TOPICS[f.topic].label}: affected` : `${TOPICS[f.topic].label}: ${isPolicyTopic(f.topic) ? "no council policy restriction" : "not affected"}`;
      return `${text}${f.class && !text.includes(f.class) ? ` (${f.class})` : ""}, per the ${sourceOf(f.part, f.page, dates[f.part] ?? null)}.`;
    }))].join(" ").slice(0, 1000);
    // One enquiry is several files: a later one adds to what an earlier one left under review.
    const assets = hit.flatMap((f) => f.asset ?? []);
    const earlier = assets.length && was?.s === "Needs review" ? (was.n?.trim() ?? "") : "";
    const major = assets.some(majorInSite);
    const action = was?.s === "Issue" ? "note" : hit.length ? "issue" : "clear";
    const needsCost = major || (!!flood && floodNeedsCost(flood));
    // Never pre-filled where the cost itself is the decision, nor for a major asset on the boundary.
    const prefill = action !== "issue" || needsCost || assets.some((a) => a.major) ? null : assets.length ? prefillForAssets(defaults, assets.map((a) => a.kind)) : prefillFor(defaults, item);
    // A flood certificate's note and severity come from the whole certificate: floodway or high hazard → deal-breaker.
    const levels = flood ? output.values.filter((v) => v.part === "flood_certificate") : [];
    items.push({ id, group: "checklist", label: item, display: hit.length ? "Affected" : "Not affected", current, ...(action === "note" && major ? { why: "A trunk, major or high-pressure asset is in the site: check the choice and figures still cover it" } : {}), evidence: [...found.map(evidence), ...levels.map((v) => ({ page: v.page, quote: v.quote, part: PART_TEXT[v.part], status: `${valueName(v.key)}: ${v.display}` }))], check: { item, action, note: flood ? floodNote(flood) : earlier && !earlier.includes(note) ? `${earlier} ${note}`.slice(0, 1000) : note, severity: flood ? floodSeverity(flood) : defaultSeverity(item), phase: assets.length && !assets.some((a) => PIPES.includes(a.kind)) ? "construction" : defaultPhase(item), ...(needsCost ? { needsCost: true as const } : prefill ? { prefill } : {}) } });
    checkWrites.push({ id, item, findings: found, ...(flood ? { flood } : {}) });
  }
  return { match: propertyMatch(output.property, bundle.site), items, writes, checks: checkWrites, dates };
}

/** What a run is waiting for: 0 once it's reviewed, or when there's nothing to decide. */
export function openFindings(step: StepDocument | null): number {
  if (!step) return 0;
  if (step.review) return step.review.left ?? 0;
  if (step.money) return 1;
  // Services in the street or nearby are for information: only those on the site need a decision (D4).
  if (step.kind === "byda") return step.output?.findings.some((f) => f.asset && affectsSite(f.asset)) ? 1 : 0;
  return step.output ? step.output.values.length + step.output.findings.length : 0;
}

/** A reading with something to show: a C1 document's findings, or a quote, term sheet or report. */
export const hasReading = (step: StepDocument | null): boolean => !!(step?.output || step?.money);

export type Decision = { accept: boolean; severity?: Severity; cost?: number | null; months?: number | null; phase?: string; note?: string };
export type Decisions = Record<string, Decision>;

/** What the review screen starts with: everything accepted except differences, which a person must decide. */
export function startingDecisions(items: readonly ReviewItem[]): Decisions {
  return Object.fromEntries(
    items.flatMap((i): [string, Decision][] => {
      if (i.group === "info" || i.group === "differs") return [];
      return [[i.id, i.check ? { accept: true, note: i.check.note, ...(i.check.action === "issue" ? { severity: i.check.severity, cost: i.check.prefill?.cost ?? null, months: i.check.prefill?.months ?? null, phase: i.check.prefill?.phase ?? i.check.phase } : {}) } : { accept: true }]];
    }),
  );
}

/** What "Accept all" takes: never a difference, nor a constraint that needs a cost or a deal-breaker decided (D1). */
export const acceptAll = (items: readonly ReviewItem[]): ReviewItem[] => items.filter((i) => i.group !== "info" && i.group !== "differs" && i.check?.action !== "issue");

/** Decisions as they came from the browser → known ids and valid values only. Findings left out stay undecided. */
export function parseDecisions(raw: unknown, items: readonly ReviewItem[]): { ok: true; decisions: Decisions } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const out: Decisions = {};
  if (!isObj(raw)) return { ok: false, errors: ["Decisions: not valid"] };
  for (const i of items) {
    if (i.group === "info") continue;
    const d = raw[i.id];
    if (d === undefined) continue;
    if (!isObj(d) || typeof d.accept !== "boolean") {
      errors.push(`${i.label}: accept or reject it`);
      continue;
    }
    const next: Decision = { accept: d.accept };
    if (d.accept && i.check) {
      next.note = typeof d.note === "string" ? d.note.trim().replace(/\s+/g, " ").slice(0, 1000) : i.check.note;
      if (i.check.action === "issue") {
        const amount = (v: unknown, name: string, max: number, whole: boolean): number | null => {
          if (v === null || v === undefined) return null;
          if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max && (!whole || Number.isInteger(v))) return v;
          errors.push(`${i.label}: ${name} must be ${whole ? `whole months, up to ${max}` : "a positive number"}`);
          return null;
        };
        next.severity = d.severity === "stop" ? "stop" : "allow";
        if (next.severity === "allow") {
          next.cost = amount(d.cost, "cost", 100_000_000, false);
          next.months = amount(d.months, "time", MAX_RISK_MONTHS, true);
          next.phase = RISK_PHASES.find((p) => p === d.phase) ?? i.check.phase;
        }
        if (next.note.length < ISSUE_NOTE_MIN) errors.push(`${i.label}: say what it is in the note`);
      }
    }
    out[i.id] = next;
  }
  return errors.length ? { ok: false, errors } : { ok: true, decisions: out };
}

/** The checklist entry a decision gives. An allowance with no figures yet is "Needs review": half an allowance would count as a deal-breaker. */
export function entryFor(check: NonNullable<ReviewItem["check"]>, d: Decision, was: ChecklistEntry | undefined): ChecklistEntry {
  const note = d.note ?? check.note;
  if (check.action === "note") {
    const before = was?.n?.trim() ?? "";
    return { ...was, n: [before, before.includes(note) ? "" : note].filter(Boolean).join(" ").slice(0, 1000) };
  }
  if (check.action === "clear") return { s: "Clear / complies", n: note };
  if (d.severity === "stop") return { s: "Issue", sev: "stop", n: note };
  const e: ChecklistEntry = { s: "Issue", sev: "allow", n: note, cost: d.cost ?? null, months: d.months ?? null, phase: d.phase ?? check.phase };
  // Medium flood hazard (H3–H4, owner, 22 Dec 2026) and a major asset in the site (D4): allowing for it needs a cost.
  if (check.needsCost && !((d.cost ?? 0) > 0)) return { s: "Needs review", n: note };
  return allowanceOf(check.item, e) ? e : { s: "Needs review", n: note };
}

export type ApplyPlan = { patch: Record<string, unknown>; bundle: SiteBundle; record: ReviewRecord };

/** Every value Apply writes. The decisions must have been parsed against the same review. */
export function planApply(bundle: SiteBundle, review: Review, decisions: Decisions, ctx: { runId: string; userId: string; at: string }): ApplyPlan {
  let site = bundle.site;
  const patch: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => {
    patch[k] = v;
    site = { ...site, [k]: v };
  };
  const meta = readFieldMeta(site.field_meta);
  const facts = readFacts(site.facts);
  const accepted = (id: string) => decisions[id]?.accept === true;
  const stamp = { sourceUrl: null, accepted: true, runId: ctx.runId, at: ctx.at };
  let metaChanged = false;
  let factsChanged = false;

  for (const w of review.writes) {
    if (!accepted(w.id)) continue;
    const source = sourceOf(w.part, w.page, review.dates[w.part] ?? null);
    const authority = authorityOf(w.part);
    const t = w.target;
    if (t.kind === "meta" && t.key === "permissibility") {
      const answer = w.value === "Permitted" ? ("Permitted" as const) : w.value === "Prohibited" ? ("Prohibited" as const) : null;
      if (!answer) continue;
      const had = meta.fields.permissibility;
      const certificate = { answer, source, at: ctx.at };
      meta.fields.permissibility = { ...(had ?? { source: null, sourceUrl: null, accepted: false, runId: null, at: null }), certificate };
      metaChanged = true;
      // A person's override stands beside it.
      if (had?.override) continue;
      const a = permissibilityOf({ ...bundle, site: { ...site, field_meta: writeFieldMeta(meta) } }, sydneyDay(new Date(ctx.at)));
      const value = a?.value ?? answer;
      const own = value === answer && (!a || a.confirmed);
      set(t.column, value);
      meta.fields.permissibility = own ? { source, ...stamp, authority, certificate } : { source: a!.source, sourceUrl: null, accepted: a!.confirmed, runId: null, at: ctx.at, certificate };
    } else if (t.kind === "meta") {
      set(t.column, w.value);
      meta.fields[t.key] = { source, ...stamp, authority };
      metaChanged = true;
    } else if (t.kind === "size") {
      const [value, from, ok] = t.key === "siteArea" ? ["site_area_m2", "site_area_source", "site_area_accepted"] : ["frontage_m", "frontage_source", "frontage_accepted"];
      set(value, w.value);
      set(from, source);
      set(ok, true);
      facts[t.key] = { value: w.value, source, ...stamp, authority, by: ctx.userId };
      factsChanged = true;
    } else {
      const controls = isObj(site.controls) ? (site.controls as Record<string, Json>) : {};
      set("controls", { ...controls, [t.key]: { value: w.value as number, source, accepted: true } });
    }
  }

  const checks = { ...readChecks(site.checks) };
  const certificate = readCertificate(site.facts) ?? { date: null, findings: {} };
  let certified = false;
  for (const c of review.checks) {
    if (!accepted(c.id)) continue;
    const item = review.items.find((i) => i.id === c.id)!;
    checks[c.item] = entryFor(item.check!, decisions[c.id], checks[c.item]);
    const strongest = c.findings.find((f) => f.part === "s10.7") ?? c.findings[0];
    meta.checks[c.item] = { source: sourceOf(strongest.part, strongest.page, review.dates[strongest.part] ?? null), ...stamp, authority: authorityOf(strongest.part) };
    metaChanged = true;
    for (const f of c.findings) {
      if (f.part !== "s10.7") continue;
      certificate.findings = { ...certificate.findings, [f.topic]: { status: f.status, class: f.class } };
      certified = true;
    }
    set("checks", checks);
  }
  // A council flood certificate's findings (C2b): the flood fact, unless a newer certificate is on file.
  for (const c of review.checks) {
    if (!accepted(c.id) || !c.flood) continue;
    const had = readFlood({ site })?.value;
    if (had?.from === "flood_certificate" && had.date && c.flood.date && c.flood.date < had.date) continue;
    const page = c.findings[0].page;
    facts.flood = { value: c.flood as unknown as Json, source: sourceOf("flood_certificate", page, c.flood.date), ...stamp, authority: "flood_certificate", by: ctx.userId };
    factsChanged = true;
  }
  if (certified) {
    const page = review.checks.flatMap((c) => c.findings).find((f) => f.part === "s10.7")!.page;
    const date = review.dates["s10.7"] ?? certificate.date;
    facts.certificate = { value: { date, findings: certificate.findings } as unknown as Json, source: sourceOf("s10.7", page, date), ...stamp, authority: "s10.7", by: ctx.userId };
    factsChanged = true;
  }
  if (metaChanged) set("field_meta", writeFieldMeta(meta));
  if (factsChanged) set("facts", writeFacts(facts));

  const items = review.items.flatMap((i): ReviewedItem[] => (i.group === "info" || !decisions[i.id] ? [] : [{ id: i.id, label: i.label, display: i.display, decision: accepted(i.id) ? ("applied" as const) : ("rejected" as const) }]));
  return { patch, bundle: { ...bundle, site }, record: { at: ctx.at, by: ctx.userId, items } };
}

/* ---------------- Row by row, with Undo (D1) ---------------- */

const at = (root: unknown, path: readonly string[]): unknown => path.reduce<unknown>((v, k) => (isObj(v) ? v[k] : undefined), root);
const hashOf = (v: unknown) => hash53(canonicalJson(v ?? null));

/** Every place a decision on this finding writes. */
function pathsOf(review: Review, id: string): string[][] {
  const w = review.writes.find((x) => x.id === id);
  if (w) {
    const t = w.target;
    if (t.kind === "meta") return [[t.column], ["field_meta", t.key]];
    if (t.kind === "control") return [["controls", t.key]];
    return t.key === "siteArea" ? [["site_area_m2"], ["site_area_source"], ["site_area_accepted"], ["facts", "siteArea"]] : [["frontage_m"], ["frontage_source"], ["frontage_accepted"], ["facts", "frontage"]];
  }
  const c = review.checks.find((x) => x.id === id);
  if (!c) return [];
  return [["checks", c.item], ["field_meta", "checks", c.item], ...c.findings.filter((f) => f.part === "s10.7").map((f) => ["facts", "certificate", "value", "findings", f.topic]), ...(c.flood ? [["facts", "flood"]] : [])];
}

/**
 * Applies the decisions one at a time on top of what's already decided, so
 * each keeps its own Undo and figures. `figures` works out the site's figures.
 */
export function decideRows(bundle: SiteBundle, output: DocumentOutput, had: ReviewRecord | null, decisions: Decisions, ctx: { runId: string; userId: string; at: string }, figures: (b: SiteBundle) => ReviewFigures): ApplyPlan {
  const certificate = had ? had.certificate : ((at(bundle.site.facts, ["certificate"]) ?? null) as Json);
  const items = [...(had?.items ?? [])];
  const patch: Record<string, unknown> = {};
  let now = bundle;
  let before = figures(now);
  const order = reviewOf(bundle, output).items.filter((i) => decisions[i.id]);
  for (const { id } of order) {
    const review = reviewOf(now, output);
    const p = planApply(now, review, { [id]: decisions[id] }, ctx);
    if (!p.record.items.length) continue;
    const slices = decisions[id].accept ? pathsOf(review, id).map((path): Slice => ({ path, before: (at(now.site, path) ?? null) as Json, wrote: hashOf(at(p.bundle.site, path)) })) : [];
    const after = decisions[id].accept ? figures(p.bundle) : before;
    items.push({ ...p.record.items[0], slices, figures: { before, after } });
    Object.assign(patch, p.patch);
    now = p.bundle;
    before = after;
  }
  return { patch, bundle: now, record: { at: ctx.at, by: ctx.userId, items, left: stillOpen(now, output, items).length, certificate } };
}

/** The findings nobody has decided yet, against the site as it is now. */
export function stillOpen(bundle: SiteBundle, output: DocumentOutput, decided: readonly { id: string }[]): ReviewItem[] {
  return reviewOf(bundle, output).items.filter((i) => i.group !== "info" && !decided.some((d) => d.id === i.id));
}

/** Puts back what one decision wrote, and opens the finding again. Null when the site has changed there since. */
export function undoRow(bundle: SiteBundle, output: DocumentOutput, record: ReviewRecord, id: string, ctx: { userId: string; at: string }): ApplyPlan | null {
  const item = record.items.find((i) => i.id === id);
  if (!item?.slices || item.slices.some((s) => hashOf(at(bundle.site, s.path)) !== s.wrote)) return null;
  const site = JSON.parse(JSON.stringify(bundle.site)) as Record<string, unknown>;
  const put = (path: readonly string[], v: Json) => {
    const parent = at(site, path.slice(0, -1));
    if (!isObj(parent)) return;
    if (v === null && path.length > 1) delete parent[path[path.length - 1]];
    else parent[path[path.length - 1]] = v;
  };
  for (const s of item.slices) put(s.path, s.before);
  const items = record.items.filter((i) => i.id !== id);
  // The last of its certificate findings gone: the certificate's own date and source go back too.
  const certified = (i: ReviewedItem) => i.slices?.some((s) => s.path[1] === "certificate") ?? false;
  if (certified(item) && !items.some(certified)) put(["facts", "certificate"], record.certificate ?? null);
  const patch = Object.fromEntries([...new Set(item.slices.map((s) => s.path[0]))].map((k) => [k, site[k]]));
  const next = { ...bundle, site: { ...bundle.site, ...patch } } as SiteBundle;
  return { patch, bundle: next, record: { ...record, at: ctx.at, by: ctx.userId, items, left: stillOpen(next, output, items).length } };
}
