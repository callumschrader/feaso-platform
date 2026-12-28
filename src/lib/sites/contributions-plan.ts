/**
 * Which of the council's contributions plans a site is under (Package D5d):
 * the suburb from the lookup, the person's answer after checking the plan's
 * map, and what still has to be asked. Pure, tested. The rule itself is in
 * rules/contributions.ts.
 */
import { STREET_TYPES } from "../planning/address.ts";
import { suburbName } from "../research/suburbs.ts";
import { planView, type PlanAnswer, type PlanView } from "../rules/contributions.ts";
import type { RulePack } from "../rules/types.ts";
import { readFacts, writeFacts, type FactEntry } from "./facts.ts";
import type { SiteBundle, SiteRow } from "./types.ts";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const TYPES = new Set(Object.values(STREET_TYPES));

/** "43 PRINCE EDWARD AVENUE EARLWOOD" → "Earlwood": what follows the street's type. Null when there's no type to go by. */
export function suburbOfAddress(matched: string | null | undefined): string | null {
  const words = (matched ?? "").toUpperCase().trim().split(/\s+/);
  const at = words.findLastIndex((w, i) => i > 1 && TYPES.has(w));
  const rest = at > 0 ? words.slice(at + 1).join(" ") : "";
  return /^[A-Z][A-Z' -]+$/.test(rest) ? suburbName(rest) : null;
}

/** From the NSW boundaries, read with the lookup; for a lookup from before D5d, the official address it matched. Never the typed one. */
export function siteSuburb(bundle: Pick<SiteBundle, "planning">): string | null {
  const step = isObj(bundle.planning?.step_planning) ? bundle.planning.step_planning : {};
  const lookup = isObj(step.lookup) ? step.lookup : {};
  if (typeof lookup.suburb === "string" && lookup.suburb.trim()) return lookup.suburb.trim();
  return isObj(lookup.address) && lookup.address.status === "found" && typeof lookup.address.matched === "string" ? suburbOfAddress(lookup.address.matched) : null;
}

export function readPlanAnswer(site: Pick<SiteRow, "facts">): { answer: PlanAnswer; entry: FactEntry } | null {
  const entry = readFacts(site.facts).contributionsArea;
  const v = entry?.value;
  return entry && isObj(v) && typeof v.plan === "string" ? { answer: { plan: v.plan, suburb: typeof v.suburb === "string" ? v.suburb : null }, entry } : null;
}

export const sitePlan = (bundle: Pick<SiteBundle, "planning"> & { site: Pick<SiteRow, "facts"> }, pack: RulePack, zone: string): PlanView | null =>
  planView(pack, { suburb: siteSuburb(bundle), zone }, readPlanAnswer(bundle.site)?.answer ?? null);

/** The site with a person's answer: a plan's name and the day its map was checked. */
export function planAnswer(bundle: SiteBundle, view: PlanView | null, raw: unknown, ctx: { userId: string; at: string; today: string }): { ok: true; bundle: SiteBundle } | { ok: false; errors: string[] } {
  const r = isObj(raw) ? raw : {};
  const option = view?.options.find((o) => o.key === r.plan);
  const errors: string[] = [];
  if (!option) errors.push("Choose a plan from the list");
  const date = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !Number.isNaN(Date.parse(r.date)) && r.date <= ctx.today ? r.date : null;
  if (!date) errors.push("The day it was checked, today or earlier");
  if (!option || !date) return { ok: false, errors };
  const facts = readFacts(bundle.site.facts);
  facts.contributionsArea = { value: { plan: option.key, suburb: view!.suburb }, source: `The plan's map or the council, checked ${date}`, sourceUrl: null, authority: "user", accepted: true, runId: null, at: ctx.at, by: ctx.userId };
  return { ok: true, bundle: { ...bundle, site: { ...bundle.site, facts: writeFacts(facts) } } };
}
