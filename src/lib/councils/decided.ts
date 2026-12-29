/**
 * What the app decides about areas (Package D5c), from the documents, with
 * its evidence: whether the rules differ by area, and which contributions
 * plan covers which suburbs. Worked out on read, never stored. A person only
 * corrects it. Pure, tested.
 *
 * Any doubt is listed and holds the draft until a person says the answer is
 * right: nothing uncertain passes by itself.
 */
import { AREA_LABELS, contributionsAreas, ruleAreas, type Area, type AreaMethod, type ContributionsArea } from "./areas.ts";
import type { DraftDocument, DraftRead, TestAddress } from "./draft.ts";
import type { FinderResult } from "./finder.ts";
import { samePlan, type DocumentFound } from "./identify.ts";
import type { SettledPlan } from "./other-plans.ts";
import type { DocType } from "./slots.ts";

/** Kept with the draft: which answers a person has given, and the council's suburbs. */
export type Decided = { rules?: "person"; contributions?: "person"; suburbs?: CouncilSuburbs | null; /** Plans needed but not uploaded, as a person settled them (D5d). */ otherPlans?: SettledPlan[]; /** The current pack's gaps a person says are answered now (D5d). */ gapsClosed?: string[] };
/** From the NSW boundaries. `near`: suburbs beside it, whose centre is outside. */
export type CouncilSuburbs = { inside: string[]; near: string[] };

export type Evidence = { text: string; document: string | null; page: number | null };
export type Missing = { title: string; why: string; url: string | null };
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
  contributions: AreaAnswer & { missing: Missing[] };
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

function decideContributions(i: DecideInput): { areas: ContributionsArea[] } & AreaDecisions["contributions"] {
  const docs = i.documents.filter((d) => d.type === "contributions");
  const evidence: Evidence[] = [];
  const doubts: string[] = [];
  const known = i.decided.suburbs ?? null;
  const official = known ? new Map([...known.inside, ...known.near].map((s) => [lower(s), s])) : null;
  const groups = new Map<string, { name: string; docs: string[]; suburbs: string[]; partly: string[] }>();
  const whole: DraftDocument[] = [];
  const others: { title: string; land: string | null; from: string }[] = [];
  let answered = 0;
  for (const d of docs) {
    const lands = i.reads.filter((r) => r.document_id === d.id).flatMap((r) => r.output?.land ?? []);
    if (!i.reads.some((r) => r.document_id === d.id)) {
      if (d.found.land) evidence.push({ text: `"${d.found.land.text}"`, document: d.title, page: d.found.land.page });
      continue;
    }
    answered += 1;
    others.push(...lands.flatMap((l) => l.otherPlans.map((o) => ({ ...o, from: d.title }))));
    const land = lands.find((l) => l.whole || l.name);
    if (!land) {
      if (d.found.land) evidence.push({ text: `"${d.found.land.text}"`, document: d.title, page: d.found.land.page });
      // With one plan there's nothing to tell apart.
      if (docs.length > 1) doubts.push(`${d.title} doesn't say clearly which land it's for.`);
      whole.push(d);
      continue;
    }
    const q = land.quotes[0];
    evidence.push({ text: q ? `"${q.quote}"` : (land.name ?? "The whole council"), document: d.title, page: q?.page ?? null });
    // One plan for the whole council leaves nothing to tell apart.
    if (land.flags.length && !(land.whole && docs.length === 1)) doubts.push(`${d.title}, the land it's for: ${land.flags.join(". ")}.`);
    if (land.whole || (land.name && placeKey(land.name) === placeKey(i.council.split(/[,(]/)[0]))) {
      whole.push(d);
      continue;
    }
    const key = placeKey(land.name!) || lower(land.name!);
    const g = groups.get(key) ?? { name: land.name!.replace(/^the /i, "").slice(0, 60), docs: [], suburbs: [], partly: [] };
    const strange = official ? land.suburbs.filter((s) => !official.has(lower(s))) : [];
    if (strange.length) doubts.push(`${d.title}: ${and(strange)} ${strange.length > 1 ? "aren't suburbs" : "isn't a suburb"} in or beside this council, so left out.`);
    const kept = land.suburbs.filter((s) => !strange.includes(s)).map((s) => official?.get(lower(s)) ?? s);
    const map = land.unread.filter((s) => !strange.includes(s));
    if (map.length) doubts.push(`${d.title}: ${and(map)} ${map.length > 1 ? "were" : "was"} read from a map or picture. Check against the plan.`);
    g.docs.push(d.id);
    g.suburbs = uniq([...g.suburbs, ...kept]);
    g.partly = uniq([...g.partly, ...land.partly.filter((s) => !strange.includes(s))]);
    groups.set(key, g);
  }

  const missing: Missing[] = [];
  const have = (t: string) => docs.some((d) => samePlan(d.title, t));
  for (const f of i.finder?.documents.filter((x) => x.need === "contributions") ?? []) if (!have(f.title) && !docs.some((d) => d.url && d.url === f.url)) missing.push({ title: f.title, why: [f.note, "found by the search"].filter(Boolean).join(" · "), url: f.url ?? f.sourceUrl });
  for (const o of others) if (!have(o.title) && !missing.some((m) => samePlan(m.title, o.title))) missing.push({ title: o.title, why: `${o.land ? `For ${o.land}. ` : ""}${o.from} says it applies instead`, url: null });

  const stored = contributionsAreas(i.areas);
  if (i.decided.contributions === "person" || stored.length) return { areas: stored, by: "person", waiting: false, answer: stored.length ? `${stored.length} areas: ${and(stored.map((a) => a.name))}.` : "One set of contributions for the whole council.", evidence, doubts: [], missing };
  if (!answered) return { areas: [], by: "app", waiting: true, answer: docs.length ? "Not known until the contributions plans are read." : "No contributions plan uploaded yet.", evidence, doubts: [], missing };
  if (!groups.size) return { areas: [], by: "app", waiting: false, answer: "One set of contributions for the whole council.", evidence, doubts, missing };

  const list = [...groups.values()];
  const areas: ContributionsArea[] = list.map((g) => ({ name: g.name, suburbs: g.suburbs, contributions: g.docs, ...(g.suburbs.length && g.partly.length * 2 >= g.suburbs.length ? { part: true } : {}) }));
  // A precinct inside a former council's land: the smaller one covers part of those suburbs.
  for (const [n, a] of areas.entries())
    for (const b of areas.slice(n + 1)) {
      const both = a.suburbs.filter((s) => b.suburbs.some((x) => lower(x) === lower(s)));
      if (!both.length || a.part || b.part) continue;
      const small = a.suburbs.length <= b.suburbs.length ? a : b;
      small.part = true;
      doubts.push(`${and(both)} ${both.length > 1 ? "are" : "is"} in both ${a.name} and ${b.name}. ${small.name} is taken as covering part of ${both.length > 1 ? "them" : "it"}.`);
    }
  for (const [n, g] of list.entries()) if (g.partly.length && !areas[n].part) doubts.push(`${g.name} covers only part of ${and(g.partly)}.`);
  const covered = new Set(areas.flatMap((a) => a.suburbs.map(lower)));
  const left = (known?.inside ?? []).filter((s) => !covered.has(lower(s)));
  const empty = areas.filter((a) => !a.suburbs.length);
  if (whole.length) {
    if (left.length) areas.push({ name: `Rest of ${i.council.split(",")[0]}`.slice(0, 60), suburbs: left, contributions: whole.map((d) => d.id) });
    doubts.push(`${and(whole.map((d) => d.title))} ${whole.length > 1 ? "cover" : "covers"} the whole council. Check whether ${whole.length > 1 ? "they apply" : "it applies"} in ${and(list.map((g) => g.name))} too.`);
  } else if (empty.length === 1 && left.length) {
    empty[0].suburbs = left;
    doubts.push(`The plan for ${empty[0].name} doesn't name its suburbs. These are the ones no other plan covers.`);
  } else if (left.length) doubts.push(`No plan read covers ${and(left)}.`);
  const none = areas.filter((a) => !a.suburbs.length);
  for (const a of none) doubts.push(`List the suburbs in ${a.name}: its plan's pages don't name them.`);
  if (!known) doubts.push("The council's own suburb list couldn't be read, so these aren't checked against it.");
  return { areas, by: "app", waiting: false, answer: `${areas.length} area${areas.length === 1 ? "" : "s"}: ${and(areas.map((a) => a.name))}.`, evidence, doubts, missing };
}

export function decideAreas(i: DecideInput): AreaDecisions {
  const { method, areas: ruled, ...rules } = decideRules(i);
  const { areas: levied, ...contributions } = decideContributions(i);
  return { method, areas: [...ruled, ...levied], rules, contributions };
}

/** What a person still has to say about the areas, for "Still to do". */
export const areaProblems = (d: AreaDecisions): string[] => [
  ...(d.rules.doubts.length ? ["Areas, rules: check the app's answer, then save it or say it's right."] : []),
  ...(d.contributions.doubts.length ? ["Areas, contributions: check the app's answer, then save it or say it's right."] : []),
];

/** Kinds of document the draft has none of, with the search's link where it found one. */
export function missingTypes(documents: readonly Pick<DraftDocument, "type">[], finder: FinderResult | null): Missing[] {
  return (["lep", "dcp", "contributions"] as const satisfies readonly DocType[]).filter((t) => !documents.some((d) => d.type === t)).map((t) => {
    const f = finder?.documents.find((x) => x.need === t) ?? null;
    return { title: f?.title ?? { lep: "The LEP", dcp: "The DCP", contributions: "A contributions plan" }[t], why: "Not uploaded", url: f?.url ?? f?.sourceUrl ?? null };
  });
}
