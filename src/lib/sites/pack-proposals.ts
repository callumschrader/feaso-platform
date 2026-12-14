/**
 * Planning controls from the rule packs (pathway engine P2). Pure, tested.
 *
 * - Only two-dwelling sites in a zone the pack covers (R2 so far); the
 *   subdivision minimum only for Torrens title. Permissibility is never
 *   filled.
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
import { resolvePack, ruleApplies, type Form, type Jurisdiction } from "../rules/resolve.ts";
import type { PackControl, PathwayId, Rule, RulePack } from "../rules/types.ts";
import { valueOf } from "../rules/value.ts";
import { devTypeOf, productFromJson } from "./dev-types.ts";
import type { SiteBundle } from "./types.ts";

export type PackValue = { control: PackControl; value: number; rule: Rule; pack: RulePack; source: string; confirmed: boolean; note: string | null };

type Found = Pick<Interpreted, "council" | "localProvisions" | "zone" | "minSub"> & Partial<Pick<Interpreted, "areas">>;

export const zoneCode = (z: string | null | undefined) => z?.trim().split(/\s+/)[0]?.toUpperCase() ?? "";

/** "Attached side-by-side" → attached. Front-and-back could be either, so it's unknown. */
export function formOf(type: unknown): Form {
  return type === "Attached side-by-side" ? "attached" : type === "Detached side-by-side" ? "detached" : null;
}

export function jurisdictionOf(found: Found, address: string | null): Jurisdiction {
  return resolvePack({
    lep: found.council?.value ?? null,
    localProvisions: found.localProvisions?.value ?? null,
    fsrAreas: found.areas?.fsr ?? null,
    lotSizeAreas: found.areas?.lotSize ?? null,
    address,
  });
}

/** What the packs say about the site's controls, given a planning lookup. Empty when no pack covers it. */
export function packValues(found: Found, bundle: Pick<SiteBundle, "scenario" | "site">, cadastreArea: number | null, today: string): PackValue[] {
  if (devTypeOf(bundle) !== "duplex") return [];
  const j = jurisdictionOf(found, bundle.site.address);
  if (!j.pack) return [];
  const { pack } = j;
  if (!pack.applies!.zones.includes(zoneCode(found.zone?.value ?? bundle.site.zone))) return [];

  const product = productFromJson(bundle.scenario?.product, "duplex").stored;
  const pathway: PathwayId = product.title === "Torrens" ? "dual_occ_torrens" : "dual_occ";
  const siteArea = bundle.site.site_area_m2 ?? cadastreArea;
  const areaConfirmed = bundle.site.site_area_m2 !== null && bundle.site.site_area_accepted !== false;
  const out: PackValue[] = [];
  for (const id of pack.pathways[pathway]?.routes.DA?.rules ?? []) {
    const rule = pack.rules.find((r) => r.id === id)!;
    if (!rule.control || out.some((x) => x.control === rule.control) || !ruleApplies(rule, j, formOf(product.type))) continue;
    const value = valueOf(rule, { siteArea });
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
