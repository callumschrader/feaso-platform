/**
 * Does the precedents log disagree with the Inner West pack's lot pattern
 * limits (Package C2b, owner's decision 3)? The pack stays as it is: an Admin
 * is shown the smaller approved lots and decides whether to change the pack.
 * Pure, tested. The limits are read from the pack, never written here.
 */
import { ruleOf } from "../rules/packs.ts";
import type { Precedent } from "./precedents.ts";

export type PackPrompt = { area: number; frontage: number; smaller: { address: string; da: string | null; area: number | null; frontage: number | null }[] };

/** Approved semi-detached Torrens lots in Inner West smaller than the pack's area or frontage limit. */
export function packDisagreement(all: readonly Pick<Precedent, "address" | "da_number" | "council" | "pathway" | "outcome" | "lots">[]): PackPrompt | null {
  const min = (id: string): number => {
    const v = ruleOf("IW", id).value;
    if (v.type !== "text" || typeof v.min !== "number") throw new Error(`IW ${id} has no min`);
    return v.min;
  };
  const area = min("lot_pattern_area");
  const frontage = min("lot_pattern_frontage");
  const smaller = all
    .filter((p) => p.outcome === "approved" && p.pathway === "semi_torrens" && /inner west/i.test(p.council ?? ""))
    .flatMap((p) =>
      p.lots
        .filter((l) => (l.area_m2 !== null && l.area_m2 < area) || (l.frontage_m !== null && l.frontage_m < frontage))
        .map((l) => ({ address: p.address, da: p.da_number, area: l.area_m2, frontage: l.frontage_m })),
    );
  return smaller.length ? { area, frontage, smaller } : null;
}
