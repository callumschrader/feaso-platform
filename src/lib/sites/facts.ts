/**
 * sites.facts (pathway engine P1): site facts that have no column of their
 * own, each with its source, its authority and a Confirmed flag. Pure, tested.
 *
 * Authority, weakest first (pathway-engine spec §1):
 *   map, cadastre  <  user  <  plan (deposited plan or survey)  <  s10.7
 * and, for flood facts only, a council flood certificate above the s10.7
 * (owner, 22 Dec 2026).
 * A value from a weaker source never replaces a stronger one. It still shows
 * as a difference ("Differs") unless the site's value comes from a deposited
 * plan, a survey or the s10.7 certificate, which settle it ("outranked").
 */
import type { Json, SiteRow } from "./types.ts";

export const FACT_KEYS = ["localProvisions", "lotSizeMap", "frontages", "siteType", "widthAtBuildingLine", "lmr", "siteArea", "frontage", "certificate", "title", "streetLots", "proposedLots", "flood", "services", "contributionsArea", "lodgement", "variationCertificate", "floodCertification"] as const;
export type FactKey = (typeof FACT_KEYS)[number];

export const AUTHORITIES = ["map", "cadastre", "user", "plan", "s10.7", "flood_certificate"] as const;
export type Authority = (typeof AUTHORITIES)[number];

/** A council flood certificate is written only to the flood fact, where it outranks the s10.7. */
export const AUTHORITY_RANK: Record<Authority, number> = { map: 1, cadastre: 1, user: 2, plan: 3, "s10.7": 4, flood_certificate: 5 };
/** From this rank up, a weaker source's difference is settled, not shown for a decision. */
export const SETTLES_AT_RANK = 3;

export const AUTHORITY_TEXT: Record<Authority, string> = {
  map: "Planning map",
  cadastre: "Cadastre (not a survey)",
  user: "Entered by hand",
  plan: "Deposited plan or survey",
  "s10.7": "s10.7 certificate",
  flood_certificate: "Council flood certificate",
};

/** What the user can say a site area or frontage came from (the s10.7 certificate arrives with Package C). */
export const USER_AUTHORITIES = ["user", "plan"] as const satisfies readonly Authority[];

export type FactEntry = {
  value: Json;
  source: string | null;
  sourceUrl: string | null;
  authority: Authority;
  accepted: boolean;
  runId: string | null;
  at: string | null;
  by: string | null;
};

export type Facts = Partial<Record<FactKey, FactEntry>>;

export const LMR_VALUES = ["outside", "inside", "check"] as const;
export type LmrValue = (typeof LMR_VALUES)[number];
export const LMR_TEXT: Record<LmrValue, string> = {
  outside: "Outside",
  inside: "Inside",
  check: "Couldn't check: walking distance needed",
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const httpUrl = (v: unknown): string | null => {
  const s = str(v);
  return s && /^https?:\/\//i.test(s) ? s : null;
};

function entry(v: unknown): FactEntry | null {
  if (!isObj(v) || v.value === undefined) return null;
  const authority = AUTHORITIES.find((a) => a === v.authority) ?? "user";
  return {
    value: v.value as Json,
    source: str(v.source),
    sourceUrl: httpUrl(v.sourceUrl),
    authority,
    accepted: v.accepted === true,
    runId: str(v.runId),
    at: str(v.at),
    by: str(v.by),
  };
}

export function readFacts(json: Json | undefined): Facts {
  const out: Facts = {};
  if (!isObj(json)) return out;
  for (const k of FACT_KEYS) {
    const e = entry(json[k]);
    if (e) out[k] = e;
  }
  return out;
}

export function writeFacts(facts: Facts): Json {
  const out: Record<string, Json> = {};
  for (const k of FACT_KEYS) {
    const e = facts[k];
    if (e) out[k] = { ...e } as unknown as Json;
  }
  return out;
}

/**
 * The authority behind the site's area or frontage column. The facts entry
 * counts only while it still matches the column (a later hand edit makes it
 * "user"); without one, the column's source says ("…cadastre…" → cadastre).
 */
export function columnAuthority(site: Pick<SiteRow, "facts" | "site_area_m2" | "site_area_source" | "frontage_m" | "frontage_source">, key: "siteArea" | "frontage"): Authority | null {
  const value = key === "siteArea" ? site.site_area_m2 : site.frontage_m;
  if (value === null) return null;
  const f = readFacts(site.facts)[key];
  if (f && typeof f.value === "number" && Math.abs(f.value - value) < 0.005) return f.authority;
  const source = key === "siteArea" ? site.site_area_source : site.frontage_source;
  return /cadastre/i.test(source ?? "") ? "cadastre" : "user";
}

/** True when a value from `incoming` may not even be offered against a value from `current` (it's settled). */
export function settled(current: Authority | null, incoming: Authority): boolean {
  return current !== null && AUTHORITY_RANK[current] >= SETTLES_AT_RANK && AUTHORITY_RANK[current] > AUTHORITY_RANK[incoming];
}

/** A control's value that came from an applied s10.7 certificate (controls keep only a source line; see document-review.ts). */
export const certificateSource = (source: string | null | undefined): boolean => /^s10\.7 certificate\b/.test(source ?? "");

/** Facts the user hasn't confirmed yet, among those the app asks them to confirm. */
export const CONFIRMABLE_FACTS = ["localProvisions", "lotSizeMap", "siteType"] as const satisfies readonly FactKey[];

export function unconfirmedFacts(site: Pick<SiteRow, "facts">): (typeof CONFIRMABLE_FACTS)[number][] {
  const f = readFacts(site.facts);
  return CONFIRMABLE_FACTS.filter((k) => f[k] && !f[k]!.accepted);
}

/** What an applied s10.7 certificate says about each constraint (C1). Viewers can read it: never a quote. */
export type CertificateFinding = { status: "affected" | "not affected"; class: string | null };
export type Certificate = { date: string | null; findings: Record<string, CertificateFinding> };

export function readCertificate(facts: Json | undefined): Certificate | null {
  const v = readFacts(facts).certificate?.value;
  if (!isObj(v) || !isObj(v.findings)) return null;
  const findings: Certificate["findings"] = {};
  for (const [topic, f] of Object.entries(v.findings)) {
    if (isObj(f) && (f.status === "affected" || f.status === "not affected")) findings[topic] = { status: f.status, class: str(f.class) };
  }
  return { date: str(v.date), findings };
}

export const POLE_ANSWERS = ["yes", "no", "unknown"] as const;
export type PoleAnswer = (typeof POLE_ANSWERS)[number];

/** A person's answer to a council's power pole check (D4). `allowed`: its cost or time is on the services checklist item. */
export function readPole(site: Pick<SiteRow, "facts">): { answer: PoleAnswer; date: string | null; allowed: boolean } | null {
  const v = readFacts(site.facts).services?.value;
  const p = isObj(v) && isObj(v.pole) ? v.pole : null;
  const answer = POLE_ANSWERS.find((a) => a === p?.answer);
  return p && answer ? { answer, date: str(p.date), allowed: p.allowed === true } : null;
}

/** The low and mid-rise housing answer the site holds (null when the lookup hasn't run). */
export function lmrOf(site: Pick<SiteRow, "facts">): { value: LmrValue; entry: FactEntry } | null {
  const e = readFacts(site.facts).lmr;
  const v = LMR_VALUES.find((x) => x === e?.value);
  return e && v ? { value: v, entry: e } : null;
}
