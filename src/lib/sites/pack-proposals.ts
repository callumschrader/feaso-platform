/**
 * Planning controls from the rule packs (pathway engine P2). Pure, tested.
 *
 * - Only two-dwelling sites in a zone the pack covers (R2 so far); the
 *   subdivision minimum only for Torrens title. Permissibility is worked
 *   out separately (permission.ts, D3).
 * - One value per control: where a pack sets one, it replaces the map's
 *   (cl 4.1A(5) applies despite the Lot Size Map, which stays a site fact).
 * - A Confirmed rule arrives ticked when the sub-area was read from the LEP's
 *   map (owner's decision, 14 Dec 2026). It arrives unticked when the rule is
 *   VERIFY, the pack is past its recheck-by date, the sub-area is only
 *   suggested by the suburb, or it was picked by a site area not yet
 *   confirmed. Values already on the site still wait for Accept or Reject.
 */
import type { Interpreted } from "../planning/interpret.ts";
import { packSource, ruleConfirmed } from "../rules/label.ts";
import type { PackBrief } from "../research/prompt.ts";
import { rulesDay } from "../rules/lodgement.ts";
import { inForce, resolvePack, routeRules, ruleApplies, type Form, type Jurisdiction, type Resolved } from "../rules/resolve.ts";
import type { PackControl, PathwayId, Rule, RulePack } from "../rules/types.ts";
import { packsOf } from "../rules/versions.ts";
import { chargedPack } from "../rules/contributions.ts";
import { levyText, ruleText, valueOf } from "../rules/value.ts";
import { readLodgement } from "./approvals.ts";
import { sitePlan } from "./contributions-plan.ts";
import { devTypeOf, productFromJson } from "./dev-types.ts";
import type { SiteBundle } from "./types.ts";

export type PackValue = { control: PackControl; value: number; rule: Rule; pack: RulePack; source: string; confirmed: boolean; note: string | null };

type Found = Pick<Interpreted, "council" | "localProvisions" | "zone" | "minSub"> & Partial<Pick<Interpreted, "areas" | "offLotSizeMap">>;

export const zoneCode = (z: string | null | undefined) => z?.trim().split(/\s+/)[0]?.toUpperCase() ?? "";

/** "Attached side-by-side" → attached. Front-and-back could be either, so it's unknown. */
export function formOf(type: unknown): Form {
  return type === "Attached side-by-side" ? "attached" : type === "Detached side-by-side" ? "detached" : null;
}

export function jurisdictionOf(found: Found, address: string | null, packs: readonly RulePack[]): Jurisdiction {
  return resolvePack(
    {
    lep: found.council?.value ?? null,
    localProvisions: found.localProvisions?.value ?? null,
    fsrAreas: found.areas?.fsr ?? null,
    lotSizeAreas: found.areas?.lotSize ?? null,
    address,
    },
    packs,
  );
}

/**
 * The rule pack covering the site, with the pathway its product follows: only
 * a two-dwelling site in a zone the pack has (R2 so far). Townhouses, other
 * zones and other councils have none, so research looks for their LEP
 * standards (owner's decision, 19 Dec 2026).
 */
function covering(found: Found, bundle: Pick<SiteBundle, "scenario" | "site" | "rulePacks">): { j: Resolved; pathway: PathwayId; form: Form } | null {
  if (devTypeOf(bundle) !== "duplex") return null;
  const j = jurisdictionOf(found, bundle.site.address, packsOf(bundle));
  if (!j.pack || !j.pack.applies!.zones.includes(zoneCode(found.zone?.value ?? bundle.site.zone))) return null;
  const product = productFromJson(bundle.scenario?.product, "duplex").stored;
  return { j, pathway: product.title === "Torrens" ? "dual_occ_torrens" : "dual_occ", form: formOf(product.type) };
}

/** What the packs say about the site's controls, given a planning lookup. Empty when no pack covers it. */
export function packValues(found: Found, bundle: Pick<SiteBundle, "scenario" | "site" | "rulePacks">, cadastreArea: number | null, today: string): PackValue[] {
  const c = covering(found, bundle);
  if (!c) return [];
  const { j, pathway, form } = c;
  const { pack } = j;
  const siteArea = bundle.site.site_area_m2 ?? cadastreArea;
  const areaConfirmed = bundle.site.site_area_m2 !== null && bundle.site.site_area_accepted !== false;
  const out: PackValue[] = [];
  const day = rulesDay(readLodgement(bundle), "DA", today);
  const frontage = bundle.site.frontage_m;
  for (const id of pack.pathways[pathway]?.routes.DA?.rules ?? []) {
    const rule = pack.rules.find((r) => r.id === id)!;
    if (!rule.control || !inForce(rule, day) || out.some((x) => x.control === rule.control) || !ruleApplies(rule, j, form)) continue;
    const value = valueOf(rule, { siteArea, frontage });
    if (value === null) continue;
    const byArea = rule.value.type === "bands";
    const notes = [
      rule.note,
      byArea && !areaConfirmed ? "The site area isn't confirmed yet: check this again once it is." : null,
      rule.control === "minSub" && found.minSub && found.minSub.value !== value ? `The Lot Size Map shows ${found.minSub.value.toLocaleString("en-AU")} m².` : null,
      j.note,
    ].filter(Boolean);
    out.push({
      control: rule.control,
      value,
      rule,
      pack,
      source: packSource(pack, rule),
      confirmed: j.fromMap && ruleConfirmed(pack, rule, today) && (!byArea || areaConfirmed),
      note: notes.length ? notes.join(" ") : null,
    });
  }
  return out;
}

export type PackNone = { control: "minSub"; pack: RulePack; source: string };

/**
 * Where the pack says land off the Lot Size Map has no minimum (Inner West
 * cl 4.1), and the map was read and doesn't show the site: "No minimum" (D3).
 * Only from a Confirmed rule whose sub-area was read from the map.
 */
export function packNone(found: Found, bundle: Pick<SiteBundle, "scenario" | "site" | "rulePacks">, today: string): PackNone | null {
  const c = found.offLotSizeMap ? covering(found, bundle) : null;
  if (!c || !c.j.fromMap) return null;
  const rule = routeRules(c.j.pack, c.j.pack.pathways[c.pathway]?.routes.DA?.rules ?? [], c.j, rulesDay(readLodgement(bundle), "DA", today)).find((r) => r.offMap === "none");
  return rule && ruleConfirmed(c.j.pack, rule, today) ? { control: "minSub", pack: c.j.pack, source: `${packSource(c.j.pack, rule)}: not on the Lot Size Map` } : null;
}

const GAP_LABEL: Record<PackControl, string> = { minLot: "Minimum lot size", minFront: "Minimum frontage", maxFSR: "FSR", minSub: "Minimum subdivision lot size" };

/**
 * For research (5c-2.8): what the pack covering the site already has, so the
 * planning call doesn't look for it, and what a person still has to confirm
 * because neither the pack nor the map gives it. Null when no pack covers it.
 */
export function packForResearch(
  found: (Found & Partial<Pick<Interpreted, "maxFSR">>) | null | undefined,
  /** `planning`: the lookup itself, for the suburb a contributions plan goes by (D5d). */
  bundle: Pick<SiteBundle, "scenario" | "site" | "rulePacks" | "planning">,
  cadastreArea: number | null,
  today: string,
): { brief: PackBrief; gaps: string[] } | null {
  const c = found ? covering(found, bundle) : null;
  if (!found || !c) return null;
  const { j, pathway, form } = c;
  const { pack } = j;
  const rules = routeRules(pack, pack.pathways[pathway]?.routes.DA?.rules ?? [], j, rulesDay(readLodgement(bundle), "DA", today)).filter((r) => !r.when?.form || !form || r.when.form === form);
  const values = packValues(found, bundle, cadastreArea, today);
  const charged = chargedPack(pack, sitePlan(bundle, pack, zoneCode(found.zone?.value ?? bundle.site.zone))?.charged);
  const confirm = `isn't in the rule pack (${pack.id}) or on the map. Confirm it in the LEP or with the council.`;
  const missing = (["minLot", "minFront", "maxFSR", "minSub"] as const).filter((k) => {
    if (values.some((v) => v.control === k)) return false;
    if (k === "maxFSR") return !found.maxFSR;
    // The subdivision minimum matters for Torrens only, and a pack may say land off the map has none.
    if (k === "minSub") return pathway === "dual_occ_torrens" && !found.minSub && !rules.some((r) => r.measure === "lot");
    return true;
  });
  return {
    brief: {
      id: pack.id,
      name: pack.name,
      checked: pack.checked,
      rules: rules.map((r) => ({ label: r.label, value: ruleText(r), clause: `${r.instrument} ${r.clause}`, status: r.status, ...(r.note ? { note: r.note } : {}) })),
      notCovered: pack.gaps.filter((g) => !/^Zones other than/.test(g)),
      contributions: charged.contributions.map(({ label, perAdditionalDwelling, percentOfCost, status, note }) => ({ label, perAdditionalDwelling, ...(percentOfCost ? { levy: levyText(percentOfCost) } : {}), status, note })),
      ...(pack.covered ? { covered: pack.covered } : {}),
    },
    gaps: [
      ...missing.map((k) => `${GAP_LABEL[k]}: ${confirm}`),
      ...rules.filter((r) => r.status === "VERIFY").map((r) => `${r.label}: unconfirmed in the rule pack (${pack.id}, ${r.instrument} ${r.clause}). Check it.`),
      ...(j.note ? [j.note] : []),
    ],
  };
}
