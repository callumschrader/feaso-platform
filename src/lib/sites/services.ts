/**
 * Services and easements on Prior to offer (Package D4). Pure, tested: what
 * the BYDA responses and the contract show about the site, whether the BYDA
 * files are all reviewed, and the council's power pole check.
 *
 * The rows hold quotes from documents, so they go only to people who can read
 * the runs. The pole answer is a fact Viewers can read: an answer, a day and
 * whether an allowance was made; never a quote.
 */
import type { ChecklistEntry } from "../engine/core/checklist.ts";
import { allowanceOf, defaultPhase, MAX_RISK_MONTHS, RISK_PHASES } from "../engine/core/risk.ts";
import { affectsSite, type Asset } from "../documents/services.ts";
import { MAX_COST, SERVICES_ITEM } from "./default-allowances.ts";
import { openFindings, readStepDocument, reviewDone, type StepDocument } from "./document-review.ts";
import { latestRuns } from "./documents-view.ts";
import { readChecks } from "./engine-request.ts";
import { POLE_ANSWERS, readFacts, readPole, writeFacts, type PoleAnswer } from "./facts.ts";
import type { Json, SiteBundle } from "./types.ts";

export const BYDA_URL = "https://www.byda.com.au";
export const BYDA_HINT = "Use the site's address and Lot/DP, and choose a planning/design enquiry, not excavation. Upload every file you get back.";
export const BYDA_ITEM = "Dial Before You Dig";

export type ServiceRow = { key: string; from: string; text: string; page: number; quote: string; reviewed: boolean; runId: string; onSite: boolean };

const FROM = { easement: "Easement on title", sewer: "Sewer diagram", restriction: "Restriction on title" } as const;
const isTitle = (t: string): t is keyof typeof FROM => t in FROM;
const settled = (s: StepDocument) => reviewDone(s) || openFindings(s) === 0;

function readings(bundle: Pick<SiteBundle, "documentRuns">): { runId: string; step: StepDocument & { output: NonNullable<StepDocument["output"]> } }[] {
  return [...latestRuns(bundle.documentRuns ?? []).values()].flatMap((r) => {
    const step = readStepDocument(r.step_document);
    return step?.output ? [{ runId: r.id, step: { ...step, output: step.output } }] : [];
  });
}

/** Every service, easement and restriction the latest readings show: those in the site or on its boundary first. */
export function serviceRows(bundle: Pick<SiteBundle, "documentRuns">): ServiceRow[] {
  const rows = readings(bundle).flatMap(({ runId, step }) =>
    step.output.findings.flatMap((f, n): ServiceRow[] => {
      const base = { key: `${runId}:${n}`, page: f.page, quote: f.quote, reviewed: settled(step), runId };
      if (f.topic === "utility") return [{ ...base, from: "BYDA response", text: f.detail, onSite: !!f.asset && affectsSite(f.asset) }];
      return isTitle(f.topic) ? [{ ...base, from: FROM[f.topic], text: f.detail || (f.status === "affected" ? "Affected" : "Nothing shown"), onSite: f.status === "affected" }] : [];
    }),
  );
  return rows.sort((a, b) => Number(b.onSite) - Number(a.onSite));
}

/** The BYDA files read, and how many still need a review. */
export function bydaState(bundle: Pick<SiteBundle, "documentRuns">): { read: number; open: number; owners: string[] } {
  const steps = readings(bundle).filter((r) => r.step.kind === "byda").map((r) => r.step);
  return { read: steps.length, open: steps.filter((s) => !settled(s)).length, owners: [...new Set(steps.flatMap((s) => s.output.owner ?? []))].sort() };
}

export type PoleReading = { suggest: PoleAnswer | null; text: string };

/** What the plans suggest for "a power pole within N metres". Never "no" for a plan that shows none: many don't draw poles. */
export function poleReading(bundle: Pick<SiteBundle, "documentRuns">, withinM: number): PoleReading | null {
  const all = readings(bundle).filter((r) => r.step.kind === "byda");
  if (!all.length) return null;
  const poles = all.flatMap((r) => r.step.output.findings.flatMap((f): Asset[] => (f.asset?.kind === "pole" ? [f.asset] : [])));
  const near = poles.filter((p) => p.sameSide !== false);
  if (near.some((p) => p.distanceM !== null && p.distanceM <= withinM)) return { suggest: "yes", text: `A pole is shown within ${withinM} m, by a distance printed on the plan` };
  if (near.some((p) => p.distanceM === null)) return { suggest: null, text: "A pole is shown with no distance printed: measure it on site" };
  if (near.length) return { suggest: null, text: `The poles shown are more than ${withinM} m away, by the distances printed: check on site for others` };
  return { suggest: null, text: poles.length ? "Only poles on the other side of the street are shown: check on site" : "No pole is shown. Plans often leave poles out, so check on site" };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const NOTE_MAX = 1000;

export type ServicesPlan = { ok: true; patch: Record<string, unknown>; bundle: SiteBundle; notes: string[] } | { ok: false; errors: string[] };

/** Records the pole answer, with an allowance on the services item when one is given. */
export function planPole(bundle: SiteBundle, raw: unknown, ctx: { userId: string; at: string; today: string }): ServicesPlan {
  const r = isObj(raw) ? raw : {};
  const errors: string[] = [];
  const answer = POLE_ANSWERS.find((a) => a === r.answer);
  if (!answer) errors.push("Choose Yes, No or Not known");
  const date = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date <= ctx.today ? r.date : null;
  if (!date) errors.push("The day it was checked, today or earlier");
  const amount = (v: unknown, name: string, max: number) => {
    const n = v === null || v === undefined || v === "" ? 0 : typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[\s,$]/g, "")) : NaN;
    if (Number.isInteger(n) && n >= 0 && n <= max) return n;
    errors.push(`${name} must be a whole number, up to ${max.toLocaleString("en-AU")}`);
    return 0;
  };
  const cost = answer === "yes" ? amount(r.cost, "Cost", MAX_COST) : 0;
  const months = answer === "yes" ? amount(r.months, "Time", MAX_RISK_MONTHS) : 0;
  if (errors.length) return { ok: false, errors };

  const facts = readFacts(bundle.site.facts);
  const had = readPole(bundle.site);
  const already = had?.allowed === true;
  const wants = cost > 0 || months > 0;
  if (already && wants) return { ok: false, errors: [`The allowance for the pole is already on "${SERVICES_ITEM}". Change it there`] };
  const patch: Record<string, unknown> = {};
  const notes: string[] = [];
  let allowed = answer === "yes" && already;
  if (wants) {
    const checks = readChecks(bundle.site.checks);
    const was = checks[SERVICES_ITEM];
    const note = "Power pole near the site: allow to put the overhead feed underground.";
    const n = [was?.n?.trim(), note].filter(Boolean).join(" ").slice(0, NOTE_MAX);
    const allowance = allowanceOf(SERVICES_ITEM, was);
    let entry: ChecklistEntry;
    if (was?.s === "Issue" && !allowance) {
      entry = { ...was, n };
      notes.push("The item is a deal-breaker, so only its note changes.");
    } else if (allowance) {
      // Approvals run side by side; costs add up.
      const time = Math.max(allowance.months, months);
      entry = { s: "Issue", sev: "allow", n, cost: allowance.cost + cost, months: time, phase: allowance.phase };
      notes.push(`Added to the allowance already on "${SERVICES_ITEM}", which then needs firming up again.`);
    } else {
      entry = { s: "Issue", sev: "allow", n, cost, months, phase: RISK_PHASES.find((p) => p === r.phase) ?? defaultPhase(SERVICES_ITEM) };
    }
    patch.checks = { ...checks, [SERVICES_ITEM]: entry };
    allowed = true;
  } else if (already && answer !== "yes") notes.push(`"${SERVICES_ITEM}" still carries the pole's allowance: change it there.`);
  facts.services = { value: { pole: { answer: answer!, date, allowed } } as unknown as Json, source: `Entered by hand, checked ${date}`, sourceUrl: null, authority: "user", accepted: true, runId: null, at: ctx.at, by: ctx.userId };
  patch.facts = writeFacts(facts);
  return { ok: true, patch, bundle: { ...bundle, site: { ...bundle.site, ...patch } as SiteBundle["site"] }, notes };
}

/** Ticks off the checklist's Before You Dig item once every file read has been reviewed. */
export function planBydaDone(bundle: SiteBundle, today: string): ServicesPlan {
  const s = bydaState(bundle);
  if (!s.read) return { ok: false, errors: ["No BYDA response has been read yet"] };
  if (s.open) return { ok: false, errors: ["Review every BYDA response first"] };
  const checks = readChecks(bundle.site.checks);
  if (checks[BYDA_ITEM]?.s === "Issue") return { ok: false, errors: ["This item is marked as an issue: change it on Site and planning"] };
  const n = `BYDA responses reviewed ${today}${s.owners.length ? `: ${s.owners.join(", ")}` : ""}.`.slice(0, NOTE_MAX);
  const patch = { checks: { ...checks, [BYDA_ITEM]: { s: "Clear / complies", n } } };
  return { ok: true, patch, bundle: { ...bundle, site: { ...bundle.site, ...patch } as SiteBundle["site"] }, notes: [] };
}
