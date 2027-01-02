/**
 * Whether a pathway is permitted in the zone (Package D3). Pure, tested. The
 * one place that answers it: the evaluator, the site's own permissibility and
 * adoption all read it.
 *
 * In order (owner, 27 Dec 2026):
 *   1. the LEP's Land Use Table, from the council's rule pack;
 *   2. in R2, Housing SEPP s 166 ("Development for the purposes of dual
 *      occupancies or semi-detached dwellings is permitted with development
 *      consent on land to which this chapter applies in Zone R2 Low Density
 *      Residential"), after checking the land Chapter 6 leaves out (s 164).
 *      If any exclusion applies, only the LEP counts. While some can't be
 *      checked, the answer is Unconfirmed and lists them;
 *   3. an applied s10.7 certificate confirms the answer or differs from it.
 *      One that says "prohibited" repeats the LEP's table, so it doesn't
 *      defeat s 166.
 *
 * The excluded land is data in the state's rule pack (`chapter`).
 */
import { dayText, packExpired, packSource } from "../rules/label.ts";
import { packById, ruleOf } from "../rules/packs.ts";
import { permissionFor } from "../rules/resolve.ts";
import type { Exclusion, PathwayId, Rule, RulePack } from "../rules/types.ts";
import type { MapLand, PathwaySite, PathwayTest, TestResult } from "./types.ts";

export const SEPP_166 = "Housing SEPP s 166";
export const VIA_SEPP = `Permitted via ${SEPP_166}`;
const SEPP_ZONE = "R2";

/** Whether mapped land meets an exclusion; null when that couldn't be read. */
export function onLand(x: Exclusion, land: MapLand | undefined): boolean | null {
  if (!land || land.status === "failed") return null;
  if (land.status === "not found") return false;
  if (x.from !== undefined) {
    // "25-30" → 25. A noise area with no number can't be judged.
    const values = land.classes.map((c) => ({ v: Number(/\d+/.exec(c)?.[0] ?? NaN), from: /^anec/i.test(c) ? (x.conceptFrom ?? x.from!) : x.from! }));
    if (values.some(({ v, from }) => v >= from)) return true;
    return !values.length || values.some(({ v }) => Number.isNaN(v)) ? null : false;
  }
  if (!x.match) return true;
  // "Class 1" must not match "Class 10".
  return land.classes.some((c) => x.match!.some((m) => c.toLowerCase().startsWith(m.toLowerCase()) && !/^\d/.test(c.slice(m.length))));
}

/** "BATHURST REGIONAL" and "City of Blue Mountains" → the bare name. */
const lgaName = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(city|of|council|regional|shire|municipality)\b/g, " ")
    .replace(/[^a-z]+/g, " ")
    .trim();
const inList = (lga: string, list: readonly string[] | undefined) => !!list?.some((x) => lgaName(x) === lgaName(lga));

export type ExclusionFinding = { clause: string; text: string; why: string };
export type Exclusions = { applied: ExclusionFinding[]; unchecked: ExclusionFinding[] };

const NOT_READ = "the map wasn't read: look up planning again";

/** The land a SEPP chapter leaves out, at this site: what applies, and what can't be checked. */
export function chapterExclusions(rule: Rule, site: Pick<PathwaySite, "land" | "lga">): Exclusions {
  const out: Exclusions = { applied: [], unchecked: [] };
  const { lga, land } = site;
  for (const c of rule.chapter ?? []) {
    const hit = (why: string) => out.applied.push({ clause: c.clause, text: c.text, why });
    const open = (why: string) => out.unchecked.push({ clause: c.clause, text: c.text, why });
    const listed = !c.lgas ? true : !lga ? null : inList(lga, c.lgas) ? true : c.notLgas && !inList(lga, c.notLgas) ? null : false;
    if (listed === false) continue;
    const within = c.within ? onLand({ layer: c.within }, land[c.within]) : true;
    if (within === false) continue;
    const council = lga ? "whether the council is on the SEPP's list isn't known" : "the council area isn't known: look up planning again";
    if (!c.layers) {
      if (within === null) open(NOT_READ);
      else if (c.unmapped) open(c.unmapped);
      else if (listed) hit(lga!);
      else open(council);
      continue;
    }
    const layers = c.layers.map((x) => ({ on: onLand(x, land[x.layer]), land: land[x.layer] }));
    const certified = layers.every((l) => l.land?.certificate);
    if (layers.some((l) => l.on === true)) {
      if (listed) hit(layers.some((l) => l.on === true && l.land?.certificate) ? "per the certificate" : "on the map");
      else open(council);
    } else if (layers.some((l) => l.on === null)) open(c.unread ? c.unread : layers.some((l) => l.on === null && l.land?.status === "found") ? "the map shows it without a level: check the s10.7 certificate" : NOT_READ);
    else if (c.partial && !certified) open("the map can miss affected land: confirm via the s10.7 certificate");
  }
  return out;
}

export const listOf = (xs: readonly ExclusionFinding[]): string => xs.map((x) => x.text).join(", ");

/** The chapter's excluded land as a test. A person's tick covers what the maps can't answer, never what applies. */
export function chapterTest(rule: Rule, site: PathwaySite, confirmed: boolean): PathwayTest {
  const { applied, unchecked } = chapterExclusions(rule, site);
  const checked = !unchecked.length || site.permission?.confirmed === true;
  return {
    id: rule.id,
    label: rule.label,
    measure: "land",
    kind: rule.kind,
    result: applied.length ? "fail" : confirmed && checked ? "pass" : "unconfirmed",
    detail: applied.length ? `Excluded: ${listOf(applied)}` : unchecked.length ? (checked ? "None found; the rest checked by hand" : `Not all checked: ${listOf(unchecked)}`) : "None apply",
    margin: null,
    clause: `${rule.instrument} ${rule.clause}`,
    note: rule.note ?? null,
  };
}

export type PermissionAnswer = {
  value: "Permitted" | "Prohibited" | "Check";
  via: "lep" | "sepp" | "certificate" | null;
  confirmed: boolean;
  result: TestResult;
  /** The answer in words, e.g. "Permitted via Housing SEPP s 166 – Unconfirmed (exclusions not all checked: …)". */
  detail: string;
  clause: string;
  /** What the site stores beside the answer. */
  source: string;
  note: string | null;
  /** s 164 land at the site, and what couldn't be checked; empty where s 166 wasn't needed. */
  excluded: ExclusionFinding[];
  unchecked: ExclusionFinding[];
  /** What the s10.7 certificate says, where it disagrees. */
  differs: string | null;
};

export type PermissionInput = Pick<PathwaySite, "zone" | "form" | "land" | "lga" | "permission"> & { pack: RulePack | null; /** The pack was chosen from the LEP's own map. */ fromMap: boolean };

/** Null only where nothing answers: no pack and a zone s 166 doesn't cover. */
export function permissionOf(x: PermissionInput, pathway: PathwayId, today: string): PermissionAnswer | null {
  const p = permissionFor(x.pack?.pathways[pathway], x.form);
  const dual = pathway === "dual_occ" || pathway === "dual_occ_torrens";
  const covered = x.zone === SEPP_ZONE && pathway !== "kdr";
  const cert = dual ? (x.permission?.certificate ?? null) : null;
  const none = { excluded: [], unchecked: [], differs: null };
  const certSource = "Section 10.7 certificate";
  if (!p && !covered) {
    return cert ? { ...none, value: cert, via: "certificate", confirmed: true, result: cert === "Permitted" ? "pass" : "fail", detail: `${cert} per the s10.7 certificate`, clause: certSource, source: certSource, note: null } : null;
  }
  const lepClause = p ? `${x.pack!.applies!.lep} ${p.clause}` : "the LEP's Land Use Table";
  const lepSource = p ? `From rule pack ${x.pack!.id}: ${lepClause}, checked ${dayText(x.pack!.checked)}` : "Not yet checked";

  if (p?.value === "Permitted") {
    const differs = cert === "Prohibited" ? "The s10.7 certificate says prohibited" : null;
    const ok = !differs && ((p.status === "Confirmed" && x.fromMap && !packExpired(x.pack!, today)) || cert === "Permitted");
    return { ...none, value: "Permitted", via: "lep", confirmed: ok, result: ok ? "pass" : "unconfirmed", detail: `Permitted by the LEP${differs ? `. ${differs}` : cert ? ", and the s10.7 certificate agrees" : ""}`, clause: lepClause, source: lepSource, note: p.note ?? null, differs };
  }

  if (covered) {
    const sepp = packById("STATE-LMR")!;
    const rule = ruleOf(sepp.id, "excluded_land");
    const { applied, unchecked } = chapterExclusions(rule, x);
    const base = { excluded: applied, unchecked, note: p?.note ?? null };
    if (!applied.length) {
      // Where the pack says it can't be relied on (a detached dual occupancy in Randwick), it's never confirmed.
      const reliable = !p?.unconfirmed;
      const checked = x.permission?.confirmed === true || cert === "Permitted" || (!!x.pack && !unchecked.length);
      const ok = reliable && checked && !packExpired(sepp, today);
      const open = !checked && unchecked.length ? ` (exclusions not all checked: ${listOf(unchecked)})` : "";
      const lead = reliable ? VIA_SEPP : p!.value === "Prohibited" ? `Prohibited by the LEP, possible under ${SEPP_166}` : `Attached or detached decides it: check the LEP, or ${SEPP_166}`;
      return { ...base, value: "Permitted", via: "sepp", confirmed: ok, result: ok ? "pass" : "unconfirmed", detail: `${lead}${ok ? "" : reliable || open ? ` – Unconfirmed${open}` : ""}`, clause: SEPP_166, source: `${VIA_SEPP} (Ch 6, s 164 exclusions checked against the maps): ${packSource(sepp, rule).split(", checked ")[0].replace(/^From rule pack /, "")}, checked ${dayText(rule.checked)}`, differs: null };
    }
    // Excluded from Chapter 6: only the LEP counts.
    const why = `${SEPP_166} doesn't apply (${listOf(applied)})`;
    if (cert === "Permitted") {
      const differs = p?.value === "Prohibited" ? "The s10.7 certificate says permitted" : null;
      return { ...base, value: differs ? "Check" : "Permitted", via: "certificate", confirmed: !differs, result: differs ? "unconfirmed" : "pass", detail: differs ? `${why}. Prohibited by the LEP. ${differs}` : `${why}. Permitted per the s10.7 certificate`, clause: certSource, source: certSource, differs };
    }
    const prohibited = p?.value === "Prohibited" || cert === "Prohibited";
    return { ...base, value: prohibited ? "Prohibited" : "Check", via: prohibited ? (p?.value === "Prohibited" ? "lep" : "certificate") : null, confirmed: prohibited, result: prohibited ? "fail" : "unconfirmed", detail: `${why}. ${p?.value === "Prohibited" ? "Prohibited by the LEP" : prohibited ? "Prohibited per the s10.7 certificate" : "Check the LEP's Land Use Table"}`, clause: lepClause, source: `${lepSource}. ${why}`, differs: null };
  }

  const prohibited = p!.value === "Prohibited";
  return { ...none, value: p!.value, via: "lep", confirmed: prohibited && p!.status === "Confirmed", result: prohibited ? "fail" : "unconfirmed", detail: prohibited ? "Prohibited by the LEP" : "Check the LEP's Land Use Table", clause: lepClause, source: lepSource, note: p!.note ?? null };
}
