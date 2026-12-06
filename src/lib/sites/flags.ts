/**
 * Extra "Still to resolve" items, as the current tool listed them (pure,
 * tested). Used for saved results and for the live preview alike.
 */
import { money } from "./format.ts";
import type { StoredResults } from "./results.ts";

export function stillToResolve(researchStatus: string, results: StoredResults | null, inputs: Record<string, unknown>): string[] {
  const flags: string[] = [];
  const priceOverride = typeof inputs.priceOverride === "number" ? inputs.priceOverride : 0;
  if (researchStatus !== "done") flags.push("Address not yet researched");
  const a = results?.analysis;
  if (a && !a.comps.n && !priceOverride) flags.push("No sales evidence entered");
  const headroom = results?.summary?.landHeadroom ?? null;
  if (headroom !== null && headroom < 0) flags.push(`Purchase price is ${money(-headroom)} above the residual land value`);
  if (a && inputs.scenario !== "Sell both" && a.shortfall) flags.push(`Retained dwelling: ${money(a.shortfall)} of cost left in it`);
  return flags;
}
