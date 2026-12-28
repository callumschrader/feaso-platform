/**
 * The Spend usage report by Australian financial year (1 July to 30 June,
 * Sydney time): the year's range, monthly totals in US$ and A$, and the CSV
 * export. Pure, tested.
 *
 * A financial year is named by the calendar year it starts in: FY 2026 is
 * "2026–27", from 1 July 2026 00:00 to 1 July 2027 00:00 in Sydney. Sydney is
 * always on AEST (UTC+10) on 1 July (daylight saving runs October to April),
 * so the boundaries are fixed instants.
 */
import { sydneyMonth } from "./budget.ts";

export const REPORT_LABEL =
  "Usage report: costs calculated from usage at the stored exchange rate. Not a tax invoice; use your Anthropic invoices for tax records.";

/** The first financial year with paid calls (5c-1 was built in FY 2026–27). */
export const FIRST_FY = 2026;

export type ReportRow = {
  id: string;
  createdAt: string;
  siteId: string | null;
  byUserId: string | null;
  models: string[];
  unpriced: string[];
  kind: "research" | "paste_sales" | "document" | "council";
  status: "reserved" | "settled" | "released";
  notSettled: boolean;
  siteName: string | null;
  siteDeleted: boolean;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  searches: number;
  fetches: number;
  costUsd: number | null;
  rate: number | null;
  costAud: number | null;
  reservedAud: number;
  by: string | null;
};

export type MonthTotal = { month: string; label: string; calls: number; usd: number; aud: number; reservedAud: number };
export type YearTotals = { months: MonthTotal[]; total: Omit<MonthTotal, "month" | "label"> };

/** The financial year (by its starting calendar year) a moment falls in, in Sydney time. */
export function fyOf(at: Date): number {
  const [y, m] = sydneyMonth(at).split("-").map(Number);
  return m >= 7 ? y : y - 1;
}

/** "2026–27". */
export function fyLabel(fy: number): string {
  return `${fy}–${String((fy + 1) % 100).padStart(2, "0")}`;
}

/** [from, to) as ISO instants: 1 July 00:00 to the next 1 July 00:00, Sydney (AEST). */
export function fyRange(fy: number): { from: string; to: string } {
  return { from: new Date(`${fy}-07-01T00:00:00+10:00`).toISOString(), to: new Date(`${fy + 1}-07-01T00:00:00+10:00`).toISOString() };
}

/** The financial years to offer: FIRST_FY up to the current one, newest first. */
export function fyOptions(now: Date): number[] {
  const out: number[] = [];
  for (let fy = Math.max(FIRST_FY, fyOf(now)); fy >= FIRST_FY; fy--) out.push(fy);
  return out;
}

/** "?fy=2026" → 2026 if it's offered; otherwise the current financial year. */
export function parseFy(raw: unknown, now: Date): number {
  const v = Array.isArray(raw) ? raw[0] : raw;
  const n = typeof v === "string" && /^\d{4}$/.test(v) ? Number(v) : Number.NaN;
  return fyOptions(now).includes(n) ? n : fyOf(now);
}

const MONTHS = ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun"];
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** Twelve months (July to June) and the year: settled costs in US$ and A$, calls not released, and open reservations. */
export function yearTotals(rows: ReportRow[], fy: number): YearTotals {
  const months: MonthTotal[] = MONTHS.map((label, i) => {
    const y = i < 6 ? fy : fy + 1;
    const m = ((i + 6) % 12) + 1;
    return { month: `${y}-${String(m).padStart(2, "0")}`, label: `${label} ${y}`, calls: 0, usd: 0, aud: 0, reservedAud: 0 };
  });
  for (const r of rows) {
    const t = months.find((x) => x.month === sydneyMonth(new Date(r.createdAt)));
    if (!t) continue;
    if (r.status !== "released") t.calls++;
    if (r.status === "settled") {
      t.usd += r.costUsd ?? 0;
      t.aud += r.costAud ?? 0;
    }
    if (r.status === "reserved") t.reservedAud += r.reservedAud;
  }
  for (const t of months) {
    t.usd = r6(t.usd);
    t.aud = r4(t.aud);
    t.reservedAud = r4(t.reservedAud);
  }
  const total = months.reduce((a, t) => ({ calls: a.calls + t.calls, usd: a.usd + t.usd, aud: a.aud + t.aud, reservedAud: a.reservedAud + t.reservedAud }), {
    calls: 0,
    usd: 0,
    aud: 0,
    reservedAud: 0,
  });
  return { months, total: { calls: total.calls, usd: r6(total.usd), aud: r4(total.aud), reservedAud: r4(total.reservedAud) } };
}

export const KIND_LABEL = { research: "Research", paste_sales: "Paste extraction", document: "Document", council: "Council documents" } as const;

export function statusLabel(r: Pick<ReportRow, "status" | "notSettled" | "costAud" | "reservedAud">): string {
  if (r.status === "settled") return r.costAud !== null && r.costAud > r.reservedAud ? "Settled, over the estimate" : "Settled";
  if (r.status === "released") return "Released (no call made)";
  return r.notSettled ? "Not settled" : "Running";
}

const sydneyStamp = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Australia/Sydney",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "2026-12-08 21:30" in Sydney time. */
export function sydneyDateTime(iso: string): string {
  const p = Object.fromEntries(sydneyStamp.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/**
 * One CSV field. Quotes when needed, and stops a spreadsheet treating text as
 * a formula (a site name like "=HYPERLINK(…)" is prefixed with an apostrophe).
 */
export function csvField(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v;
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const line = (fields: (string | number | null | undefined)[]) => fields.map(csvField).join(",");

export const CSV_HEADER = [
  "Date/time (Sydney)",
  "Run kind",
  "Site",
  "Model",
  "Input tokens",
  "Output tokens",
  "Cache read tokens",
  "Cache write tokens",
  "Searches",
  "Fetches",
  "US$ cost",
  "Rate (A$ per US$)",
  "A$ cost",
  "Status",
  "Run by",
];

/** The export: the label, one row per paid call (oldest first), then the monthly summary. CRLF line ends, as RFC 4180. */
export function reportCsv(rows: ReportRow[], fy: number, orgName: string, generatedAt: Date): string {
  const totals = yearTotals(rows, fy);
  const sorted = [...rows].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const out: string[] = [
    line([REPORT_LABEL]),
    line([`${orgName}, financial year ${fyLabel(fy)} (1 July ${fy} to 30 June ${fy + 1}, Sydney time). Generated ${sydneyDateTime(generatedAt.toISOString())}.`]),
    "",
    line(CSV_HEADER),
    ...sorted.map((r) =>
      line([
        sydneyDateTime(r.createdAt),
        KIND_LABEL[r.kind],
        siteLabel(r),
        r.model,
        r.inputTokens,
        r.outputTokens,
        r.cacheReadTokens,
        r.cacheWriteTokens,
        r.searches,
        r.fetches,
        r.costUsd,
        r.rate,
        r.costAud,
        statusLabel(r),
        r.by,
      ]),
    ),
    "",
    line(["Monthly summary"]),
    line(["Month", "Paid calls", "US$ cost (settled)", "A$ cost (settled)", "A$ reserved, not settled"]),
    ...totals.months.map((t) => line([t.label, t.calls, t.usd, t.aud, t.reservedAud])),
    line([`Total ${fyLabel(fy)}`, totals.total.calls, totals.total.usd, totals.total.aud, totals.total.reservedAud]),
  ];
  return out.join("\r\n") + "\r\n";
}

export function reportFilename(fy: number): string {
  return `usage-report-FY${fyLabel(fy).replace("–", "-")}.csv`;
}

/**
 * Which site a spend row was for: its name; "[name] (deleted)" once the site is
 * deleted (api_usage.site_name keeps it); "Deleted site" for rows deleted
 * before the name was kept (or never tied to a site).
 */
export function siteLabel(r: Pick<ReportRow, "siteName" | "siteDeleted">): string {
  if (!r.siteDeleted) return r.siteName ?? "";
  return r.siteName ? `${r.siteName} (deleted)` : "Deleted site";
}
