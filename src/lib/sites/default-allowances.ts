/**
 * Default allowances (Package D4): the organisation's own figures for an
 * "allow for it" choice, set by Admins on Admin → Settings. Pure, tested.
 *
 * They only pre-fill a choice a person then saves: nothing here changes a
 * site by itself, and with no default the figures start blank. One default
 * per type: a checklist item, or one kind of service on the easements item.
 * Stored in organisations.defaults.allowances. The engine request never reads
 * it, so no request hash moves.
 */
import { CHECKLIST_ITEMS } from "../engine/core/checklist.ts";
import { defaultPhase, MAX_RISK_MONTHS, PHASE_LABELS, RISK_PHASES, type RiskPhase } from "../engine/core/risk.ts";
import { ASSET_KINDS, ASSET_LABELS, type AssetKind } from "../documents/services.ts";
import type { Json } from "./types.ts";

export const SERVICES_ITEM = "Easements / Sydney Water sewer or stormwater assets";
const PREFIX = "services:";

export type DefaultAllowance = { type: string; description: string; cost: number; months: number; phase: RiskPhase };

/** What a default can be for, with its label. */
export const ALLOWANCE_TYPES: readonly { type: string; label: string }[] = CHECKLIST_ITEMS.flatMap((item) =>
  item === SERVICES_ITEM ? [{ type: item, label: `${item}: any` }, ...ASSET_KINDS.map((k) => ({ type: PREFIX + k, label: `Services: ${ASSET_LABELS[k].toLowerCase()}` }))] : [{ type: item, label: item }],
);
export const typeLabel = (type: string): string => ALLOWANCE_TYPES.find((t) => t.type === type)?.label ?? type;
export const MAX_COST = 100_000_000;
const DESCRIPTION_MAX = 200;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const number = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[\s,$]/g, "")) : NaN);

function parseOne(v: unknown): DefaultAllowance | string {
  if (!isObj(v) || !ALLOWANCE_TYPES.some((t) => t.type === v.type)) return "choose what it's for";
  const description = typeof v.description === "string" ? v.description.trim().replace(/\s+/g, " ") : "";
  const cost = number(v.cost);
  const months = number(v.months);
  const phase = RISK_PHASES.find((p) => p === v.phase);
  if (description.length < 3 || description.length > DESCRIPTION_MAX) return `describe it in 3 to ${DESCRIPTION_MAX} characters`;
  if (!Number.isInteger(cost) || cost < 0 || cost > MAX_COST) return "the cost must be whole dollars";
  if (!Number.isInteger(months) || months < 0 || months > MAX_RISK_MONTHS) return `the time must be whole months, up to ${MAX_RISK_MONTHS}`;
  if (cost === 0 && months === 0) return "enter a cost, a time or both";
  if (!phase) return "choose Approval or Construction";
  return { type: v.type as string, description, cost, months, phase };
}

/** The saved list. An entry that isn't valid is left out, never guessed at. */
export function readDefaultAllowances(orgDefaults: Json | undefined): DefaultAllowance[] {
  const list = isObj(orgDefaults) && Array.isArray(orgDefaults.allowances) ? orgDefaults.allowances : [];
  return list.map(parseOne).filter((d): d is DefaultAllowance => typeof d !== "string");
}

export function parseDefaultAllowances(raw: unknown): { ok: true; value: DefaultAllowance[] } | { ok: false; errors: string[] } {
  if (!Array.isArray(raw) || raw.length > ALLOWANCE_TYPES.length) return { ok: false, errors: ["The list isn't valid."] };
  const errors: string[] = [];
  const value: DefaultAllowance[] = [];
  raw.forEach((v, n) => {
    const d = parseOne(v);
    if (typeof d === "string") errors.push(`Row ${n + 1}: ${d}.`);
    else if (value.some((x) => x.type === d.type)) errors.push(`Row ${n + 1}: "${typeLabel(d.type)}" is already in the list.`);
    else value.push(d);
  });
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

export type Prefill = { cost: number; months: number; phase: RiskPhase; from: string };

/** The default for a checklist item, chosen by hand. */
export function prefillFor(defaults: readonly DefaultAllowance[], item: string): Prefill | null {
  const d = defaults.find((x) => x.type === item);
  return d ? { cost: d.cost, months: d.months, phase: d.phase, from: d.description } : null;
}

/**
 * The default for the services found on a BYDA plan: one per kind, else the
 * item's own. Costs add up; approvals run side by side, so the longest time
 * counts. Null when any kind has none: part of a cost would read as all of it.
 */
export function prefillForAssets(defaults: readonly DefaultAllowance[], kinds: readonly AssetKind[]): Prefill | null {
  const any = defaults.find((x) => x.type === SERVICES_ITEM);
  const found = [...new Set(kinds)].map((k) => defaults.find((x) => x.type === PREFIX + k) ?? any);
  if (!found.length || found.some((d) => !d)) return null;
  const used = [...new Set(found as DefaultAllowance[])];
  const costliest = used.reduce((a, b) => (b.cost > a.cost ? b : a));
  return { cost: used.reduce((t, d) => t + d.cost, 0), months: Math.max(...used.map((d) => d.months)), phase: costliest.phase, from: used.map((d) => d.description).join("; ") };
}

export const defaultText = (d: Pick<DefaultAllowance, "cost" | "months" | "phase">): string =>
  `${[d.cost > 0 && `$${d.cost.toLocaleString("en-AU")}`, d.months > 0 && `${d.months} month${d.months === 1 ? "" : "s"}`].filter(Boolean).join(" and ")} (${PHASE_LABELS[d.phase]})`;

export const phaseFor = (type: string): RiskPhase => defaultPhase(type);
