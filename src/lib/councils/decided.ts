/**
 * What the app decides about areas (Package D5c), from the documents, with
 * its evidence: whether the rules differ by area, and which contributions
 * plan covers which suburbs. Worked out on read, never stored. A person only
 * corrects it. Pure, tested.
 *
 * A doubt about the rules' areas holds the draft until a person says the answer
 * is right. One about contributions never does (owner, 29 Dec 2026): the app
 * decides, says so on the page, and a site it matters to is asked instead.
 */
import { AREA_LABELS, contributionsAreas, ruleAreas, type Area, type AreaMethod, type ContributionsArea } from "./areas.ts";
import type { DraftDocument, DraftRead, TestAddress } from "./draft.ts";
import type { FinderResult } from "./finder.ts";
import { samePlan, type DocumentFound } from "./identify.ts";
import { readSettled, type SettledPlan } from "./other-plans.ts";
import { decidePlans, suburbKey, type PlanLine } from "./plans.ts";
import type { DocType } from "./slots.ts";
import type { PlanLand } from "./validate.ts";

/** Kept with the draft: which answers a person has given, and the council's suburbs. */
export type Decided = { rules?: "person"; contributions?: "person"; suburbs?: CouncilSuburbs | null; /** What a person said about a contributions plan, over the app's own answer (D5d). */ otherPlans?: SettledPlan[]; /** The current pack's gaps a person says are answered now (D5d). */ gapsClosed?: string[] };
/** From the NSW boundaries. `near`: suburbs beside it, whose centre is outside. */
export type CouncilSuburbs = { inside: string[]; near: string[] };

export type Evidence = { text: string; document: string | null; page: number | null };
export type Missing = { title: string; why: string; url: string | null; /** As another plan describes it. */ land?: string | null };
export type AreaAnswer = {
  by: "app" | "person" | "pack";
  /** Nothing has been read that could say. */
  waiting: boolean;
  answer: string;
  evidence: Evidence[];
  doubts: string[];
};
export type AreaDecisions = {
  method: AreaMethod;
  /** Rule areas, then contributions areas: what the rest of the draft uses. */
  areas: Area[];
  rules: AreaAnswer;
  contributions: AreaAnswer & { missing: Missing[]; /** Every plan, uploaded or expected, and what it is to two dwellings. */ plans: PlanLine[] };
};
export type DecideInput = {
  council: string;
  isUpdate: boolean;
  method: AreaMethod;
  areas: readonly Area[];
  decided: Decided;
  addresses: readonly TestAddress[];
  documents: readonly (DraftDocument & { found: DocumentFound; url?: string | null })[];
  /** Those in force. */
  reads: readonly DraftRead[];
  finder: FinderResult | null;
};

const lower = (s: string) => s.trim().toLowerCase();
const uniq = (l: readonly string[]): string[] => [...new Map(l.map((x) => [lower(x), x.trim()])).values()];
/** "the former City of Somewhere" and "Somewhere Council" are one place. */
const placeKey = (s: string) => lower(s).replace(/\b(?:the|former|formerly|city|council|municipality|shire|of|lga|local government area|land|lands|lep|\d{4})\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const and = (l: readonly string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : (l[0] ?? ""));

function decideRules(i: DecideInput): { method: AreaMethod; areas: Area[] } & AreaAnswer {
  const stored = ruleAreas(i.areas);
  const title = new Map(i.documents.map((d) => [d.id, d.title]));
  const types = new Set(i.reads.flatMap((r) => i.documents.find((d) => d.id === r.document_id)?.type ?? []));
  const evidence: Evidence[] = [];
  const named = { clause: [] as string[], maps: [] as string[], other: [] as string[] };
  for (const r of i.reads)
    for (const c of r.output?.rules ?? []) {
      if (!c.areas) continue;
      named[c.areas.map === "clause" ? "clause" : c.areas.map === "other" ? "other" : "maps"].push(...c.areas.names);
      if (evidence.length < 8) evidence.push({ text: `${c.clause}: only in ${and(c.areas.names)}`, document: title.get(r.document_id) ?? null, page: c.quotes[0]?.page ?? null });
    }
  const places = i.documents.filter((d) => d.found.place);
  for (const d of places) evidence.push({ text: `The cover says "${d.found.place!.text}"`, document: d.title, page: d.found.place!.page });
  const onMap = uniq(i.addresses.flatMap((a) => (a.localProvisions ? [a.localProvisions] : [])));
  for (const a of i.addresses) if (a.localProvisions) evidence.push({ text: `${a.address} is in ${a.localProvisions} on the Clause Application Map`, document: null, page: null });

  if (i.isUpdate) return { method: i.method, areas: stored, by: "pack", waiting: false, answer: stored[0] ? `This update is for ${stored[0].name} only, as in the current pack.` : `${AREA_LABELS[i.method]}, as in the current pack.`, evidence, doubts: [] };
  // Choices saved before the app decided (or by a person since) stand.
  if (i.decided.rules === "person" || i.method !== "none") return { method: i.method, areas: stored, by: "person", waiting: false, answer: `${AREA_LABELS[i.method]}${stored.length ? `: ${and(stored.map((a) => a.name))}` : ""}.`, evidence, doubts: [] };

  const doubts: string[] = [];
  const read = types.has("lep") || types.has("dcp") || types.has("spec");
  if (!read && !places.length) return { method: "none", areas: [], by: "app", waiting: true, answer: "Not known until the LEP and DCP are read.", evidence, doubts };
  const clause = uniq(named.clause);
  if (clause.length) {
    const mine = onMap.filter((a) => clause.some((c) => lower(c) === lower(a)));
    if (mine.length !== 1) doubts.push(`The LEP has different rules for ${and(clause)}, and a draft is for one of them. Look up an address in the one you want, or choose it here.`);
    return { method: "clause_map", areas: mine.length === 1 ? [{ name: mine[0] }] : [], by: "app", waiting: false, answer: `Yes, by area on the LEP's Clause Application Map${mine.length === 1 ? `. This draft is for ${mine[0]}` : ""}.`, evidence, doubts };
  }
  if (places.length) {
    doubts.push(`${and(places.map((d) => d.title))} ${places.length > 1 ? "are" : "is"} for ${and(uniq(places.map((d) => d.found.place!.text)))} only. Say how this draft's area is set, or that the rules are the same everywhere.`);
    return { method: "none", areas: [], by: "app", waiting: false, answer: "Yes: at least one document is for a former council area only.", evidence, doubts };
  }
  const maps = uniq(named.maps);
  const other = uniq(named.other);
  const local = other.length ? ` Controls only for ${and(other.slice(0, 6))}${other.length > 6 ? ` and ${other.length - 6} more places` : ""} are kept for information and never test a site.` : "";
  if (maps.length) return { method: "lep_maps", areas: [], by: "app", waiting: false, answer: `Yes, by area on the FSR Map or Lot Size Map: ${and(maps)}.${local}`, evidence, doubts };
  const missing = [...(types.has("lep") ? [] : ["The LEP"]), ...(types.has("dcp") ? [] : ["The DCP"])];
  if (missing.length) evidence.push({ text: `${missing.join(" and ")} ${missing.length > 1 ? "haven't" : "hasn't"} been read, so this rests on the rest`, document: null, page: null });
  if (!other.length) evidence.push({ text: `None of the ${i.reads.reduce((n, r) => n + (r.output?.rules.length ?? 0), 0)} rules read is limited to an area`, document: null, page: null });
  return { method: "none", areas: [], by: "app", waiting: false, answer: `No: one set of rules for the whole council.${local}`, evidence, doubts };
}

/** The plans expected but not uploaded: found by the search, or named by a plan that was read. */
function missingPlans(i: DecideInput, docs: DecideInput["documents"]): Missing[] {
  const missing: Missing[] = [];
  const have = (t: string) => docs.some((d) => samePlan(d.title, t));
  for (const f of i.finder?.documents.filter((x) => x.need === "contributions") ?? []) if (!have(f.title) && !docs.some((d) => d.url && d.url === f.url)) missing.push({ title: f.title, why: [f.note?.replace(/[\s.]+$/, ""), "Found by the search"].filter(Boolean).join(". "), url: f.url ?? f.sourceUrl });
  for (const d of docs)
    for (const o of i.reads.filter((r) => r.document_id === d.id).flatMap((r) => r.output?.land?.otherPlans ?? []))
      if (!have(o.title) && !missing.some((m) => samePlan(m.title, o.title))) missing.push({ title: o.title, why: `${o.land ? `For ${o.land}. ` : ""}${d.title} says it applies instead`, url: null, land: o.land });
  return missing;
}

function decideContributions(i: DecideInput): { areas: ContributionsArea[] } & AreaDecisions["contributions"] {
  const uploaded = i.documents.filter((d) => d.type === "contributions");
  const known = i.decided.suburbs ?? null;
  const official = known ? new Map([...known.inside, ...known.near].map((s) => [suburbKey(s), s])) : null;
  const spelt = (s: string) => official?.get(suburbKey(s)) ?? s;
  const council = placeKey(i.council.split(/[,(]/)[0]);
  const isWhole = (l: PlanLand) => l.whole || (!!l.name && placeKey(l.name) === council);
  const missing = missingPlans(i, uploaded);
  const plans = decidePlans({ council: i.council, documents: i.documents, reads: i.reads, missing, settled: readSettled(i.decided.otherPlans), suburbs: known, isWhole });
  // Only the plans in use have an area; the rest are listed with why.
  const docs = uploaded.filter((d) => plans.some((p) => p.documentId === d.id && p.role === "used"));

  const evidence: Evidence[] = [];
  const doubts: string[] = [];
  const groups = new Map<string, { name: string; docs: string[]; suburbs: string[]; partly: string[] }>();
  const whole: DraftDocument[] = [];
  let answered = 0;
  for (const d of docs) {
    const reads = i.reads.filter((r) => r.document_id === d.id);
    const own = () => d.found.land && evidence.push({ text: `"${d.found.land.text}"`, document: d.title, page: d.found.land.page });
    if (!reads.length) {
      own();
      continue;
    }
    answered += 1;
    const land = reads.flatMap((r) => r.output?.land ?? []).find((l) => l.whole || l.name);
    if (!land) {
      own();
      // With one plan there's nothing to tell apart.
      if (docs.length > 1) doubts.push(`${d.title} doesn't say clearly which land it's for.`);
      whole.push(d);
      continue;
    }
    const q = land.quotes[0];
    evidence.push({ text: q ? `"${q.quote}"` : (land.name ?? "The whole council"), document: d.title, page: q?.page ?? null });
    // One plan for the whole council leaves nothing to tell apart.
    if (land.flags.length && !(land.whole && docs.length === 1)) doubts.push(`${d.title}, the land it's for: ${land.flags.join(". ")}.`);
    if (isWhole(land)) {
      whole.push(d);
      continue;
    }
    const key = placeKey(land.name!) || lower(land.name!);
    const g = groups.get(key) ?? { name: land.name!.replace(/^the /i, "").slice(0, 60).trim(), docs: [], suburbs: [], partly: [] };
    const strange = official ? land.suburbs.filter((s) => !official.has(suburbKey(s))) : [];
    if (strange.length) doubts.push(`${d.title}: ${and(strange)} ${strange.length > 1 ? "aren't suburbs" : "isn't a suburb"} in or beside this council, so left out.`);
    const kept = land.suburbs.filter((s) => !strange.includes(s)).map(spelt);
    const map = land.unread.filter((s) => !strange.includes(s));
    if (map.length) doubts.push(`${d.title}: ${and(map)} ${map.length > 1 ? "were" : "was"} read from a map or picture. Check against the plan.`);
    g.docs.push(d.id);
    g.suburbs = uniq([...g.suburbs, ...kept]);
    // Land another plan has, by its own entry in the list, is already asked about there.
    g.partly = uniq([...g.partly, ...land.partly.filter((s) => !strange.includes(s)).map(spelt)]).filter((s) => !plans.some((p) => p.role === "other" && p.suburbs.some((x) => suburbKey(x) === suburbKey(s))));
    groups.set(key, g);
  }

  /** Suburbs no plan's reading listed go to the plan that names them most in its text. */
  const place = (areas: ContributionsArea[], left: readonly string[]): string[] =>
    left.filter((s) => {
      const times = (id: string) => i.documents.find((d) => d.id === id)?.found.plan?.suburbs[s] ?? 0;
      const best = areas.filter((a) => !a.part).map((a) => ({ a, n: Math.max(0, ...a.contributions.map(times)) })).sort((x, y) => y.n - x.n);
      if (!best[0]?.n || best[0].n === best[1]?.n) return true;
      best[0].a.suburbs = [...best[0].a.suburbs, s];
      evidence.push({ text: `${s} is named ${best[0].n === 1 ? "once" : `${best[0].n} times`} in its text, so it's in ${best[0].a.name}`, document: docs.find((d) => d.id === best[0].a.contributions[0])?.title ?? null, page: null });
      return false;
    });
  /** Two plans in use on one area's land are alternatives, so each has an area and a site there is asked. */
  const apart = (areas: readonly ContributionsArea[]): ContributionsArea[] =>
    areas.flatMap((a) => {
      const charging = a.contributions.filter((id) => i.reads.some((r) => r.document_id === id && r.output?.levies.length));
      if (charging.length < 2) return [a];
      const names = charging.map((id) => docs.find((d) => d.id === id)!.title.slice(0, 60).trim());
      return charging.map((id, n) => ({ name: names.indexOf(names[n]) === n ? names[n] : `${names[n].slice(0, 56)} (${n + 1})`, suburbs: a.suburbs, contributions: [id], part: true }));
    });
  const inUse = new Set(docs.map((d) => d.id));

  const stored = contributionsAreas(i.areas);
  if (i.decided.contributions === "person" || stored.length) {
    // A plan that was deleted, or doesn't apply, leaves its area; an area left with none gives its suburbs to the plans that name them.
    const areas = stored.map((a) => ({ ...a, name: a.name.trim(), contributions: a.contributions.filter((c) => inUse.has(c)) }));
    const kept = areas.filter((a, n) => a.contributions.length || !stored[n].contributions.length);
    const covered = new Set(kept.flatMap((a) => a.suburbs.map(suburbKey)));
    const orphans = uniq(areas.filter((a) => !kept.includes(a)).flatMap((a) => a.suburbs)).filter((s) => !covered.has(suburbKey(s)));
    // In use since the areas were saved: its own reading says where.
    for (const g of groups.values()) for (const id of g.docs) if (!kept.some((a) => a.contributions.includes(id)) && (kept.length || groups.size > 1) && g.suburbs.length) kept.push({ name: g.name, suburbs: g.suburbs, contributions: [id], part: true });
    for (const d of whole) if (kept.length && known && !kept.some((a) => a.contributions.includes(d.id))) kept.push({ name: d.title.slice(0, 60).trim(), suburbs: [...known.inside], contributions: [d.id], part: true });
    const nowhere = place(kept, orphans);
    if (nowhere.length) doubts.push(`No plan in use names ${and(nowhere)}.`);
    const empty = kept.filter((a) => !a.contributions.length);
    if (empty.length) doubts.push(`Choose the contributions plan for ${and(empty.map((a) => a.name))}.`);
    const final = apart(kept.filter((a) => a.contributions.length));
    return { areas: final, by: "person", waiting: false, answer: final.length ? `${final.length} area${final.length === 1 ? "" : "s"}: ${and(final.map((a) => a.name))}.` : "One set of contributions for the whole council.", evidence, doubts: doubts.filter((d) => /^(?:No plan in use|Choose the)/.test(d)), missing, plans };
  }
  if (!answered) return { areas: [], by: "app", waiting: true, answer: uploaded.length ? "Not known until the contributions plans are read." : "No contributions plan uploaded yet.", evidence, doubts: [], missing, plans };
  if (!groups.size) {
    const all = known?.inside ?? [];
    const several = all.length ? apart([{ name: i.council, suburbs: [...all], contributions: whole.map((d) => d.id) }]) : [];
    if (several.length > 1) return { areas: several, by: "app", waiting: false, answer: `${several.length} plans for the whole council: a site is asked which applies.`, evidence, doubts, missing, plans };
    return { areas: [], by: "app", waiting: false, answer: "One set of contributions for the whole council.", evidence, doubts, missing, plans };
  }

  const list = [...groups.values()];
  const areas: ContributionsArea[] = list.map((g) => ({ name: g.name, suburbs: g.suburbs, contributions: g.docs, ...(g.suburbs.length && g.partly.length * 2 >= g.suburbs.length ? { part: true } : {}) }));
  // A precinct inside a former council's land: the smaller one covers part of those suburbs.
  for (const [n, a] of areas.entries())
    for (const b of areas.slice(n + 1)) {
      const both = a.suburbs.filter((s) => b.suburbs.some((x) => suburbKey(x) === suburbKey(s)));
      if (!both.length || a.part || b.part) continue;
      const small = a.suburbs.length <= b.suburbs.length ? a : b;
      small.part = true;
      doubts.push(`${and(both)} ${both.length > 1 ? "are" : "is"} in both ${a.name} and ${b.name}. ${small.name} is taken as covering part of ${both.length > 1 ? "them" : "it"}.`);
    }
  for (const [n, g] of list.entries()) if (g.partly.length && !areas[n].part) doubts.push(`${g.name} covers only part of ${and(g.partly)}.`);
  const covered = new Set(areas.flatMap((a) => a.suburbs.map(suburbKey)));
  const uncovered = (known?.inside ?? []).filter((s) => !covered.has(suburbKey(s)));
  const empty = areas.filter((a) => !a.suburbs.length);
  const left = whole.length ? uncovered : place(areas, uncovered);
  if (whole.length) {
    if (left.length) areas.push({ name: `Rest of ${i.council.split(",")[0]}`.slice(0, 60), suburbs: left, contributions: whole.map((d) => d.id) });
    doubts.push(`${and(whole.map((d) => d.title))} ${whole.length > 1 ? "cover" : "covers"} the whole council. Check whether ${whole.length > 1 ? "they apply" : "it applies"} in ${and(list.map((g) => g.name))} too.`);
  } else if (empty.length === 1 && !empty[0].suburbs.length && left.length) {
    empty[0].suburbs = left;
    doubts.push(`The plan for ${empty[0].name} doesn't name its suburbs. These are the ones no other plan covers.`);
  } else if (left.length) doubts.push(`No plan read covers ${and(left)}.`);
  for (const a of areas.filter((x) => !x.suburbs.length)) doubts.push(`List the suburbs in ${a.name}: its plan's pages don't name them.`);
  if (!known) doubts.push("The council's own suburb list couldn't be read, so these aren't checked against it.");
  const final = apart(areas);
  return { areas: final, by: "app", waiting: false, answer: `${final.length} area${final.length === 1 ? "" : "s"}: ${and(final.map((a) => a.name))}.`, evidence, doubts, missing, plans };
}

export function decideAreas(i: DecideInput): AreaDecisions {
  const { method, areas: ruled, ...rules } = decideRules(i);
  const { areas: levied, ...contributions } = decideContributions(i);
  return { method, areas: [...ruled, ...levied], rules, contributions };
}

/** What a person still has to say about the areas the rules are tested by, for "Still to do". */
export const areaProblems = (d: AreaDecisions): string[] => (d.rules.doubts.length ? ["Areas, rules: check the app's answer, then save it or say it's right."] : []);

/** Kinds of document the draft has none of, with the search's link where it found one. */
export function missingTypes(documents: readonly Pick<DraftDocument, "type">[], finder: FinderResult | null): Missing[] {
  return (["lep", "dcp", "contributions"] as const satisfies readonly DocType[]).filter((t) => !documents.some((d) => d.type === t)).map((t) => {
    const f = finder?.documents.find((x) => x.need === t) ?? null;
    return { title: f?.title ?? { lep: "The LEP", dcp: "The DCP", contributions: "A contributions plan" }[t], why: "Not uploaded", url: f?.url ?? f?.sourceUrl ?? null };
  });
}
