/**
 * A council draft worked out from its reads and a person's decisions
 * (Package D5c). Pure, tested. Worked out on read, never stored: only the
 * reads and the decisions are.
 *
 * Exceptions only (owner, 27 Dec 2026): a rule that passes every check is
 * published as Confirmed; anything else waits. Acting on an exception IS the
 * check (owner, 28 Dec 2026): accepted, edited or dismissed, it's Confirmed,
 * sourced to its document, clause and page, with who reviewed it and when.
 * Only something new about it (a flag that wasn't there) opens it again.
 */
import { createHash } from "node:crypto";
import { pagesText } from "../documents/files.ts";
import { stripContacts } from "../documents/money.ts";
import { dayText, sydneyDay } from "../rules/label.ts";
import type { Contribution, LevyBand, RulePack, RuleValue } from "../rules/types.ts";
import { packIssues } from "../rules/validate.ts";
import { levyText, ruleText } from "../rules/value.ts";
import { areaOverlaps, areasIn, contributionsAreas, ruleAreas, type Area, type AreaMethod } from "./areas.ts";
import { assembleDraft } from "./assemble.ts";
import { baseRules, lookedFor, pairUp, updatedPack, type ChangeLine, type Pair } from "./changes.ts";
import { otherPlans, withOtherPlans, type OtherPlans } from "./other-plans.ts";
import { chargeOf, type PlanFacts, type PlanLine } from "./plans.ts";
import type { Topic, ReadPart } from "./parts.ts";
import { gapsOf, informationOnly, passes, whyOf, type Gap, type Why } from "./review.ts";
import { slotOf, USE_LABELS, USES, type DocType, type SlotGroup, type Use } from "./slots.ts";
import { clashes, merge, readValue, withConflicts, type Candidate, type Combined, type CouncilOutput, type Levy, type NoneSaid, type PermissionRead, type Quote } from "./validate.ts";

/** What the free lookup returned for an address tried. */
export type TestAddress = { address: string; lep: string | null; zone: string | null; localProvisions: string | null; fsr: string[]; lotSize: string[]; /** From the NSW suburb boundaries; null where they couldn't be read. */ suburb?: string | null; at: string };

export const ACTIONS = ["accept", "edit", "reject", "dismiss", "enter", "none", "gap", "keep", "remove"] as const;
export type Action = (typeof ACTIONS)[number];
export type Edit = { value?: RuleValue; permission?: "Permitted" | "Prohibited"; clause?: string; condition?: string | null; uses?: Use[]; documentId?: string; page?: number | null };
export type Decision = { action: Action; reason: string | null; edit: Edit | null; /** What was wrong with it when it was decided. */ flags: string[]; by: string; at: string };
export type Decisions = Record<string, Decision>;

export type DraftDocument = { id: string; type: DocType; title: string; page_count: number | null; parts: { topics: Topic[]; parts: ReadPart[] } | null; scanned: number[] };
export type DraftRead = { id: string; document_id: string; pages: number[]; status: string; created_at: string; output: CouncilOutput | null };
export type DraftInput = {
  council: string;
  lep: string | null;
  zone: string;
  areaMethod: AreaMethod;
  areas: Area[];
  addresses: TestAddress[];
  decisions: Decisions;
  documents: DraftDocument[];
  reads: DraftRead[];
  base: RulePack | null;
  hpc: Contribution | null;
  /** Plans being replaced, as the last search for documents found them. */
  replacing?: readonly string[];
  /** What a person still has to say about the app's area answers. */
  areaNotes?: readonly string[];
  /** The app's questions about contributions: shown, never in the way. */
  planNotes?: readonly string[];
  /** Every contributions plan, uploaded or expected, and what it is to two dwellings (decided.ts). */
  plans?: readonly PlanLine[];
  /** What each plan's text says, by document. */
  planFacts?: Readonly<Record<string, PlanFacts | undefined>>;
  /** The current pack's gaps a person says are answered now (D5d). */
  gapsClosed?: readonly string[];
  /** Display names, by user id. */
  names: ReadonlyMap<string, string>;
  /** Pack ids a route may point at. */
  packIds: readonly string[];
  today: string;
};

export type ItemKind = "rule" | "permission" | "none" | "levy" | "roads" | "gap" | "base";
export type ItemState = "auto" | "open" | "reviewed" | "left_out";
/** One line of the review, as the page shows it. */
export type Item = {
  key: string;
  kind: ItemKind;
  group: SlotGroup | "Permissibility" | "Contributions";
  what: string;
  uses: Use[];
  value: string;
  unit: string;
  /** For the edit form. */
  raw: RuleValue | null;
  condition: string | null;
  areas: string | null;
  note: string | null;
  document: string;
  documentId: string | null;
  clause: string;
  page: number | null;
  quotes: Quote[];
  flags: string[];
  why: Why | "base" | null;
  /** A site is tested on it, or charged by it. */
  tested: boolean;
  state: ItemState;
  actions: Action[];
  /** The rule of the current pack it stands in for: rejecting it needs a reason. */
  replaces: string | null;
  decision: { action: Action; reason: string | null; text: string } | null;
  /** Decided before, but something new has come up since. */
  reopened: boolean;
};

export type Change = { kind: "changed" | "added" | "removed" | "kept" | "open"; what: string; was: string; now: string; remark: string | null };
export type Worked = {
  items: Item[];
  changes: Change[] | null;
  unchanged: number;
  carried: string[];
  pack: RulePack | null;
  /** What has to be fixed before it can be published. */
  problems: string[];
  /** Worth knowing; never in the way. */
  notes: string[];
  /** Contributions plans this pack won't hold (D5d). */
  others: OtherPlans;
  /** The current pack's gaps, carried over unless closed (D5d). */
  baseGaps: { text: string; closed: boolean }[];
  counts: { byChecks: number; byYou: number; leftOut: number; openTested: number; openInfo: number; baseOpen: number; /** Of those open, the ones publishing waits for. */ blocking: number };
  ready: boolean;
};

/* ------------------------------------------------------------------ */
/* Reads in force                                                       */
/* ------------------------------------------------------------------ */

/** A later read of the same document that covers all of an earlier one's pages takes its place. */
export function inForce(reads: readonly DraftRead[]): DraftRead[] {
  const good = reads.filter((r) => r.output && (r.status === "ok" || r.status === "partial")).sort((a, b) => a.created_at.localeCompare(b.created_at));
  return good.filter((r, i) => !good.slice(i + 1).some((later) => later.document_id === r.document_id && r.pages.every((p) => later.pages.includes(p))));
}

/** The readings under the document's title as it is now, so a corrected title is every rule's source. */
export function retitled(r: DraftRead, title: string): DraftRead {
  if (!r.output) return r;
  const named = <T extends { instrument: string }>(x: T): T => ({ ...x, instrument: title });
  const o = r.output;
  return { ...r, output: { ...o, rules: o.rules.map(named), none: o.none.map(named), permissions: o.permissions.map(named), levies: o.levies.map(named), majorRoads: o.majorRoads && named(o.majorRoads), land: o.land && named(o.land) } };
}

/** Suggested or chosen pages of a document that no read has covered. */
export function pagesLeft(document: DraftDocument, reads: readonly DraftRead[]): number[] {
  const read = new Set(inForce(reads).filter((r) => r.document_id === document.id).flatMap((r) => r.pages));
  return (document.parts?.parts ?? []).flatMap((p) => p.pages).filter((p) => !read.has(p));
}

/* ------------------------------------------------------------------ */
/* Items                                                                */
/* ------------------------------------------------------------------ */

const hash = (...v: unknown[]) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 20);
/** What a decision is about: the finding itself, never its flags, so the same reading keeps its decision. */
const ruleKey = (c: Candidate) => `r:${hash(c.instrument, c.slot, c.uses, c.value, c.areas, c.condition, c.clause)}`;
const noneKey = (n: NoneSaid) => `n:${hash(n.instrument, n.slot, n.uses, n.clause)}`;
const permissionKey = (p: PermissionRead) => `p:${hash(p.instrument, p.use, p.value)}`;
const levyKey = (l: Levy) => `l:${hash(l.instrument, l.clause, l.bands, l.amount, l.applies)}`;
const gapKey = (g: Gap) => `g:${g.slot ?? (g.uses.length ? "permission" : "contributions")}:${g.uses.join("+")}`;
export const baseKey = (id: string) => `b:${id}`;

/** Reads that share a page can give the same finding twice. */
const once = <T,>(list: readonly T[], key: (x: T) => string): T[] => [...new Map(list.map((x) => [key(x), x])).values()];
const said = (value: RuleValue, unit: string) => ruleText({ value, unit });
export const levySaid = (l: Pick<Levy, "bands" | "amount">): string => (l.bands ? levyText(l.bands) : `$${(l.amount ?? 0).toLocaleString("en-AU")} for each additional dwelling`);
/** A levy's rates in the shape the edit form uses. */
const levyRaw = (l: Pick<Levy, "bands" | "amount">): RuleValue => (l.bands ? { type: "bands", basis: "whole_site", bands: l.bands.map((b) => ({ ...(b.upTo !== undefined ? { upTo: b.upTo } : {}), value: b.percent })) } : { type: "number", value: l.amount ?? 0 });
function levyOf(v: RuleValue): Pick<Levy, "bands" | "amount"> | null {
  if (v.type === "number") return { bands: null, amount: v.value };
  if (v.type !== "bands" || v.bands.some((b) => b.under !== undefined || b.value > 100)) return null;
  return { bands: v.bands.map((b): LevyBand => ({ ...(b.upTo !== undefined ? { upTo: b.upTo } : {}), percent: b.value })), amount: null };
}

const DID: Record<Action, string> = { accept: "Accepted", edit: "Edited", reject: "Left out", dismiss: "Dismissed as a false alarm", enter: "Entered by hand", none: "The council has none", gap: "Left as a gap", keep: "Kept", remove: "Removed" };

export function workOut(i: DraftInput): Worked {
  const reads = inForce(i.reads);
  const docOf = new Map(i.documents.map((d) => [d.title, d]));
  const read = [...new Set(reads.flatMap((r) => i.documents.find((d) => d.id === r.document_id)?.type ?? []))];
  const who = (d: Decision) => `reviewed by ${i.names.get(d.by) ?? "an Admin"}, ${dayText(sydneyDay(new Date(d.at)))}`;
  const area = i.areaMethod === "clause_map" ? (ruleAreas(i.areas)[0]?.name ?? null) : null;
  const all = merge(reads.map((r) => r.output!));
  // Another area's rules belong in that area's own draft.
  const mine = (c: Candidate) => !area || c.areas?.map !== "clause" || c.areas.names.some((n) => n.toLowerCase() === area.toLowerCase());
  const ownArea = (c: Candidate): Candidate => (area && c.areas?.map === "clause" ? { ...c, areas: null } : c);
  const found: Combined = { ...all, rules: once(all.rules.filter(mine).map(ownArea), ruleKey), none: once(all.none, noneKey), levies: once(all.levies, levyKey) };

  const base = i.base ? baseRules(i.base) : [];
  const standsFor = new Map<string, string>();
  for (const p of pairUp(base, found.rules).values()) if (!standsFor.has(ruleKey(p.candidate))) standsFor.set(ruleKey(p.candidate), p.base.rule.label);

  const items: Item[] = [];
  const decisionOf = (key: string) => i.decisions[key] as Decision | undefined;
  /** Adds an item and says how it stands. */
  const add = (o: Pick<Item, "key" | "kind" | "group" | "what" | "actions"> & Partial<Item>, ok: boolean): { state: ItemState; decision: Decision | null } => {
    const d = decisionOf(o.key);
    const flags = o.flags ?? [];
    // Leaving it out holds whatever else comes up; anything else is looked at again when something new does.
    const holds = !!d && (d.action === "reject" || flags.every((f) => d.flags.includes(f)));
    const state: ItemState = holds ? (d.action === "reject" || d.action === "remove" ? "left_out" : "reviewed") : ok ? "auto" : "open";
    items.push({ uses: [], value: "", unit: "", raw: null, condition: null, areas: null, note: null, document: "", documentId: docOf.get(o.document ?? "")?.id ?? null, clause: "", page: null, quotes: [], flags: [], why: null, tested: true, replaces: null, ...o, state, decision: holds ? { action: d.action, reason: d.reason, text: `${DID[d.action]}, ${who(d)}` } : null, reopened: !!d && !holds });
    return { state, decision: holds ? d : null };
  };
  const from = (f: { instrument: string; clause: string; quotes: Quote[]; flags: string[] }) => ({ document: f.instrument, clause: f.clause, page: f.quotes[0]?.page ?? null, quotes: f.quotes, flags: f.flags });

  /* Permissibility */
  const permissions = found.permissions.map((p) => {
    const ok = passes({ flags: p.flags });
    const { decision: d } = add({ key: permissionKey(p), kind: "permission", group: "Permissibility", what: `Permissibility, ${USE_LABELS[p.use]}`, uses: [p.use], value: p.value === "Check" ? "The two readings disagree" : p.value, note: p.term ? `By "${p.term}"` : null, ...from(p), why: ok ? null : whyOf(p.flags), actions: p.value === "Check" ? ["edit"] : ok ? ["edit"] : ["accept", "edit", "dismiss"] }, ok);
    return d ? { ...p, value: d.edit?.permission ?? p.value, clause: d.edit?.clause ?? p.clause, flags: [], reviewed: who(d) } : p;
  });

  /* Rules: those left out can't disagree with the rest. */
  const isOut = (c: Candidate) => decisionOf(ruleKey(c))?.action === "reject";
  const kept = withConflicts({ ...found, rules: found.rules.filter((c) => !isOut(c)) }).rules;
  const rules: Candidate[] = [];
  for (const c of [...kept, ...found.rules.filter(isOut)]) {
    const slot = slotOf(c.slot)!;
    const ok = passes(c);
    const key = ruleKey(c);
    const { state, decision: d } = add(
      {
        key, kind: "rule", group: slot.group, what: slot.label, uses: c.uses, value: said(c.value, slot.unit), unit: slot.unit, raw: c.value, condition: c.condition, areas: c.areas ? c.areas.names.join(", ") : null, note: c.note, ...from(c), why: ok ? null : whyOf(c.flags),
        tested: !informationOnly(c), replaces: standsFor.get(key) ?? null, actions: ok ? ["edit", "reject"] : ["accept", "edit", "reject", "dismiss"],
      },
      ok,
    );
    if (state === "left_out") continue;
    if (!d) rules.push(c);
    else {
      const e = d.edit;
      const now: Candidate = { ...c, value: e?.value ?? c.value, clause: e?.clause ?? c.clause, uses: e?.uses ?? c.uses, condition: e && "condition" in e ? (e.condition ?? null) : c.condition, flags: [], reviewed: who(d) };
      rules.push(now);
      const line = items.at(-1)!;
      Object.assign(line, { value: said(now.value, slot.unit), raw: now.value, clause: now.clause, uses: now.uses, condition: now.condition });
      if (e && JSON.stringify(now.value) !== JSON.stringify(c.value)) line.note = [`Read as: ${said(c.value, slot.unit)}`, c.note].filter(Boolean).join(". ");
    }
  }

  const none = found.none.filter((n) => {
    const ok = passes({ flags: n.flags });
    return add({ key: noneKey(n), kind: "none", group: slotOf(n.slot)!.group, what: slotOf(n.slot)!.label, uses: n.uses, value: "The document says there is none", ...from(n), why: ok ? null : whyOf(n.flags), actions: ok ? ["reject"] : ["accept", "reject", "dismiss"] }, ok).state !== "left_out";
  });

  const roleOf = new Map((i.plans ?? []).flatMap((p) => (p.documentId ? [[p.documentId, p] as const] : [])));
  const edited = new Set<Levy>();
  const levies = found.levies.flatMap((l): Levy[] => {
    const ok = passes({ flags: l.flags });
    const plan = roleOf.get(docOf.get(l.instrument)?.id ?? "");
    if (plan && plan.role !== "used") {
      // The whole plan is left out, with why; changing that is done on the plan (Areas), not rate by rate.
      add({ key: levyKey(l), kind: "levy", group: "Contributions", what: l.bands ? "s7.12 levy" : "Contribution", value: levySaid(l), unit: l.bands ? "%" : "$", raw: levyRaw(l), note: l.applies || null, ...from(l), flags: [], tested: false, actions: [] }, true);
      Object.assign(items.at(-1)!, { state: "left_out", decision: { action: "reject", reason: plan.why, text: plan.role === "other" ? "A different plan, not in these rules" : "Not applicable to two dwellings" }, reopened: false });
      return [];
    }
    const land = contributionsAreas(i.areas).filter((a) => a.contributions.includes(docOf.get(l.instrument)?.id ?? ""));
    const { state, decision: d } = add({ key: levyKey(l), areas: land.map((a) => a.name).join(", ") || null, kind: "levy", group: "Contributions", what: l.bands ? "s7.12 levy" : "Contribution", value: levySaid(l), unit: l.bands ? "%" : "$", raw: levyRaw(l), note: l.applies || null, ...from(l), why: ok ? null : whyOf(l.flags), actions: ok ? ["edit", "reject"] : ["accept", "edit", "reject", "dismiss"] }, ok);
    if (state === "left_out") return [];
    // One plan can cover several areas: each gets its own row in the pack.
    const placed = (x: Levy): Levy[] => (land.length ? land.map((a) => ({ ...x, area: { name: a.name, suburbs: a.suburbs, ...(a.part ? { part: true as const } : {}) } })) : [x]);
    if (!d) return placed(l);
    const now: Levy = { ...l, ...((d.edit?.value && levyOf(d.edit.value)) || {}), clause: d.edit?.clause ?? l.clause, flags: [], reviewed: who(d) };
    Object.assign(items.at(-1)!, { value: levySaid(now), raw: levyRaw(now), clause: now.clause });
    const rows = placed(now);
    if (d.action === "edit") for (const x of rows) edited.add(x);
    return rows;
  });

  let majorRoads = found.majorRoads;
  if (majorRoads) {
    const ok = passes({ flags: majorRoads.flags });
    const r = add({ key: `m:${hash(majorRoads.instrument, majorRoads.setback, majorRoads.roads)}`, kind: "roads", group: "Building envelope", what: "Front setback on major roads", value: `${majorRoads.setback} m on ${majorRoads.roads.length} roads: ${majorRoads.roads.map((x) => x.name).join(", ")}`, unit: "m", ...from(majorRoads), why: ok ? null : whyOf(majorRoads.flags), actions: ok ? ["reject"] : ["accept", "reject", "dismiss"] }, ok);
    if (r.state === "left_out") majorRoads = null;
    else if (r.decision) majorRoads = { ...majorRoads, flags: [] };
  }

  /* Expected, but not found. Something left out was found, so it isn't a gap; nor is one the current pack answers. */
  const inBase = (g: Gap) => (g.slot ? base.some((b) => b.slot === g.slot && g.uses.every((u) => b.uses.includes(u))) : !!i.base);
  for (const g of gapsOf(found, read).filter((x) => !inBase(x))) {
    const permission = !g.slot && g.uses.length > 0;
    const slot = g.slot ? slotOf(g.slot)! : null;
    const { decision: d } = add({ key: gapKey(g), kind: "gap", group: slot?.group ?? (permission ? "Permissibility" : "Contributions"), what: g.what, uses: g.uses, value: "Not found in the pages read", unit: slot?.unit ?? (permission ? "" : "%"), why: "gap", flags: ["Expected, but not found in the pages read"], tested: !!slot?.control || !!slot?.measure || !!slot?.envelope || !slot, actions: permission ? ["enter", "gap"] : ["enter", "none", "gap", "dismiss"] }, false);
    if (!d) continue;
    const e = d.edit;
    const document = i.documents.find((x) => x.id === e?.documentId);
    const typed = { instrument: document?.title ?? i.council, doc: document?.type ?? ("dcp" as const), clause: e?.clause ?? "", quotes: e?.page ? [{ page: e.page, quote: "", state: "found" as const }] : [], flags: [], reviewed: who(d) };
    const line = items.at(-1)!;
    if (d.action === "enter") {
      Object.assign(line, { document: typed.instrument, documentId: document?.id ?? null, clause: typed.clause, page: e?.page ?? null });
      if (permission && e?.permission) {
        permissions.push({ ...typed, use: g.uses[0], value: e.permission, term: "" });
        line.value = e.permission;
      } else if (slot && e?.value) {
        rules.push({ ...typed, slot: slot.key, uses: e.uses ?? g.uses, value: e.value, areas: null, condition: e.condition ?? null, noVariation: false, note: null });
        Object.assign(line, { value: said(e.value, slot.unit), raw: e.value, condition: e.condition ?? null });
      } else if (e?.value && levyOf(e.value)) {
        const l = { ...typed, ...levyOf(e.value)!, applies: "" };
        levies.push(l);
        line.value = levySaid(l);
      }
    } else if (d.action === "none") {
      if (slot) none.push({ ...typed, slot: slot.key, uses: g.uses });
      line.value = "The council has none";
    }
  }

  /* Against the pack being updated */
  const pairs = pairUp(base, rules);
  const removed = new Set<string>();
  const keptBase = new Map<string, string>();
  const carried: string[] = [];
  for (const b of base) {
    if (pairs.has(b.rule.id)) continue;
    if (!lookedFor(b, found.rules, read)) {
      carried.push(b.rule.label);
      continue;
    }
    const near = b.slot ? rules.filter((c) => c.slot === b.slot && c.uses.some((u) => b.uses.includes(u))) : [];
    const { decision: d } = add({ key: baseKey(b.rule.id), kind: "base", group: b.group, what: b.rule.label, uses: b.uses, value: ruleText(b.rule), unit: b.rule.unit, document: b.rule.instrument, clause: b.rule.clause, page: b.rule.page ?? null, note: b.rule.note ?? null, why: "base", flags: [near.length ? "In the current pack. What was read is for other uses or land, or has a condition, so it can't stand in for it" : "In the current pack, but not found in the pages read"], tested: !!(b.rule.control || b.rule.measure || b.rule.envelope), actions: ["keep", "remove"] }, false);
    if (d?.action === "remove") removed.add(b.rule.id);
    else if (d) keptBase.set(b.rule.id, who(d));
  }

  /* The pack */
  // Each reading that stands in for a pack rule, limited to that rule's uses; whatever else it covers is new.
  const standIn = new Map<string, Candidate>();
  const covered = new Map<Candidate, Set<Use>>();
  for (const [id, p] of pairs) {
    const uses = p.candidate.uses.filter((u) => p.base.uses.includes(u));
    standIn.set(id, { ...p.candidate, uses });
    covered.set(p.candidate, new Set([...(covered.get(p.candidate) ?? []), ...uses]));
  }
  const extra = rules.flatMap((c) => {
    const uses = c.uses.filter((u) => !covered.get(c)?.has(u));
    return uses.length ? [{ ...c, uses }] : [];
  });
  /** Worth knowing, never in the way (owner, 29 Dec 2026). */
  const notes: string[] = [...(i.planNotes ?? [])];
  // With areas set, a charge on no area's land would be added to every area's: it's placed by its plan, or left out and said so.
  const unlisted: string[] = [];
  if (contributionsAreas(i.areas).length)
    for (const l of levies.splice(0)) {
      const land = l.area ? [] : contributionsAreas(i.areas).filter((a) => a.contributions.includes(docOf.get(l.instrument)?.id ?? ""));
      if (l.area) levies.push(l);
      else if (land.length) levies.push(...land.map((a) => ({ ...l, area: { name: a.name, suburbs: a.suburbs, ...(a.part ? { part: true as const } : {}) } })));
      else if (!unlisted.includes(l.instrument)) unlisted.push(l.instrument);
    }
  // A plan's rates by size and place are alternatives: one row for each plan and area, never a sum.
  const sets = new Map<string, Levy[]>();
  for (const l of levies) sets.set(JSON.stringify([l.area?.name ?? null, l.instrument]), [...(sets.get(JSON.stringify([l.area?.name ?? null, l.instrument])) ?? []), l]);
  let charges = [...sets.values()].flatMap((list) => chargeOf(list, i.planFacts?.[docOf.get(list[0].instrument)?.id ?? ""]?.cap, edited));
  const dearness = (l: Levy) => l.amount ?? l.bands!.at(-1)!.percent;
  const unplaced = charges.filter((l) => !l.area);
  if (new Set(unplaced.map((l) => l.instrument)).size > 1) {
    // Nothing says which plan's land is which, so the dearest is used and said to be.
    const top = unplaced.filter((l) => unplaced.every((x) => x.amount === null) || l.amount !== null).reduce((a, b) => (dearness(b) > dearness(a) ? b : a));
    charges = [...charges.filter((l) => !unplaced.includes(l)), { ...top, reviewed: undefined, flags: ["Several plans"], applies: `${top.applies}${top.applies && !/\.$/.test(top.applies) ? ". " : " "}The dearest of the plans for the same land: ${[...new Set(unplaced.map((l) => l.instrument))].join("; ")}.`.trim() }];
    notes.push(`More than one contributions plan is in use for the same land, so the dearest is charged, unconfirmed: ${[...new Set(unplaced.map((l) => l.instrument))].join("; ")}. Set each one's suburbs in Areas to tell them apart.`);
  }
  const id = i.base?.id ?? packIdFor(i.council, area);
  const draft = assembleDraft({ rules: [...standIn.values(), ...extra], none, permissions, levies: charges, majorRoads }, { id, name: i.base?.name ?? [i.council, area].filter(Boolean).join(", "), lep: i.lep ?? "", zone: i.zone, today: i.today, hpc: i.hpc });
  let pack: RulePack;
  let changes: Change[] | null = null;
  let unchanged = 0;
  if (i.base) {
    const u = updatedPack({ base: i.base, today: i.today, pairs, draft, standIn, removed, kept: keptBase, permissionsRead: permissions.length > 0, leviesRead: charges.length > 0, roadsRead: !!majorRoads });
    pack = u.pack;
    changes = [
      ...[...pairs.values()].filter((p) => !p.same).map((p: Pair): Change => ({ kind: "changed", what: p.base.rule.label, was: ruleText(p.base.rule), now: said(p.candidate.value, p.base.rule.unit), remark: p.remark })),
      ...u.lines.map((l: ChangeLine): Change => ({ kind: "changed", ...l })),
      ...draft.rules.filter((r) => ![...standIn.values()].includes(r.from)).map((r): Change => ({ kind: "added", what: r.label, was: "", now: ruleText(r), remark: null })),
      ...base.filter((b) => removed.has(b.rule.id)).map((b): Change => ({ kind: "removed", what: b.rule.label, was: ruleText(b.rule), now: "", remark: i.decisions[baseKey(b.rule.id)]?.reason ?? null })),
      ...base.filter((b) => keptBase.has(b.rule.id)).map((b): Change => ({ kind: "kept", what: b.rule.label, was: ruleText(b.rule), now: ruleText(b.rule), remark: "Not found in the pages read" })),
      ...items.filter((x) => x.kind === "base" && x.state === "open").map((x): Change => ({ kind: "open", what: x.what, was: x.value, now: "", remark: "Not found in the pages read: keep or remove it" })),
    ];
    unchanged = [...pairs.values()].filter((p) => p.same).length;
  } else pack = { ...draft.pack, applies: { lep: i.lep ?? "", ...(area ? { localProvisions: area } : {}), zones: [i.zone] } };

  // Shown with the pack, so nobody takes a plan on its way out as settled.
  const closed = new Set(i.gapsClosed ?? []);
  const baseGaps = (i.base?.gaps ?? []).map((text) => ({ text, closed: closed.has(text) }));
  pack.gaps = [...new Set([...pack.gaps.filter((g) => !i.base || !closed.has(g)), ...(i.replacing ?? []).map((r) => `Being replaced: ${r}`)])];
  const others = otherPlans(i.plans ?? [], i.base?.otherPlans ?? []);
  pack = withOtherPlans(pack, others.kept);

  /* What stands in the way */
  // Only what would make the pack wrong (owner, 29 Dec 2026). Everything else is a note, or a question on the sites it matters to.
  const problems: string[] = [];
  // An update can also only correct a plan's land: every rule is carried over, so nothing has to be read.
  const any = reads.length > 0 || (!!i.base && !!i.plans?.some((p) => p.by === "person"));
  if (!i.lep) problems.push("Look up an address in the council, so the LEP's name is known exactly as the Planning Portal gives it.");
  const pairsOf = rules.flatMap((a, n) => rules.slice(n + 1).filter((b) => clashes(a, b) && !a.condition && !b.condition).map((b) => [a, b] as const));
  for (const [a, b] of pairsOf) problems.push(`Two answers are kept for ${slotOf(a.slot)!.label.toLowerCase()} (${said(a.value, slotOf(a.slot)!.unit)}, ${a.instrument} ${a.clause}; ${said(b.value, slotOf(b.slot)!.unit)}, ${b.instrument} ${b.clause}): reject one, or edit which uses each is for.`);
  for (const b of base.filter((x) => keptBase.has(x.rule.id) && x.slot && (x.rule.control || x.rule.measure || x.rule.envelope))) {
    const other = extra.find((c) => c.slot === b.slot && !c.condition && !c.areas && !b.rule.when?.fsrMapArea && !b.rule.when?.lotSizeMapArea && c.value.type !== "text" && (c.value.type === "from") === (b.rule.value.type === "from") && c.uses.some((u) => b.uses.includes(u)));
    if (other) problems.push(`${b.rule.label} is kept from the current pack, and ${said(other.value, slotOf(other.slot)!.unit)} was read for some of the same uses: remove one.`);
  }
  if (i.areaMethod === "clause_map" && !area) problems.push("Name the Clause Application Map area this draft is for.");
  problems.push(...(i.areaNotes ?? []));
  const plans = contributionsAreas(i.areas);
  notes.push(...areaOverlaps(i.areas));
  for (const o of others.kept.filter((x) => x.missing)) notes.push(`${o.title} isn't uploaded. Sites in ${o.suburbs.length > 6 ? `${o.suburbs.length} suburbs` : o.suburbs.join(", ")} are asked which plan applies, and stay Marginal at best until someone answers.`);
  for (const p of (i.plans ?? []).filter((x) => x.role === "other" && !x.suburbs.length)) notes.push(`${p.title}: which suburbs it's for isn't known, so no site is asked about it. List them in Areas.`);
  for (const a of plans) {
    if (!i.addresses.some((t) => areasIn([a], t.suburb).length)) notes.push(`No test address in ${a.name} (contributions). Optional.`);
  }
  for (const p of (i.plans ?? []).filter((x) => x.role === "used" && x.documentId && reads.some((r) => r.document_id === x.documentId))) {
    const placed = levies.some((l) => docOf.get(l.instrument)?.id === p.documentId);
    if (!placed && !unlisted.includes(p.title)) notes.push(`${p.title}: no contribution was found in the pages read, so it adds nothing to these rules.`);
  }
  for (const t of unlisted) notes.push(`${t} doesn't say which land it's for, so its contribution isn't in these rules. Set its area in Areas to add it.`);
  const inZone = i.addresses.filter((a) => a.lep !== null && a.lep === i.lep);
  if (i.lep && !inZone.some((a) => !area || a.localProvisions === area)) problems.push(area ? `Look up at least one address in ${area}.` : "Look up at least one address in this council.");
  for (const [map, label, has] of [["fsr", "FSR Map", (a: TestAddress) => a.fsr], ["lot_size", "Lot Size Map", (a: TestAddress) => a.lotSize]] as const) {
    const wanted = [...new Set(rules.flatMap((c) => (c.areas?.map === map ? c.areas.names : [])))];
    const unseen = wanted.filter((n) => !inZone.some((a) => has(a).some((x) => x.toLowerCase() === n.toLowerCase())));
    if (unseen.length) notes.push(`No test address in ${unseen.join(", ")} (${label}). Optional: one address in the council is enough.`);
  }
  if (any && i.lep) problems.push(...packIssues(pack, [...new Set([...i.packIds, pack.id])]).map((m) => `The pack isn't valid: ${m.replace(`${pack.id}: `, "")}`));

  const at = (state: ItemState) => items.filter((x) => x.state === state);
  const open = at("open").filter((x) => x.kind !== "base");
  // An exception on a rule sites are tested on, or on permissibility. Anything else open is published as VERIFY, or as a gap.
  const blocking = at("open").filter((x) => x.kind === "permission" || (x.kind === "gap" && x.group === "Permissibility") || (x.kind === "rule" && x.tested) || (x.kind === "base" && x.tested)).length;
  const waiting = at("open").length - blocking;
  if (waiting) notes.push(`${waiting} open ${waiting === 1 ? "exception isn't" : "exceptions aren't"} tested on sites. ${waiting === 1 ? "It's" : "They're"} published as unconfirmed, or as a gap, until reviewed.`);
  const counts = { byChecks: at("auto").length, byYou: at("reviewed").filter((x) => !["gap", "dismiss", "none"].includes(x.decision!.action) || x.kind !== "gap").length, leftOut: at("left_out").length, openTested: open.filter((x) => x.tested).length, openInfo: open.filter((x) => !x.tested).length, baseOpen: at("open").length - open.length, blocking };
  return { items, changes, unchanged, carried, pack: any ? pack : null, problems, notes, others, baseGaps, counts, ready: any && !blocking && !problems.length && pack.rules.length > 0 };
}

/** "Northern Beaches", "Area 2" → "NORTHERN-BEACHES-AREA-2". */
export function packIdFor(council: string, area: string | null): string {
  const s = [council.replace(/\b(city|council|municipal|shire|of|the)\b/gi, " "), area ?? ""].join(" ").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^[^A-Z]+|-+$/g, "").slice(0, 40);
  return s.length >= 2 ? s : "COUNCIL";
}

/** "12 confirmed (10 by the checks, 2 reviewed by you), 3 exceptions open". */
export function readyLine(w: Pick<Worked, "counts" | "problems" | "ready" | "pack">): string {
  const c = w.counts;
  if (!w.pack) return "Nothing read yet.";
  const open = c.openTested + c.openInfo + c.baseOpen;
  return `${c.byChecks + c.byYou} rules confirmed (${c.byChecks} by the checks, ${c.byYou} reviewed by a person), ${open === 1 ? "1 exception" : `${open} exceptions`} open${w.problems.length ? `, ${w.problems.length} other ${w.problems.length === 1 ? "thing" : "things"} to do` : ""}.`;
}

/* ------------------------------------------------------------------ */
/* Decisions                                                            */
/* ------------------------------------------------------------------ */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
export const STALE_ITEM = "This has changed since the page was loaded. Reload and look again.";

/** What the browser sent, checked against the item as it stands now. */
export function parseDecision(raw: unknown, item: Item, documents: readonly DraftDocument[], who: { by: string; at: string }): { ok: true; decision: Decision } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error });
  if (!isObj(raw) || !item.actions.includes(raw.action as Action)) return no(STALE_ITEM);
  const action = raw.action as Action;
  const reason = typeof raw.reason === "string" ? stripContacts(raw.reason, 300) : "";
  if (action === "dismiss" && reason.length < 3) return no("Say why it's a false alarm.");
  if (action === "remove" && reason.length < 3) return no("Say why it comes out of the current pack.");
  if (action === "reject" && item.replaces && reason.length < 3) return no(`This replaces "${item.replaces}" in the current pack, so say why you're leaving it out.`);
  let edit: Edit | null = null;
  if (action === "edit" || action === "enter") {
    const e = isObj(raw.edit) ? raw.edit : {};
    const clause = typeof e.clause === "string" ? stripContacts(e.clause, 100) : "";
    if (!clause) return no("Give the clause or section it's from.");
    edit = { clause };
    if (item.group === "Permissibility") {
      if (e.permission !== "Permitted" && e.permission !== "Prohibited") return no("Choose Permitted or Prohibited.");
      edit.permission = e.permission;
    } else {
      const value = readValue(e.value);
      if (!value) return no("The value isn't complete. Steps go from smallest to largest, and the last has no limit.");
      if (item.group === "Contributions") {
        if (!levyOf(value)) return no("Give a percentage for each step, up to 100, or an amount for each additional dwelling.");
      } else {
        const uses = USES.filter((u) => Array.isArray(e.uses) && e.uses.includes(u));
        if (!uses.length) return no("Choose what it applies to.");
        edit.uses = uses;
        edit.condition = (typeof e.condition === "string" ? stripContacts(e.condition, 160) : "") || null;
      }
      edit.value = value;
    }
    if (action === "enter") {
      const doc = documents.find((d) => d.id === e.documentId);
      if (!doc) return no("Choose the document it's in.");
      const page = e.page === null || e.page === undefined || e.page === "" ? null : Number(e.page);
      if (page !== null && !(Number.isInteger(page) && page >= 1 && page <= (doc.page_count ?? 5000))) return no(`Pages: this file has pages 1 to ${doc.page_count ?? "?"}.`);
      Object.assign(edit, { documentId: doc.id, page });
    }
  }
  return { ok: true, decision: { action, reason: reason || null, edit, flags: item.flags, by: who.by, at: who.at } };
}

/** Which pages of a document each read covered, for its row. */
export const readPages = (reads: readonly DraftRead[], documentId: string): string => pagesText([...new Set(inForce(reads).filter((r) => r.document_id === documentId).flatMap((r) => r.pages))].sort((a, b) => a - b));
