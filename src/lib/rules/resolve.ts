/**
 * Which rule pack covers a site (pathway engine P2). Pure, tested.
 *
 * Canterbury-Bankstown: the LEP's Clause Application Map area (Area 1 or 2).
 * Inner West: one pack; its rules are picked by the FSR Map and Lot Size Map
 * area labels. The suburb is only a fallback when the FSR Map couldn't be
 * read, and nothing that rests on it is ever confirmed.
 */
import type { Pathway, Permission, Rule, RulePack } from "./types.ts";

/** An area on an LEP map ("Area 7"), or only its clause where the service gives no label. */
export type MapArea = { label: string | null; clause: string };

export type Where = {
  /** The LEP, e.g. "Inner West LEP 2022". */
  lep: string | null;
  /** The Clause Application Map area, read from the map. */
  localProvisions: string | null;
  /** Areas at the site; null when the map couldn't be read. */
  fsrAreas: readonly MapArea[] | null;
  lotSizeAreas: readonly MapArea[] | null;
  /** The address, for the suburb fallback. */
  address: string | null;
};

export type Resolved = {
  pack: RulePack;
  /** False when the sub-area is missing or only suggested by the suburb. */
  fromMap: boolean;
  fsrAreas: string[];
  lotSizeAreas: string[];
  note: string | null;
};

export type Jurisdiction = Resolved | { pack: null; reason: string };

const squash = (s: string) => s.toLowerCase().replace(/clause|[()\s]/g, "");

/** Area names at the site; an unlabelled area is named by its clause, from the pack's data. */
function names(pack: RulePack, layer: "fsr" | "lotSize", areas: readonly MapArea[] | null): string[] {
  const out = (areas ?? []).flatMap((a) => {
    const name = a.label ?? pack.mapAreaByClause?.find((m) => m.layer === layer && squash(m.clause) === squash(a.clause))?.area;
    return name ? [name] : [];
  });
  return [...new Set(out)];
}

/** True when the address is in the suburb ("10 Cary St, Marrickville NSW 2204"). */
function inSuburb(address: string, suburb: string): boolean {
  const a = address
    .replace(/\b(nsw|australia|\d{4})\b|,/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return a.endsWith(` ${suburb.toLowerCase()}`);
}

/** `packs`: the site's own (packsOf), never the built-in list by default. */
export function resolvePack(w: Where, packs: readonly RulePack[]): Jurisdiction {
  if (!w.lep) return { pack: null, reason: "The LEP isn't known, so no rule pack could be chosen." };
  const forLep = packs.filter((p) => p.applies?.lep === w.lep);
  if (!forLep.length) return { pack: null, reason: `No rule pack for ${w.lep} yet. Its controls come from the maps and research only.` };
  const pack = forLep.find((p) => !p.applies!.localProvisions || p.applies!.localProvisions === w.localProvisions);
  if (!pack) {
    return {
      pack: null,
      reason: w.localProvisions ? `No rule pack for ${w.lep}, ${w.localProvisions}.` : `${w.lep} has different rules by Clause Application area, and this site's area isn't known. Look up again.`,
    };
  }
  const fsrAreas = names(pack, "fsr", w.fsrAreas);
  const lotSizeAreas = names(pack, "lotSize", w.lotSizeAreas);
  // A pack with no map-area rules (Randwick) is chosen by its LEP alone.
  const byArea = pack.rules.some((r) => r.when?.fsrMapArea || r.when?.lotSizeMapArea);
  if (pack.applies!.localProvisions || !byArea || w.fsrAreas) return { pack, fromMap: true, fsrAreas, lotSizeAreas, note: null };
  const fb = pack.suburbFallback;
  const suburb = fb && w.address ? fb.suburbs.find((s) => inSuburb(w.address!, s)) : undefined;
  return {
    pack,
    fromMap: false,
    fsrAreas: suburb ? [fb!.fsrMapArea] : [],
    lotSizeAreas,
    note: suburb
      ? `The FSR Map couldn't be read. ${suburb} suggests ${fb!.fsrMapArea} (${fb!.label}), unconfirmed: look up again.`
      : "The FSR Map couldn't be read, so the site's FSR area isn't known. Look up again.",
  };
}

/** Whether a rule is the one for an application lodged on this day (YYYY-MM-DD). */
export const inForce = (rule: Pick<Rule, "lodged">, day: string): boolean => !(rule.lodged?.from && day < rule.lodged.from) && !(rule.lodged?.before && day >= rule.lodged.before);

/** A route's rules at the site for an application lodged on `day`, for every form, without those another rule in the route displaces. */
export function routeRules(pack: RulePack, ids: readonly string[], at: Pick<Resolved, "fsrAreas" | "lotSizeAreas">, day: string): Rule[] {
  const here = ids.map((id) => pack.rules.find((r) => r.id === id)!).filter((r) => inForce(r, day) && ruleApplies({ ...r, when: r.when && { ...r.when, form: undefined } }, at, null));
  return here.filter((r) => !r.unless?.some((id) => here.some((x) => x.id === id)));
}

export type Form = "attached" | "detached" | null;

/** Whether the pathway is permitted for this form. Where the two forms differ and it isn't known which, that decides it. */
export function permissionFor(pathway: Pathway | undefined, form: Form): Permission | undefined {
  const { permission, detachedPermission } = pathway ?? {};
  if (!permission || !detachedPermission || form === "attached") return permission;
  return form === "detached" ? detachedPermission : { value: "Check", clause: permission.clause, status: "VERIFY", unconfirmed: true, note: "The LEP permits an attached dual occupancy and prohibits a detached one, so whether this product counts as attached decides it." };
}

/** Whether a rule's conditions hold; an unknown form matches no form-specific rule. */
export function ruleApplies(rule: Rule, at: Pick<Resolved, "fsrAreas" | "lotSizeAreas">, form: Form): boolean {
  const w = rule.when;
  if (!w) return true;
  if (w.form && w.form !== form) return false;
  if (w.fsrMapArea && !w.fsrMapArea.some((a) => at.fsrAreas.includes(a))) return false;
  if (w.lotSizeMapArea && !w.lotSizeMapArea.some((a) => at.lotSizeAreas.includes(a))) return false;
  return true;
}
