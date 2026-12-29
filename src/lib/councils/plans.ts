/**
 * What each contributions plan is to a pair of dwellings: used, not
 * applicable, or another plan for part of the council. Decided from the
 * plans' own words, with the reason and the quote; a person can override it.
 * Pure, tested.
 *
 *   a register of what was paid             not a plan
 *   another uploaded plan says it           not applicable
 *   supersedes it
 *   a s7.12 (s94A) levy where a s7.11       not applicable: a consent can't
 *   (s94) plan covers the same land         charge both, and s7.11 is charged
 *                                           for each new dwelling
 *   a precinct inside a wider plan's land   another plan, not in the pack, for
 *                                           part of its suburbs
 *   expected but not uploaded               another plan, `missing`: a site
 *                                           there is asked, never the draft
 *   anything else                           used
 */
import type { Evidence, Missing } from "./decided.ts";
import type { DraftDocument, DraftRead } from "./draft.ts";
import { flat, placeWords, planSection, samePlan, type DocumentFound, type Said } from "./identify.ts";
import type { SettledPlan } from "./other-plans.ts";
import type { PageTexts } from "./text.ts";
import type { Levy, PlanLand } from "./validate.ts";

/** Read from a plan's text (free), kept with the document. */
export type PlanFacts = {
  /** How it was read: FACTS_VERSION, and how many suburbs were looked for. */
  v: number;
  of: number;
  /** The council's suburbs it names, and how often. */
  suburbs: Record<string, number>;
  /** Its own words that it supersedes another plan. */
  replaces: Said[];
  /** That a s7.11 condition and a s7.12 one can't be on the same consent. */
  notBoth: Said | null;
  /** That it's charged for new dwellings. */
  dwellings: Said | null;
  /** The most it charges for a dwelling. */
  cap: (Said & { amount: number }) | null;
  /** It lists what applicants paid, so it isn't a plan. */
  register: Said | null;
};

export type PlanRole = "used" | "not_applicable" | "other";
export type PlanLine = {
  documentId: string | null;
  title: string;
  role: PlanRole;
  by: "app" | "person";
  why: string;
  evidence: Evidence[];
  /** Expected, but not uploaded. */
  missing: boolean;
  /** For another plan: the land it's for. */
  land: string | null;
  suburbs: string[];
  part?: boolean;
  zones?: string[];
  url: string | null;
};

/** Bump to have every plan's text read again when its draft is next opened. */
export const FACTS_VERSION = 1;
/** Not read yet, read by older checks, or read before the council's suburbs were known. */
export const factsStale = (f: PlanFacts | undefined, suburbs: number): boolean => !f || f.v !== FACTS_VERSION || (f.of === 0 && suburbs > 0);

const YEAR = /\b(?:19|20)\d\d\b/;
/** Suburbs are spelt with and without hyphens. */
export const suburbKey = (s: string): string => s.toLowerCase().replace(/[-‐-–]+/g, " ").replace(/\s+/g, " ").trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const uniq = (l: readonly string[]) => [...new Map(l.map((s) => [suburbKey(s), s])).values()];

export function planFacts(texts: PageTexts, suburbs: readonly string[]): PlanFacts {
  const pages = Object.keys(texts).map(Number).sort((a, b) => a - b).map((page) => ({ page, text: flat(texts[page]) }));
  const first = (re: RegExp): Said | null => {
    for (const { page, text } of pages) {
      const m = re.exec(text);
      if (m) return { page, text: m[0].trim().slice(0, 300) };
    }
    return null;
  };
  const replaces = pages.flatMap(({ page, text }) =>
    [...text.matchAll(/\bthis (?:[a-z]+ ){0,3}plan (?:supersedes|replaces|repeals) [^.]{5,240}/gi)]
      // "Repeals CP 2004 to the extent that…" leaves the rest of that plan in force.
      .filter((m) => YEAR.test(m[0]) && !/\bto the extent|\bso far as|\binsofar|\bas (?:it|they) appl|\bin part\b/i.test(m[0]))
      .map((m) => ({ page, text: m[0].trim().slice(0, 300) })),
  ).slice(0, 5);
  const applications = pages.map(({ page, text }) => ({ page, found: text.match(/\b(?:DA|CD|CDC|MOD)[- ]?\d{4}\/\d+/g) ?? [] })).filter((p) => p.found.length >= 5);
  const states = first(/\bthis (?:[a-z]+ ){0,3}plan (?:applies|is called|may be (?:called|cited)|authorises)\b/i);
  const said = first(/(?:exceed\w*|exceeding|more than|maximum|cap)\b[^.$]{0,80}\$ ?\d{2,3},000[^.]{0,60}?\b(?:dwelling|lot)s?\b/i);
  const amount = Number(/\$ ?(\d{2,3}),000/.exec(said?.text ?? "")?.[1] ?? 0) * 1000;
  const all = suburbKey(pages.map((p) => p.text).join(" "));
  const counts = suburbs.flatMap((s) => {
    // A suburb whose name is part of a longer one's isn't named by it: "Northville" by "Northville Beach" or "Port Northville".
    const [name, others] = [suburbKey(s), suburbs.filter((x) => x !== s).map(suburbKey)];
    const after = others.filter((x) => x.startsWith(`${name} `)).map((x) => escape(x.slice(name.length)));
    const before = others.filter((x) => x.endsWith(` ${name}`)).map((x) => escape(x.slice(0, -name.length)));
    const n = (all.match(new RegExp(`${before.length ? `(?<!\\b(?:${before.join("|")}))` : ""}\\b${escape(name)}\\b${after.length ? `(?!(?:${after.join("|")})\\b)` : ""}`, "g")) ?? []).length;
    return n ? [[s, n] as const] : [];
  });
  return {
    v: FACTS_VERSION,
    of: suburbs.length,
    suburbs: Object.fromEntries(counts),
    replaces,
    notBoth: first(/[^.]{0,160}\b(?:cannot|can not|must not|may not) impose\b[^.]{0,200}\b(?:94A|7\.12)\b[^.]{0,60}/i),
    dwellings: first(/(?:\b(?:Where|The|This|Contributions?|Development) [^.]{0,160})?\bnet increase in the (?:number of dwellings|demand)[^.(]{0,80}/),
    cap: said && amount ? { ...said, amount } : null,
    register: applications.length && !states ? { page: applications[0].page, text: applications[0].found.slice(0, 5).join(", ") } : null,
  };
}

/** The plans a sentence says are superseded. */
const replacedIn = (s: string): string[] => s.replace(/^.*?\b(?:supersedes|replaces|repeals) /i, "").split(/\s+and (?:the )?(?=[A-Z])|;/).filter((t) => YEAR.test(t));

export type PlanInput = {
  council: string;
  documents: readonly (DraftDocument & { found: DocumentFound })[];
  reads: readonly DraftRead[];
  missing: readonly Missing[];
  settled: readonly SettledPlan[];
  /** The council's suburbs, in it and beside it. */
  suburbs: { inside: readonly string[]; near: readonly string[] } | null;
  isWhole: (land: PlanLand) => boolean;
};

type Held = { id: string; title: string; found: DocumentFound; land: PlanLand | null; whole: boolean; levies: Levy[]; read: boolean; kind: "fixed" | "levy" | null };

const PRECINCT = /\b(?:precincts?|urban renewal|town cent(?:re|er)s?|commercial cent(?:re|er)s?|release area|corridor)\b/i;
const overlap = (a: readonly string[], b: readonly string[]) => a.filter((s) => b.some((x) => suburbKey(x) === suburbKey(s))).length;
const samePlace = (a: string, b: string) => {
  const [x, y] = [placeWords(a), placeWords(b)];
  return x.size > 0 && y.size > 0 && ([...x].every((w) => y.has(w)) || [...y].every((w) => x.has(w)));
};

export function decidePlans(i: PlanInput): PlanLine[] {
  const official = i.suburbs ? [...i.suburbs.inside, ...i.suburbs.near] : null;
  const spelt = (s: string) => official?.find((x) => suburbKey(x) === suburbKey(s)) ?? (official ? null : s);
  const held: Held[] = i.documents.filter((d) => d.type === "contributions").map((d) => {
    const reads = i.reads.filter((r) => r.document_id === d.id);
    const land = reads.flatMap((r) => r.output?.land ?? []).find((l) => l.whole || l.name) ?? null;
    const levies = reads.flatMap((r) => r.output?.levies ?? []);
    const section = planSection(d.title);
    const kind = section === "12" ? "levy" : section === "11" || levies.some((l) => l.amount !== null) ? "fixed" : levies.length ? "levy" : null;
    return { id: d.id, title: d.title, found: d.found, land, whole: !!land && i.isWhole(land), levies, read: reads.length > 0, kind };
  });
  const lines = new Map<string, PlanLine>();
  const evidenceOf = (s: Said | null | undefined, document: string): Evidence[] => (s ? [{ text: `"${s.text}"`, document, page: s.page }] : []);
  const landOf = (h: Held): Evidence[] => (h.land?.quotes[0] ? [{ text: `"${h.land.quotes[0].quote}"`, document: h.title, page: h.land.quotes[0].page }] : evidenceOf(h.found.land, h.title));
  const line = (o: Partial<PlanLine> & Pick<PlanLine, "title" | "role" | "why">): PlanLine => ({ documentId: null, by: "app", evidence: [], missing: false, land: null, suburbs: [], url: null, ...o });
  const put = (h: Held, role: PlanRole, why: string, evidence: Evidence[], more: Partial<PlanLine> = {}) => lines.set(h.id, line({ documentId: h.id, title: h.title, role, why, evidence, ...more }));
  const byPerson = (s: SettledPlan, documentId: string | null, missing: boolean): PlanLine =>
    s.use
      ? line({ documentId, title: s.title, role: "used", by: "person", why: "A person chose to use it." })
      : s.none !== null
        ? line({ documentId, title: s.title, role: "not_applicable", by: "person", why: s.none, missing })
        : line({ documentId, title: s.title, role: "other", by: "person", why: "A person said which land it's for.", missing, land: s.land, suburbs: s.suburbs, ...(typeof s.part === "boolean" ? { part: s.part } : {}), ...(s.zones?.length ? { zones: s.zones } : {}), url: s.url });

  const settledFor = (h: Held) => i.settled.find((s) => s.documentId === h.id);
  for (const h of held) {
    const s = settledFor(h);
    if (s) lines.set(h.id, { ...byPerson(s, h.id, false), title: h.title });
  }
  const undecided = () => held.filter((h) => !lines.has(h.id));
  /** Plans a wider or fixed-rate plan can be measured against. */
  const live = () => held.filter((h) => !lines.has(h.id) || lines.get(h.id)!.role === "used");

  for (const h of undecided()) if (h.found.plan?.register && !h.land && !h.levies.length) put(h, "not_applicable", "It isn't a contributions plan. It lists contributions paid on applications.", [{ text: `Application numbers: ${h.found.plan.register.text}`, document: h.title, page: h.found.plan.register.page }]);

  /** Another uploaded plan that says it supersedes this one. The year has to match: "the 2005 plan" isn't the 2016 one. */
  const supersededBy = (title: string, except: string | null): Evidence & { document: string } | null => {
    if (!YEAR.test(title)) return null;
    for (const other of held) {
      if (other.id === except || lines.get(other.id)?.by === "person" && lines.get(other.id)!.role === "not_applicable") continue;
      const s = other.found.plan?.replaces.find((r) => replacedIn(r.text).some((t) => samePlan(t, title)));
      if (s) return { text: `"${s.text}"`, document: other.title, page: s.page };
    }
    return null;
  };
  for (const h of undecided()) {
    const by = supersededBy(h.title, h.id);
    if (by) put(h, "not_applicable", `Superseded by ${by.document}.`, [by]);
  }

  const isPrecinct = (h: Held) => PRECINCT.test(h.title) || PRECINCT.test(h.land?.name ?? "");
  const fixed = () => live().filter((h) => h.kind === "fixed" && !isPrecinct(h));
  const why12 = (f: Held) => `A s7.12 (s94A) levy applies only where no s7.11 (s94) plan does. ${f.title} covers the same land and charges for each new dwelling.`;
  const quotes12 = (f: Held, own: Held | null): Evidence[] => [...evidenceOf(own?.found.plan?.notBoth, own?.title ?? ""), ...evidenceOf(f.found.plan?.dwellings, f.title), ...landOf(f)].slice(0, 3);
  for (const h of undecided().filter((x) => x.kind === "levy")) {
    const mine = h.land?.suburbs ?? [];
    const f = fixed().find((x) => x.whole || (!h.whole && (samePlace(x.title, h.title) || samePlace(x.land?.name ?? "", h.land?.name ?? "") || (mine.length > 0 && overlap(mine, x.land?.suburbs ?? []) >= mine.length * 0.8))));
    // For the whole council: it still applies wherever no s7.11 plan does.
    const covered = fixed().flatMap((x) => x.land?.suburbs ?? []);
    const all = !f && h.whole && i.suburbs && fixed().length > 0 && overlap(i.suburbs.inside, covered) === i.suburbs.inside.length ? fixed()[0] : null;
    if (f ?? all) put(h, "not_applicable", why12((f ?? all)!), quotes12((f ?? all)!, h));
  }

  for (const h of undecided().filter((x) => x.read && isPrecinct(x))) {
    const wider = held.filter((x) => x.id !== h.id && x.read && x.kind === "fixed" && !isPrecinct(x) && (!lines.has(x.id) || lines.get(x.id)!.role === "used"));
    if (!wider.length) continue;
    const own = [h.title, h.land?.name ?? "", ...(h.land?.quotes.map((q) => q.quote) ?? [])].join(" ").toLowerCase();
    // "Arncliffe precinct (excluding Bonar Street Precinct)" in the wider plan's own table.
    const beside = wider.flatMap((w) => w.levies.flatMap((l) => {
      const m = /(?:^|[;,] )([^;,(]+?)(?: precinct)? \(excluding ([^)]+)\)/i.exec(l.applies);
      const cut = m?.[2].split(/,| and /).map((x) => x.replace(/\b(?:the|precincts?)\b/gi, " ").replace(/\s+/g, " ").trim().toLowerCase()).filter((x) => x.length > 3) ?? [];
      return m && cut.some((x) => own.includes(x)) ? [m[1].trim()] : [];
    }));
    const suburbs = uniq([...(h.land?.suburbs ?? []), ...beside].flatMap((s) => spelt(s) ?? []));
    put(h, "other", `Only for ${h.land?.name ? `the ${h.land.name.replace(/^the /i, "")}` : "its own precinct"}, inside the land of ${wider.length === 1 ? wider[0].title : "a wider plan"}. Its map says which land.`, landOf(h), { land: h.land?.name ?? null, suburbs: suburbs.length ? suburbs : uniq(wider.flatMap((w) => w.land?.suburbs ?? [])), part: true });
  }
  for (const h of undecided()) put(h, "used", h.read ? (h.kind === "fixed" ? "Charged for each new dwelling on its land." : "The plan for its land.") : "Not read yet.", h.read ? [...landOf(h), ...evidenceOf(h.found.plan?.dwellings, h.title)] : evidenceOf(h.found.land, h.title));

  /* Expected, but not uploaded: the answer is the same whether or not it ever was. */
  const out = held.map((h) => lines.get(h.id)!);
  const titles = uniq([...i.missing.map((m) => m.title), ...i.settled.filter((s) => !s.documentId).map((s) => s.title)]);
  for (const title of titles) {
    const m = i.missing.find((x) => x.title === title);
    // A plan settled while it was missing, and uploaded since, is judged as the document it is.
    const s = i.settled.find((x) => !x.documentId && !x.use && samePlan(x.title, title));
    if (!m && held.some((h) => samePlan(h.title, title))) continue;
    if (s) {
      if (!out.some((l) => l.missing && samePlan(l.title, s.title))) out.push({ ...byPerson(s, null, true), url: s.url ?? m?.url ?? null });
      continue;
    }
    if (!m) continue;
    const by = supersededBy(title, null);
    if (by) {
      out.push(line({ title, role: "not_applicable", why: `Superseded by ${by.document}.`, evidence: [by], missing: true, url: m.url }));
      continue;
    }
    const used = fixed().filter((h) => h.read);
    const f = planSection(title) === "12" ? used.find((h) => h.whole || samePlace(h.title, title) || samePlace(h.land?.name ?? "", title)) : undefined;
    if (f) {
      out.push(line({ title, role: "not_applicable", why: why12(f), evidence: quotes12(f, null), missing: true, url: m.url }));
      continue;
    }
    const text = `${title} ${m.land ?? ""}`;
    const named = (official ?? []).filter((x) => new RegExp(`\\b${escape(suburbKey(x))}\\b`).test(suburbKey(text)));
    const near = used.find((h) => samePlace(h.title, title) || samePlace(h.land?.name ?? "", title));
    const suburbs = named.length ? named : near?.land?.suburbs.length ? near.land.suburbs.flatMap((x) => spelt(x) ?? []) : [...(i.suburbs?.inside ?? uniq(used.flatMap((h) => h.land?.suburbs ?? [])))];
    out.push(line({ title, role: "other", why: `${m.why}. Not uploaded, so a site there is asked, and its contributions stay unconfirmed.`, missing: true, land: m.land ?? null, suburbs, ...(PRECINCT.test(text) ? { part: true } : {}), url: m.url }));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* What a plan charges                                                  */
/* ------------------------------------------------------------------ */

const dollars = (n: number) => `$${n.toLocaleString("en-AU", { maximumFractionDigits: 2 })}`;
const DUAL = /dual occupanc/i;
const DATED = /\b(?:since adjusted|indexed|(?:19|20)\d\d (?:rate|dollars|price))/i;

/**
 * A plan's rates by dwelling size or precinct are alternatives, never added
 * up: the pack holds the dearest that can apply, held to the plan's own cap.
 * It's Confirmed only where the choice makes no difference (every rate is over
 * the cap) or a person settled the figure; otherwise VERIFY, saying why.
 */
export function chargeOf(levies: readonly Levy[], cap: PlanFacts["cap"] | undefined, edited: ReadonlySet<Levy>): Levy[] {
  const bands = levies.filter((l) => l.bands);
  const rates = levies.filter((l) => l.amount !== null);
  if (!rates.length) return [...levies];
  const typed = rates.filter((l) => edited.has(l));
  if (typed.length === 1) return [...bands, typed[0]];
  const own = rates.filter((l) => DUAL.test(l.applies));
  const list = own.length ? own : rates;
  const top = list.reduce((a, b) => (b.amount! > a.amount! ? b : a));
  const low = Math.min(...list.map((l) => l.amount!));
  if (list.length === 1 && !(cap && top.amount! > cap.amount)) return [...bands, top];
  const held = cap ? `held to the plan's ${dollars(cap.amount)} for a dwelling (page ${cap.page})` : null;
  if (cap && low >= cap.amount) {
    return [...bands, { ...top, amount: cap.amount, flags: [], reviewed: top.reviewed, applies: `Each additional dwelling. ${list.length === 1 ? `The rate is ${dollars(low)}` : `All ${list.length} rates are ${dollars(low)} or more`}, ${held}${top.reviewed ? "" : "."}` }];
  }
  const range = `${list.length} rates by dwelling size and place, ${dollars(low)} to ${dollars(top.amount!)}`;
  // Rates printed years ago have been indexed since, so the printed one is too low.
  if (cap && list.some((l) => DATED.test(l.applies))) {
    return [...bands, { ...top, amount: cap.amount, reviewed: undefined, flags: ["Rates indexed since they were printed"], applies: `Each additional dwelling. ${range}, indexed since they were printed. The most the plan charges (${dollars(cap.amount)}, page ${cap.page}) is used until the council gives today's rate.` }];
  }
  return [...bands, { ...top, amount: Math.min(top.amount!, cap?.amount ?? Infinity), reviewed: undefined, flags: ["Several rates"], applies: `Each additional dwelling. ${range}. The dearest is used${held && top.amount! > cap!.amount ? `, ${held}` : ""}: ask the council for the rate at this address.` }];
}
