/**
 * The monthly research budget (Phase 5c-1): limits, parsing the Admin's
 * settings, the month summary, and what each role is told. Pure, tested; used
 * by the browser form and the server alike, so no imports.
 *
 * The thresholds match public.spend_band() in migration
 * 20261208102218_spend_cap.sql: "near" from 80% of the cap, "used" at 100%.
 * A cap of A$0 means research is switched off ("used").
 */

export const CAP_MIN_AUD = 0;
export const CAP_MAX_AUD = 1000;
export const RATE_MIN = 1.0;
export const RATE_MAX = 2.5;
export const NEAR_FRACTION = 0.8;
/** A reservation left open this long is a run that died without settling. */
export const STALE_RESERVATION_MINUTES = 6;

export type Band = "ok" | "near" | "used";

type Parsed = { ok: true; value: number } | { ok: false; error: string };

const asText = (raw: unknown) =>
  typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim().replace(/^A?\$/i, "").replace(/,/g, "").trim() : "";

/** "100", "$1,000" or 100 → whole dollars, A$0 to A$1,000 (owner decision, 5c Q8). */
export function parseCap(raw: unknown): Parsed {
  const text = asText(raw);
  const value = text === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(value)) return { ok: false, error: "Monthly budget: enter a whole number of dollars, e.g. 100" };
  if (!Number.isInteger(value)) return { ok: false, error: "Monthly budget: use whole dollars" };
  if (value < CAP_MIN_AUD || value > CAP_MAX_AUD) return { ok: false, error: `Monthly budget: must be between A$${CAP_MIN_AUD} and A$${CAP_MAX_AUD.toLocaleString("en-AU")}` };
  return { ok: true, value };
}

/** A$ per US$, 1.0 to 2.5, up to 4 decimal places. */
export function parseRate(raw: unknown): Parsed {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  const value = text === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(value)) return { ok: false, error: "Exchange rate: enter a number, e.g. 1.55" };
  if (value < RATE_MIN || value > RATE_MAX) return { ok: false, error: `Exchange rate: must be between ${RATE_MIN.toFixed(1)} and ${RATE_MAX.toFixed(1)}` };
  if (Math.abs(value * 1e4 - Math.round(value * 1e4)) > 1e-6) return { ok: false, error: "Exchange rate: use at most 4 decimal places" };
  return { ok: true, value: Math.round(value * 1e4) / 1e4 };
}

export function bandFor(spentAud: number, capAud: number): Band {
  if (spentAud >= capAud) return "used";
  if (spentAud >= NEAR_FRACTION * capAud) return "near";
  return "ok";
}

export type UsageRow = {
  status: "reserved" | "settled" | "released";
  reserved_aud: number;
  cost_aud: number | null;
  created_at: string;
};

export type MonthSummary = {
  settledAud: number;
  reservedAud: number;
  /** settled + open reservations: what the cap is checked against. */
  totalAud: number;
  capAud: number;
  remainingAud: number;
  fraction: number;
  band: Band;
  runs: number;
  /** Open reservations older than STALE_RESERVATION_MINUTES (still counted in full). */
  notSettled: number;
};

/** "2026-12" for a moment, in Sydney time. */
export function sydneyMonth(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", year: "numeric", month: "2-digit" }).formatToParts(at);
  const y = parts.find((p) => p.type === "year")!.value;
  const m = parts.find((p) => p.type === "month")!.value;
  return `${y}-${m}`;
}

const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** This Sydney month's spend, from api_usage rows (any month's rows may be passed; others are ignored). */
export function summariseMonth(rows: UsageRow[], capAud: number, now: Date): MonthSummary {
  const month = sydneyMonth(now);
  let settled = 0;
  let reserved = 0;
  let runs = 0;
  let notSettled = 0;
  for (const r of rows) {
    if (sydneyMonth(new Date(r.created_at)) !== month) continue;
    if (r.status === "settled") settled += Number(r.cost_aud ?? 0);
    if (r.status === "reserved") {
      reserved += Number(r.reserved_aud);
      if (isStale(r, now)) notSettled++;
    }
    if (r.status !== "released") runs++;
  }
  const total = round4(settled + reserved);
  return {
    settledAud: round4(settled),
    reservedAud: round4(reserved),
    totalAud: total,
    capAud,
    remainingAud: round4(Math.max(0, capAud - total)),
    fraction: capAud > 0 ? total / capAud : 1,
    band: bandFor(total, capAud),
    runs,
    notSettled,
  };
}

export function isStale(r: Pick<UsageRow, "status" | "created_at">, now: Date): boolean {
  return r.status === "reserved" && now.getTime() - new Date(r.created_at).getTime() > STALE_RESERVATION_MINUTES * 60_000;
}

/** What Analysts (and Admins outside the Spend page) are told. Never a figure. */
export function bandMessage(band: Band | null): string | null {
  if (band === "near") return "Near this month's research budget. Research may be refused before the month ends.";
  if (band === "used") return "This month's research budget is used. Research is paused until next month, or until an Admin raises the budget.";
  return null;
}

/** The person's own monthly limit: near it, or past it. Never a figure. */
export function userBandMessage(band: Band | null): string | null {
  if (band === "near") return "You're near your monthly research limit.";
  if (band === "used") return "You've reached your monthly research limit. Research is paused for you until next month, or until an Admin raises it.";
  return null;
}

/** What to say before a paid call, and whether it would certainly be refused. The organisation's budget running out matters to everyone, so it goes first. */
export function spendNotice(org: Band | null, mine: Band | null): { message: string | null; blocked: boolean } {
  const message = org === "used" ? bandMessage(org) : (mine === "used" ? userBandMessage(mine) : null) ?? bandMessage(org) ?? userBandMessage(mine);
  return { message, blocked: org === "used" || mine === "used" };
}

type Refused = { by: "user" | "organisation"; spentAud: number; capAud: number; userSpentAud: number; userLimitAud: number | null };

/** Why a paid call was refused: the person's own limit, or the organisation's budget. */
export function refusedMessage(isAdmin: boolean, r: Refused, neededAud: number): string {
  if (r.by !== "user") return refusalMessage(isAdmin, r.spentAud, r.capAud, neededAud);
  if (!isAdmin) return "You've reached your monthly research limit. Ask an Admin.";
  return `You've reached your own monthly limit: A$${r.userSpentAud.toFixed(2)} used of A$${(r.userLimitAud ?? 0).toFixed(0)}. Change it on Admin → Users, or wait until next month.`;
}

/** Shown when a reservation is refused. Analysts get no figures; Admins do. */
export function refusalMessage(isAdmin: boolean, spentAud: number, capAud: number, neededAud: number): string {
  if (!isAdmin) return "Not enough research budget left this month. Ask an Admin.";
  const left = Math.max(0, capAud - spentAud);
  return `Not enough research budget left this month: A$${left.toFixed(2)} of A$${capAud.toFixed(0)} left, and this needs up to A$${neededAud.toFixed(2)}. Raise the budget on Settings, or wait until next month.`;
}
