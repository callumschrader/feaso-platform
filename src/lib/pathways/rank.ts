/**
 * Orders the options that pass (P3): by residual land value at the target
 * margin, except that an option needing a variation goes below any option
 * without one that is within 10% of its value (pathway spec §5). Never by
 * floor area. Pure, tested.
 */
import type { PathwayOption, Unlock } from "./types.ts";

export const VARIATION_BAND = 0.1;

const rlv = (o: PathwayOption) => o.money!.rlv;

export function rankOptions(options: readonly PathwayOption[]): string[] {
  const left = options.filter((o) => o.rankable && !o.lotsOpen && o.money && (o.state === "go" || o.state === "marginal")).sort((a, b) => rlv(b) - rlv(a));
  const out: string[] = [];
  while (left.length) {
    const top = left[0];
    const clean = top.variation ? left.findIndex((o) => !o.variation && rlv(o) >= rlv(top) * (1 - VARIATION_BAND)) : 0;
    out.push(left.splice(Math.max(0, clean), 1)[0].key);
  }
  return out;
}

/** RLVs this close to the best one's are too close to call (owner, 27 Dec 2026). */
export const CLOSE_BAND = 0.02;

/** The best option and the ranked ones within 2% of its RLV; empty when nothing is that close. */
export function closeCalls(options: readonly PathwayOption[], ranking: readonly string[]): string[] {
  const of = (k: string) => rlv(options.find((o) => o.key === k)!);
  if (!ranking.length) return [];
  const top = of(ranking[0]);
  const near = ranking.filter((k) => Math.abs(of(k) - top) <= Math.abs(top) * CLOSE_BAND);
  return near.length > 1 ? near : [];
}

const total = (o: PathwayOption) => o.gfa.reduce((a, b) => a + b, 0);

/** Options that would beat the best one if an unconfirmed measurement, the LMR answer or a variation certificate came out right. */
export function unlocks(options: readonly PathwayOption[], best: PathwayOption | null): Unlock[] {
  if (!best?.money) return [];
  return options.flatMap((o): Unlock[] => {
    const near = o.state === "no-go" && o.binding[0]?.result === "near";
    if (!o.rankable || !o.money || !(near || o.lotsOpen || o.state === "not-checked" || o.state === "needs-certificate") || rlv(o) <= rlv(best)) return [];
    const why = o.lotsOpen ? `Its new lots aren't settled: ${o.lotsOpen}` : near ? `Needs a survey: ${o.binding.map((t) => `${t.label.toLowerCase()} ${t.detail}`).join("; ")}` : o.state === "needs-certificate" ? "Needs a variation certificate, which the council can refuse" : "Needs the low and mid-rise housing answer";
    return [{ key: o.key, label: o.label, why, addsRlv: rlv(o) - rlv(best), addsGfa: total(o) - total(best) }];
  });
}
