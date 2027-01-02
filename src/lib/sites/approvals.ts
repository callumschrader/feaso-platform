/**
 * Three answers about an application that only a person can give (state rules
 * recheck): when it was or will be lodged, the council's answer to a variation
 * certificate, and the flood certification of the building area. Each is a
 * fact on the site. Pure, tested; approvals-run.ts saves them.
 *
 * Viewers can read facts: no names, reference numbers or quotes go in them.
 */
import { DECISION_DAYS, deemedFrom, FLOOD_CATEGORIES, type Holder } from "../pathways/cdc.ts";
import type { FloodCertification, VariationCertificate } from "../pathways/types.ts";
import { dayText } from "../rules/label.ts";
import { APPLICATIONS, type Lodgement } from "../rules/lodgement.ts";
import { packById } from "../rules/packs.ts";
import { readFacts, writeFacts, type FactEntry, type FactKey } from "./facts.ts";
import { noContacts } from "./lender.ts";
import type { Json, SiteBundle, SiteRow } from "./types.ts";

export const APPROVAL_KEYS = ["lodgement", "variationCertificate", "floodCertification"] as const satisfies readonly FactKey[];
export type ApprovalKey = (typeof APPROVAL_KEYS)[number];
export const CONDITIONS_MAX = 500;
/** A planned day further off than this is a typo. */
export const PLAN_YEARS = 3;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const validDay = (v: unknown): string | null => {
  const d = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null;
  return d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? (v as string) : null;
};
const pick = <T extends string>(v: unknown, of: readonly T[]): T | null => of.find((x) => x === v) ?? null;

/** What the council can vary, from the state's rule pack. */
export const variationsNow = () => packById("STATE-LRHDC")!.variations!;

type Site = { site: Pick<SiteRow, "facts"> };
const valueOf = (b: Site, k: ApprovalKey): Record<string, unknown> | null => {
  const v = readFacts(b.site.facts)[k]?.value;
  return isObj(v) ? v : null;
};

export function readLodgement(b: Site): Lodgement | null {
  const v = valueOf(b, "lodgement");
  const application = pick(v?.application, APPLICATIONS);
  const date = validDay(v?.date);
  return application && date ? { application, date, planned: v!.planned === true } : null;
}

export function readVariationCertificate(b: Site): VariationCertificate | null {
  const v = valueOf(b, "variationCertificate");
  const outcome = pick(v?.outcome, ["approved", "deemed", "refused"] as const);
  const date = validDay(v?.date);
  const standards = Array.isArray(v?.standards) ? v.standards.filter((x): x is string => typeof x === "string") : [];
  return outcome && date && standards.length ? { outcome, date, standards, conditions: typeof v!.conditions === "string" ? v!.conditions : null } : null;
}

export function readFloodCertification(b: Site): FloodCertification | null {
  const v = valueOf(b, "floodCertification");
  const by = pick(v?.by, ["council", "engineer"] as const);
  const date = validDay(v?.date);
  const a = isObj(v?.answers) ? v.answers : {};
  // Anything unread is "not stated", never clear.
  return by && date ? { by, date, answers: Object.fromEntries(FLOOD_CATEGORIES.map(([k]) => [k, pick(a[k], ["clear", "affected"] as const) ?? "not stated"])) as FloodCertification["answers"] } : null;
}

/** What the evaluator takes from the three; nothing when there are none, so no other site's inputs change. */
export function approvalExtras(b: Site): { lodgement?: Lodgement; variationCertificate?: VariationCertificate; floodCertification?: FloodCertification } {
  const [l, c, f] = [readLodgement(b), readVariationCertificate(b), readFloodCertification(b)];
  return { ...(l ? { lodgement: l } : {}), ...(c ? { variationCertificate: c } : {}), ...(f ? { floodCertification: f } : {}) };
}

export type Checked = { ok: true; value: Json; source: string } | { ok: false; errors: string[] };
const bad = (...errors: string[]): Checked => ({ ok: false, errors });
const WHEN = "Give the day, today or earlier";
const past = (v: unknown, today: string) => {
  const d = validDay(v);
  return d && d <= today ? d : null;
};

function parseLodgement(r: Record<string, unknown>, today: string): Checked {
  const application = pick(r.application, APPLICATIONS);
  const date = validDay(r.date);
  const planned = r.planned === true;
  const errors: string[] = [];
  if (!application) errors.push("Say whether it's a DA or a CDC application");
  if (!date || date < "2000-01-01") errors.push("Give the day");
  else if (!planned && date > today) errors.push("An application can't have been lodged in the future: choose \"Planned\"");
  else if (planned && date < today) errors.push("A planned day can't be in the past: choose \"Lodged\"");
  else if (planned && Number(date.slice(0, 4)) > Number(today.slice(0, 4)) + PLAN_YEARS) errors.push(`A planned day must be within ${PLAN_YEARS} years`);
  if (errors.length || !application || !date) return bad(...errors);
  return { ok: true, value: { application, date, planned }, source: `${planned ? `Planned, not lodged: ${application} on` : `${application} lodged`} ${dayText(date)}` };
}

function parseCertificate(r: Record<string, unknown>, today: string): Checked {
  const v = variationsNow();
  const outcome = pick(r.outcome, ["approved", "deemed", "refused"] as const);
  const known = v.standards.map((s) => s.clause);
  const standards = Array.isArray(r.standards) ? [...new Set(r.standards.filter((x): x is string => typeof x === "string"))] : [];
  const conditions = typeof r.conditions === "string" && r.conditions.trim() ? r.conditions.trim() : null;
  const errors: string[] = [];
  if (!outcome) errors.push("Choose the council's answer");
  if (!standards.length || standards.some((s) => !known.includes(s))) errors.push("Tick the standards it covers");
  if (standards.length > v.max) errors.push(`A certificate can cover at most ${v.max} standards`);
  if (standards.includes("cl 3B.8(2)") && !standards.includes("cl 3B.18(5)") && outcome !== "refused") errors.push("A lot 12 to 15 m wide needs both the width and the parking standard");
  if (conditions && conditions.length > CONDITIONS_MAX) errors.push(`Keep the conditions under ${CONDITIONS_MAX} characters`);
  const date = past(r.date, today);
  if (!date) errors.push(WHEN);
  else if (date < v.from) errors.push(`The council can't decide one before ${dayText(v.from)}`);
  let how = "";
  if (outcome === "deemed") {
    // Recorded by a person, and only once the council's time has really run out.
    const paid = past(r.feePaid, today);
    const holder = pick(r.holder, Object.keys(DECISION_DAYS) as Holder[]);
    if (!paid || paid < v.from) errors.push(`Give the day the council's fee was paid, from ${dayText(v.from)}`);
    if (!holder) errors.push("Say who has the CDC application");
    if (paid && holder && date && date < deemedFrom(paid, holder)) errors.push(`The council had until the day before ${dayText(deemedFrom(paid, holder))} to decide (${DECISION_DAYS[holder]} days, leaving out 20 December to 10 January)`);
    how = paid && holder ? `, fee paid ${dayText(paid)}, no decision within ${DECISION_DAYS[holder]} days` : "";
  }
  if (errors.length || !outcome || !date) return bad(...errors);
  const word = { approved: "approved", deemed: "deemed approved", refused: "refused" }[outcome];
  return { ok: true, value: { outcome, date, standards, conditions: conditions && (noContacts(conditions, CONDITIONS_MAX) || null) }, source: `Variation certificate ${word} ${dayText(date)}${how}` };
}

function parseFloodCertification(r: Record<string, unknown>, today: string): Checked {
  const by = pick(r.by, ["council", "engineer"] as const);
  const date = past(r.date, today);
  const a = isObj(r.answers) ? r.answers : {};
  const answers = Object.fromEntries(FLOOD_CATEGORIES.map(([k]) => [k, pick(a[k], ["clear", "affected", "not stated"] as const)]));
  const errors: string[] = [];
  if (!by) errors.push("Say who certified it");
  if (!date) errors.push(WHEN);
  if (Object.values(answers).some((x) => x === null)) errors.push("Answer all five categories");
  else if (Object.values(answers).every((x) => x === "not stated")) errors.push("It has to answer at least one category");
  if (errors.length || !by || !date) return bad(...errors);
  return { ok: true, value: { by, date, answers } as Json, source: `Certified by ${by === "council" ? "the council" : "a hydraulic engineer"} ${dayText(date)}` };
}

const PARSE: Record<ApprovalKey, (r: Record<string, unknown>, today: string) => Checked> = { lodgement: parseLodgement, variationCertificate: parseCertificate, floodCertification: parseFloodCertification };
export const isApprovalKey = (k: unknown): k is ApprovalKey => APPROVAL_KEYS.includes(k as ApprovalKey);

/** The site with one answer saved, or taken off (`raw` null). */
export function planApproval(bundle: SiteBundle, key: ApprovalKey, raw: unknown, ctx: { userId: string; at: string; today: string }): { ok: true; bundle: SiteBundle } | { ok: false; errors: string[] } {
  const facts = readFacts(bundle.site.facts);
  if (raw === null) delete facts[key];
  else {
    const p = PARSE[key](isObj(raw) ? raw : {}, ctx.today);
    if (!p.ok) return p;
    facts[key] = { value: p.value, source: p.source, sourceUrl: null, authority: "user", accepted: true, runId: null, at: ctx.at, by: ctx.userId } satisfies FactEntry;
  }
  return { ok: true, bundle: { ...bundle, site: { ...bundle.site, facts: writeFacts(facts) } } };
}
