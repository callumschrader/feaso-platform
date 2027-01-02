/**
 * Complying development's two certifications (state rules recheck). Pure,
 * tested. The limits are in the state's rule pack (`varies`, `variations`).
 *
 * Variation certificates (Codes SEPP Sch 12, from 1 Feb 2027): a miss the
 * council could allow is "certificate", never a pass. Only a recorded approval
 * or deemed approval makes it one, and only for the standards it covers. Every
 * miss must be one that can be varied, within its limit, and together they may
 * use at most the pack's maximum (3). Anything else stays a No-go.
 *
 * Flood control lots (cl 3B.5): no work on any part that is in one of five
 * categories, unless the council or a hydraulic engineer certifies the part.
 */
import type { Rule, Variations } from "../rules/types.ts";
import { dayText } from "../rules/label.ts";
import { judge } from "./judge.ts";
import type { FloodCategory, OptionCertificate, PathwaySite, PathwayTest } from "./types.ts";

export const FLOOD_CATEGORIES: readonly (readonly [FloodCategory, string])[] = [
  ["storage", "Flood storage area"],
  ["floodway", "Floodway"],
  ["flowPath", "Flow path"],
  ["highHazard", "High hazard area"],
  ["highRisk", "High risk area"],
];
const PROHIBITED = /flood storage|floodway|flow ?path|high[- ]?(hazard|risk)|\bH[56]\b/i;

/** What cl 3B.5(2) also asks of work on a flood control lot. */
export const FLOOD_STANDARDS =
  "On a flood control lot (cl 3B.5(2)): habitable floors at the DCP's minimum level, flood compatible material below the flood planning level, a structure that withstands the flood, no more flooding elsewhere, access to a refuge, driveway under no more than 0.3 m of water in a 1 in 100 year flood, and no open parking or carport below the 1 in 20 year level";

/** Turns the plain map reading of flood land into the cl 3B.5 answer. `read`: the map test, where being on the map is "unconfirmed". */
export function floodTest(read: PathwayTest, site: Pick<PathwaySite, "land" | "floodCertification">, ruleConfirmed: boolean): PathwayTest {
  const c = site.floodCertification;
  if (c) {
    const by = `${c.by === "council" ? "the council" : "a hydraulic engineer"}, ${dayText(c.date)}`;
    const hit = FLOOD_CATEGORIES.filter(([k]) => c.answers[k] === "affected").map(([, t]) => t.toLowerCase());
    const open = FLOOD_CATEGORIES.filter(([k]) => c.answers[k] === "not stated").map(([, t]) => t.toLowerCase());
    if (hit.length) return { ...read, result: "fail", detail: `The building area is in a ${hit.join(", ")}, per ${by}` };
    if (!open.length) return { ...read, result: ruleConfirmed ? "pass" : "unconfirmed", detail: `Building area certified clear of all five categories by ${by}` };
    // What the map or certificate already says stands until every category is answered.
    if (!site.land.flood?.classes.some((x) => PROHIBITED.test(x)) && site.land.flood?.status !== "not found") return { ...read, result: "unconfirmed", detail: `Not certified for: ${open.join(", ")} (${by})` };
  }
  const flood = site.land.flood;
  if (flood?.status !== "found") return read;
  const bad = flood.classes.filter((x) => PROHIBITED.test(x));
  if (bad.length) return { ...read, result: "fail", detail: `${read.detail} (${bad.join(", ")}). Not allowed until the council or a hydraulic engineer certifies the building area` };
  return { ...read, result: "unconfirmed", detail: `${read.detail}. Needs certification from the council or a hydraulic engineer` };
}

const missed = (t: PathwayTest) => t.result === "fail" || t.result === "near";
const withNote = (t: PathwayTest, note: string): PathwayTest => ({ ...t, note: [t.note, note].filter(Boolean).join(" ") });

/** Why a certificate can't cover this miss, or null when it could. Within its limit but off its conditions is said; a miss past the limit isn't worth a word. */
function barrier(t: PathwayTest, rule: Rule | undefined, site: PathwaySite): string | null {
  const v = rule?.varies;
  if (!v || typeof t.actual !== "number") return "";
  const within = t.measure === "height" ? t.actual <= v.to + 1e-9 : t.actual >= v.to - 1e-9;
  if (!within) return "";
  const needs: string[] = [];
  if (v.attached && site.form !== "attached") needs.push("attached dwellings");
  if (v.cars !== undefined && site.cars > v.cars) needs.push(`${v.cars === 1 ? "one car space" : `${v.cars} car spaces`} for each dwelling (the product has ${site.cars})`);
  if (v.withinHeightMap && site.heightMap !== null && t.actual > site.heightMap + 1e-9) needs.push(`a height within the LEP's ${site.heightMap} m`);
  return needs.length ? `A variation certificate would need ${needs.join(" and ")}.` : null;
}

export type Varied = { tests: PathwayTest[]; certificate: OptionCertificate | null; conditions: string[] };

/** The option's tests with what a variation certificate does, or could do, to its misses. `day`: the rules it's assessed under. */
export function applyCertificate(tests: readonly PathwayTest[], rules: readonly Rule[], variations: Variations | undefined, site: PathwaySite, day: string): Varied {
  const same: Varied = { tests: [...tests], certificate: null, conditions: [] };
  const misses = tests.filter(missed);
  if (!variations || !misses.length) return same;
  const ruleOf = (t: PathwayTest) => rules.find((r) => r.id === t.id);
  const early = day < variations.from;
  // A rule that ends the day certificates begin won't be there to fail.
  const lasting = misses.filter((t) => !(early && ruleOf(t)?.lodged?.before === variations.from));
  const why = new Map(lasting.map((t) => [t.id, barrier(t, ruleOf(t), site)]));
  const said = tests.map((t) => (why.get(t.id) ? withNote(t, why.get(t.id)!) : t));
  const standards = [...new Set(lasting.flatMap((t) => ruleOf(t)?.varies?.standards ?? []))];
  if (!lasting.length || [...why.values()].some((w) => w !== null) || standards.length > variations.max) return { ...same, tests: early ? [...tests] : said };
  const ids = new Set(lasting.map((t) => t.id));
  if (early) {
    const lodged = site.lodgement?.application === "CDC" && !site.lodgement.planned;
    const note = lodged ? `Lodged before ${dayText(variations.from)}, so a variation certificate isn't available.` : `For an application lodged from ${dayText(variations.from)}, the council may allow this with a variation certificate.`;
    return { ...same, tests: tests.map((t) => (ids.has(t.id) ? withNote(t, note) : t)) };
  }
  const fee = variations.fees[standards.length - 1];
  const c = site.variationCertificate;
  const clauses = [...new Set(lasting.map((t) => ruleOf(t)!.varies!.clause))].join("; ");
  const base = { standards, clauses, fee, max: variations.max };
  if (c?.outcome === "refused" && c.standards.some((s) => standards.includes(s))) {
    return { tests: tests.map((t) => (ids.has(t.id) ? withNote({ ...t, result: "fail" }, `The council refused the variation certificate on ${dayText(c.date)}.`) : t)), certificate: { ...base, status: "refused" }, conditions: [] };
  }
  const conditions = [...new Set(lasting.flatMap((t) => ruleOf(t)!.varies!.conditions))];
  if (c && c.outcome !== "refused" && c.standards.length <= variations.max && standards.every((s) => c.standards.includes(s))) {
    const how = `variation certificate ${c.outcome === "deemed" ? "deemed approved" : "approved"} ${dayText(c.date)}`;
    return {
      tests: tests.map((t) => {
        if (!ids.has(t.id)) return t;
        const limit = ruleOf(t)!.varies!.to;
        const r = judge({ actual: t.actual!, limit, bound: t.measure === "height" ? "max" : "min", kind: "code", ruleConfirmed: true, actualConfirmed: t.actualConfirmed === true });
        return { ...t, ...r, limit, ruleConfirmed: true, source: how.charAt(0).toUpperCase() + how.slice(1), detail: `${t.detail.split(" / ")[0]} / ${limit} m under the ${how}` };
      }),
      certificate: { ...base, status: c.outcome },
      conditions: [...conditions, ...(c.conditions ? [`The certificate's conditions: ${c.conditions}`] : [])],
    };
  }
  const uses = `Uses ${standards.length} of ${variations.max} variations, council fee $${fee}. The council can refuse, with no appeal.`;
  return {
    tests: tests.map((t) => {
      if (!ids.has(t.id)) return t;
      const v = ruleOf(t)!.varies!;
      return withNote({ ...t, result: "certificate" }, `The council may allow ${t.measure === "height" ? "up to" : "down to"} ${v.to} m (${v.clause}). ${uses}${t.actualConfirmed ? "" : " The measurement isn't confirmed either: a survey settles that part."}`);
    }),
    certificate: { ...base, status: "needed" },
    conditions,
  };
}

/* ---------------- Deemed approval ---------------- */

/** Calendar days a council has: 14 when a registered certifier has the application, 20 when the council does. */
export const DECISION_DAYS = { certifier: 14, council: 20 } as const;
export type Holder = keyof typeof DECISION_DAYS;

/** 20 December to 10 January doesn't count. */
const shut = (d: Date) => (d.getUTCMonth() === 11 && d.getUTCDate() >= 20) || (d.getUTCMonth() === 0 && d.getUTCDate() <= 10);

/** The first day a certificate can be taken as approved: the period starts the day after the fee is paid, and must have run out. */
export function deemedFrom(feePaid: string, holder: Holder): string {
  const d = new Date(`${feePaid}T00:00:00Z`);
  let left: number = DECISION_DAYS[holder];
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (!shut(d)) left--;
  }
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
