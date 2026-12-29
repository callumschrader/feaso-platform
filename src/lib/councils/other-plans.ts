/**
 * Contributions plans a draft's rules won't hold (Package D5d): what a person
 * says about each plan that's needed but not uploaded, and how that's written
 * into the pack. Pure, tested.
 *
 * Settled one way or the other before publishing: either the land it covers
 * is known, so a site there is asked which plan applies, or it has no bearing
 * on two dwellings, with the reason.
 */
import { stripContacts } from "../documents/money.ts";
import type { OtherPlan, RulePack } from "../rules/types.ts";
import type { Missing } from "./decided.ts";
import { samePlan } from "./identify.ts";

export type SettledPlan = OtherPlan & { /** Why it has no bearing; null when it's kept as another plan. */ none: string | null; by: string; at: string };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const words = (v: unknown, max: number) => (typeof v === "string" ? stripContacts(v.slice(0, max * 2), max) : "");
const items = (v: unknown, max: number): string[] => [...new Map((typeof v === "string" ? v.slice(0, 4000) : "").split(/[,\n]/).map((s) => s.replace(/\s+/g, " ").trim().slice(0, max)).filter(Boolean).map((s) => [s.toLowerCase(), s])).values()];

/** `raw`: `{ title, land, suburbs, part, zones, url }`, or `{ title, none: "why it doesn't matter" }`. */
export function parseSettled(raw: unknown, titles: readonly string[], who: { by: string; at: string }, known: { inside: readonly string[]; near: readonly string[] } | null = null): { ok: true; plan: SettledPlan } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error });
  const title = isObj(raw) ? titles.find((t) => t === raw.title) : undefined;
  if (!isObj(raw) || !title) return no("This has changed since the page was loaded. Reload and look again.");
  if ("none" in raw) {
    const none = words(raw.none, 300);
    return none.length < 3 ? no("Say why it has no bearing on two dwellings.") : { ok: true, plan: { title, land: null, suburbs: [], url: null, none, ...who } };
  }
  // Spelt as the State does: a site's suburb has to match, so a slip would hide the plan.
  const official = known && new Map([...known.inside, ...known.near].map((s) => [s.toLowerCase(), s]));
  const typed = items(raw.suburbs, 60);
  const strange = official ? typed.filter((s) => !official.has(s.toLowerCase())) : [];
  if (strange.length) return no(`${strange.slice(0, 5).join(", ")}: not a suburb in or beside this council. Check the spelling.`);
  const suburbs = typed.map((s) => official?.get(s.toLowerCase()) ?? s);
  if (!suburbs.length) return no("List the suburbs its land is in, with commas between them.");
  if (suburbs.length > 60) return no("Up to 60 suburbs.");
  const zones = items(raw.zones, 6).map((z) => z.toUpperCase());
  if (zones.some((z) => !/^[A-Z]{1,3}\d{0,2}$/.test(z))) return no("Give zones by their codes, such as E2 or R4.");
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  if (url && !(/^https?:\/\/[^\s]+$/i.test(url) && url.length <= 500)) return no("The web link should start with https://");
  return { ok: true, plan: { title, land: words(raw.land, 160) || null, suburbs, part: raw.part === true, ...(zones.length ? { zones } : {}), url: url || null, none: null, ...who } };
}

/** Anything malformed in the draft's row is dropped, so its plan is asked about again. */
export const readSettled = (v: unknown): SettledPlan[] => (Array.isArray(v) ? v.filter((p): p is SettledPlan => isObj(p) && typeof p.title === "string" && Array.isArray(p.suburbs) && (typeof p.none === "string" || p.suburbs.length > 0)) : []);

export type OtherPlans = { /** Written into the pack. */ kept: OtherPlan[]; /** Still to be settled. */ open: Missing[]; /** Settled as having no bearing. */ dropped: SettledPlan[] };

/** `held`: titles of the plans read into this draft; `base`: what the current pack already says. */
export function otherPlans(i: { missing: readonly Missing[]; settled: readonly SettledPlan[]; base: readonly OtherPlan[]; held: readonly string[] }): OtherPlans {
  const isHeld = (t: string) => i.held.some((h) => samePlan(h, t));
  const settled = i.settled.filter((s) => !isHeld(s.title));
  const same = (list: readonly { title: string }[], t: string) => list.some((s) => samePlan(s.title, t));
  const carried = i.base.filter((b) => !isHeld(b.title) && !same(settled, b.title));
  const kept = [...carried, ...settled.filter((s) => s.none === null)].map(({ title, land, suburbs, part, zones, url }): OtherPlan => ({ title, land, suburbs, ...(typeof part === "boolean" ? { part } : {}), ...(zones?.length ? { zones } : {}), url }));
  return { kept, open: i.missing.filter((m) => !same(settled, m.title) && !same(carried, m.title)), dropped: settled.filter((s) => s.none !== null) };
}

const GAP = "Different contributions plan, not in this pack: ";
const NOT_FOR = "Not for land under another plan: ";
const said = (o: OtherPlan) => {
  const land = o.land ?? (o.part ? `part of ${o.suburbs.join(", ")}` : null);
  return `${o.title}${land ? ` (${land})` : ""}`;
};

/** The pack saying which land its contributions aren't for: on each council levy's note, and as a gap. */
export function withOtherPlans(pack: RulePack, kept: readonly OtherPlan[]): RulePack {
  const { otherPlans: had, ...rest } = pack;
  if (!kept.length && !had) return pack;
  return {
    ...rest,
    gaps: [...rest.gaps.filter((g) => !g.startsWith(GAP)), ...kept.map((o) => `${GAP}${said(o)}`)],
    contributions: rest.contributions.map((c) => {
      if (c.id === "hpc") return c;
      const note = c.note.split(` ${NOT_FOR}`)[0].trim();
      return { ...c, note: kept.length ? `${note} ${NOT_FOR}${kept.map(said).join("; ")}.`.trim() : note };
    }),
    ...(kept.length ? { otherPlans: [...kept] } : {}),
  };
}
