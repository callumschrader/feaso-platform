/** The rule packs, loaded from packs/*.json (checked by packs.test.ts). Public planning rules: safe in the browser. */
import cbArea1 from "./packs/cb-area1.json" with { type: "json" };
import cbArea2 from "./packs/cb-area2.json" with { type: "json" };
import iw from "./packs/iw.json" with { type: "json" };
import lmr from "./packs/state-lmr.json" with { type: "json" };
import lrhdc from "./packs/state-lrhdc.json" with { type: "json" };
import randwick from "./packs/randwick.json" with { type: "json" };
import type { Rule, RulePack } from "./types.ts";

export const PACKS = [cbArea1, cbArea2, iw, randwick, lrhdc, lmr] as unknown as readonly RulePack[];

export const packById = (id: string): RulePack | null => PACKS.find((p) => p.id === id) ?? null;

/** A rule that must exist (a missing one is a programming error, caught by the tests). */
export function ruleOf(packId: string, ruleId: string): Rule {
  const r = packById(packId)?.rules.find((x) => x.id === ruleId);
  if (!r) throw new Error(`No rule ${ruleId} in ${packId}`);
  return r;
}

/** A plain number from a rule, for wording in the app. */
export function ruleNumber(packId: string, ruleId: string): number {
  const v = ruleOf(packId, ruleId).value;
  if (v.type !== "number") throw new Error(`${packId} ${ruleId} isn't a number`);
  return v.value;
}
