/**
 * What a rule pack version would do to one site (Package D5d): before and
 * after, from its saved lookup. Pure, tested. No NSW or Claude calls, and
 * nothing is written.
 *
 *   now      what changes by itself the day the version starts
 *   acted    what changes only if someone then looks up again, accepts every
 *            difference, saves the new contributions and, with a pathway
 *            adopted, adopts it again. So it's the most the version could do.
 */
import type { PathwayEvaluation } from "../pathways/types.ts";
import { sydneyDay } from "../rules/label.ts";
import type { RulePack } from "../rules/types.ts";
import { packsOf } from "../rules/versions.ts";
import { heldKeys, planAdopt } from "./adopt.ts";
import { adoptedOf, configForSite } from "./adopted.ts";
import { siteSuburb } from "./contributions-plan.ts";
import { suggestedItems, totalOf } from "./contributions.ts";
import { devTypeOf } from "./dev-types.ts";
import { siteGates } from "./gates.ts";
import { contributionsPlanOf, coveringPackOf, packOffers, pathwayEvaluation, permissibilityOf } from "./pathways.ts";
import { evaluateSite, verdictFor } from "./results.ts";
import { packChanges, readProposals } from "./proposals.ts";
import { showValue } from "./to-resolve.ts";
import type { Json, SiteBundle } from "./types.ts";

export type Line = { what: string; was: string; now: string };
export type SiteImpact = {
  siteId: string;
  name: string;
  archived: boolean;
  /** `first`: it gains a pack; `same`: covered, and nothing moves; the last two aren't tested by a pack at all. */
  kind: "first" | "loses" | "changed" | "same" | "not_affected" | "cant_tell";
  why: string | null;
  now: Line[];
  acted: Line[];
  /** Planning tests that read the same before and after. */
  sameTests: number;
};

const money = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `$${Math.round(n).toLocaleString("en-AU")}`);
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${(n * 100).toFixed(1)}%`);
const STATE: Record<string, string> = { go: "Passes", marginal: "Marginal", "needs-certificate": "Needs a variation certificate", certificate: "Needs a variation certificate", "no-go": "Fails", "not-checked": "Couldn't check", "not-available": "Not available", pass: "Passes", fail: "Fails", variation: "Needs a variation", near: "Just misses", unconfirmed: "Passes, unconfirmed" };

/** The bundle as if these were the organisation's packs. */
export const withPacks = (bundle: SiteBundle, packs: readonly RulePack[]): SiteBundle => {
  const next = { ...bundle };
  if (packs.length) next.rulePacks = [...packs];
  else delete next.rulePacks;
  return next;
};

type Read = { ev: PathwayEvaluation | null; lines: Map<string, string>; tests: Map<string, string> };

function read(bundle: SiteBundle, now: Date): Read {
  const today = sydneyDay(now);
  const r = evaluateSite(bundle, now);
  const g = siteGates(bundle, r, today);
  const ev = g.evaluation;
  const p = permissibilityOf(bundle, today);
  const lines = new Map<string, string>();
  const tests = new Map<string, string>();
  lines.set("Permissibility", p ? p.detail : "Not worked out");
  if (ev?.state === "evaluated") {
    const name = (key: string) => ev.options.find((o) => o.key === key)?.label ?? key;
    lines.set("Recommended pathway", ev.ranking.length ? name(ev.ranking[0]) : "None ranked");
    lines.set("Ranking", ev.ranking.map(name).join(", ") || "None ranked");
    for (const o of ev.options) {
      lines.set(`${o.label}: result`, STATE[o.state] ?? o.state);
      for (const t of o.tests) tests.set(`${o.label}: ${t.label}`, `${STATE[t.result] ?? t.result}: ${t.detail}${t.ruleConfirmed === false ? " (rule unconfirmed)" : ""}`);
    }
  } else lines.set("Recommended pathway", "Not assessed: no rules for this site");
  const plan = contributionsPlanOf(bundle);
  lines.set("Contributions the plan charges", coveringPackOf(bundle) ? `${money(totalOf(suggestedItems(bundle, today).filter((i) => i.id !== "hpc")))}${plan?.charged.elsewhere ? " (under a plan these rules don't hold)" : plan?.open ? " (check which plan applies)" : plan?.chosen ? ` (${plan.chosen.label})` : ""}` : "Not known");
  lines.set("To resolve", String(g.resolve.items.length));
  lines.set("Verdict", verdictFor(r.summary, bundle.scenario?.mode ?? "full") ?? (r.status === "incomplete" ? "Incomplete" : "—"));
  lines.set("Margin on cost", pct(r.summary?.marginOnCost));
  lines.set("Max offer", money(r.summary?.residualLandValue));
  return { ev, lines, tests };
}

const diff = (a: Map<string, string>, b: Map<string, string>): Line[] => [...new Set([...a.keys(), ...b.keys()])].flatMap((what) => (a.get(what) === b.get(what) ? [] : [{ what, was: a.get(what) ?? "—", now: b.get(what) ?? "—" }]));

/** Everything the new pack offers taken up. Values an adopted pathway or an s10.7 set aren't offered, so they stay. */
function takenUp(before: SiteBundle, after: SiteBundle, now: Date): { bundle: SiteBundle; controls: Line[] } {
  const today = sydneyDay(now);
  const at = now.toISOString();
  const cfg = configForSite(after);
  const controls: Line[] = [];
  const next = { ...((after.site.controls ?? {}) as Record<string, Json>) };
  const had = new Map(packOffers(before, today).map((v) => [v.control, v.value]));
  const differs = new Map(packChanges(after, today).map((v) => [v.control, v.current]));
  const setHere = (k: string) => {
    const c = next[k] as { value?: unknown; none?: unknown } | undefined;
    return typeof c?.value === "number" || c?.none === true;
  };
  const refused = readProposals(after.planning?.proposals).filter((p) => p.outcome === "rejected");
  for (const v of packOffers(after, today)) {
    // Only what this version changes: a difference that was already there isn't its effect.
    if (had.get(v.control) === v.value || refused.some((p) => p.field === v.control && p.value === v.value)) continue;
    if (setHere(v.control) && !differs.has(v.control)) continue;
    const was = differs.get(v.control);
    controls.push({ what: cfg.controlLabels[v.control] ?? v.control, was: was === undefined ? "Blank" : was === null ? "No minimum" : showValue(v.control, was), now: showValue(v.control, v.value) });
    next[v.control] = { value: v.value, source: v.source, accepted: v.confirmed } as unknown as Json;
  }
  let bundle: SiteBundle = controls.length ? { ...after, site: { ...after.site, controls: next as Json } } : after;
  const adopted = adoptedOf(bundle);
  const ev = adopted ? pathwayEvaluation(bundle, today) : null;
  const again = adopted && ev?.state === "evaluated" && (ev.ranking.includes(adopted.key) || heldKeys(ev).includes(adopted.key)) ? planAdopt(bundle, ev, adopted.key, null, { userId: null, at }) : null;
  if (again) bundle = again.bundle;
  // New contributions, only where the council's own amount moved.
  const own = (b: SiteBundle) => totalOf(suggestedItems(b, today).filter((i) => i.id !== "hpc"));
  if (coveringPackOf(after) && bundle.scenario && (!coveringPackOf(before) || Math.abs(own(before) - own(after)) >= 1)) {
    const total = totalOf(suggestedItems(bundle, today));
    bundle = { ...bundle, scenario: { ...bundle.scenario, inputs: { ...((bundle.scenario.inputs ?? {}) as Record<string, Json>), contrib: total } as Json } };
  }
  return { bundle, controls };
}

/** `lep`: the pack's own, to say why a site in the council isn't affected. */
export function siteImpact(bundle: SiteBundle, packs: { before: readonly RulePack[]; after: readonly RulePack[]; packId: string }, now: Date): SiteImpact | null {
  const base = { siteId: bundle.site.id, name: bundle.site.name, archived: bundle.site.status === "not_proceeding", now: [], acted: [], sameTests: 0 };
  const [b, a] = [withPacks(bundle, packs.before), withPacks(bundle, packs.after)];
  const theirs = [...packsOf(b), ...packsOf(a)].filter((p) => p.id === packs.packId);
  const found = (bundle.planning?.step_planning as { found?: { council?: { value?: string | null } | null } } | null)?.found;
  if (!found) return { ...base, kind: "cant_tell", why: "Never looked up: look up planning first" };
  if (!theirs.some((p) => p.applies?.lep === (found.council?.value ?? bundle.site.council))) return null;
  if (devTypeOf(bundle) !== "duplex") return { ...base, kind: "not_affected", why: "Townhouses: rule packs cover two dwellings only" };
  const [pb, pa] = [coveringPackOf(b), coveringPackOf(a)];
  if (pb?.id !== packs.packId && pa?.id !== packs.packId) return { ...base, kind: "not_affected", why: `Not covered: ${bundle.site.zone ? `zoned ${bundle.site.zone}, or ` : ""}in an area this pack isn't for${siteSuburb(bundle) ? ` (${siteSuburb(bundle)})` : ""}` };
  const [rb, ra] = [read(b, now), read(a, now)];
  const tests = diff(rb.tests, ra.tests);
  const changes = [...diff(rb.lines, ra.lines), ...tests];
  const up = takenUp(b, a, now);
  const acted = [...up.controls, ...(up.bundle === a ? [] : diff(rb.lines, read(up.bundle, now).lines).filter((l) => ["Verdict", "Margin on cost", "Max offer", "To resolve"].includes(l.what)))];
  const kind = !pb ? "first" : !pa ? "loses" : changes.length || acted.length ? "changed" : "same";
  return { ...base, kind, why: kind === "first" ? "Gains council rules for the first time" : kind === "loses" ? "Goes back to having no council rules" : null, now: changes, acted, sameTests: [...ra.tests].filter(([k, v]) => rb.tests.get(k) === v).length };
}

const ORDER: SiteImpact["kind"][] = ["first", "loses", "changed", "cant_tell", "not_affected", "same"];
export const sortImpacts = (list: readonly SiteImpact[]): SiteImpact[] => [...list].sort((a, b) => Number(a.archived) - Number(b.archived) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.name.localeCompare(b.name));
