/**
 * In-app feedback: the choices, what is captured with it, checks and the
 * Admin's filters. Pure, tested; used by the browser and the server alike.
 * Labels only are imported, so the header's form stays small.
 */
import { safeNextPath } from "../auth/paths.ts";
import { isFullStep, STEP_LABELS } from "../sites/routes.ts";

export const TYPES = ["bug", "idea", "question"] as const;
export const IMPORTANCES = ["blocks", "annoying", "nice"] as const;
export const STATUSES = ["new", "accepted", "declined", "done"] as const;
export type FeedbackType = (typeof TYPES)[number];
export type Importance = (typeof IMPORTANCES)[number];
export type FeedbackStatus = (typeof STATUSES)[number];

export const TYPE_LABELS: Record<FeedbackType, string> = { bug: "Bug", idea: "Idea", question: "Question" };
export const IMPORTANCE_LABELS: Record<Importance, string> = { blocks: "Blocks me", annoying: "Annoying", nice: "Nice to have" };
export const STATUS_LABELS: Record<FeedbackStatus, string> = { new: "New", accepted: "Accepted", declined: "Declined", done: "Done" };

export const MAX_TEXT = 4000;
export const FEEDBACK_BUCKET = "feedback-screenshots";
export const SCREENSHOT_MIMES = ["image/png", "image/jpeg"] as const;
export type ScreenshotMime = (typeof SCREENSHOT_MIMES)[number];
/** Also enforced by the table and the bucket. */
export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);

/* ------------------------------------------------------------------ */
/* What is captured                                                     */
/* ------------------------------------------------------------------ */

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** The path and field anchor. Anything after "?" is dropped: it can hold what someone typed. */
export function pageOf(raw: unknown): string {
  const safe = safeNextPath(typeof raw === "string" ? raw : null);
  const url = new URL(safe, "http://same.invalid");
  const page = `${url.pathname}${url.hash.split("?")[0]}`;
  return (page.length <= 300 ? page : url.pathname.slice(0, 300)) || "/";
}

export function siteIdOf(page: string): string | null {
  return new RegExp(`^/sites/(${UUID})(?:[/#]|$)`, "i").exec(page)?.[1].toLowerCase() ?? null;
}

const ADMIN_PAGES: Record<string, string> = { users: "Users", sites: "Sites", councils: "Councils", feedback: "Feedback", settings: "Settings", spend: "Spend" };

/** The step or page in words: "Costs", "Prior to offer", "Admin: Spend". */
export function stepOf(page: string): string {
  const parts = page.split("#")[0].split("/").filter(Boolean);
  if (!parts.length) return "Sites list";
  if (parts[0] === "sites") {
    if (parts[1] === "new") return "New site";
    if (parts[2] === "quick") return "Quick screen";
    if (parts[2] === "full") return isFullStep(parts[3]) ? STEP_LABELS[parts[3]] : "Full feasibility";
    if (parts[2] === "prior") return parts[3] ? "Document review" : "Prior to offer";
    if (parts[2] === "research") return "Research";
    return "Overview";
  }
  if (parts[0] === "admin") return `Admin: ${ADMIN_PAGES[parts[1]] ?? "page"}`;
  if (parts[0] === "precedents") return "Precedents";
  if (parts[0] === "feedback") return "My feedback";
  if (parts[0] === "account") return "Account settings";
  if (parts[0] === "auth") return "Password";
  return "Other page";
}

/** "Chrome 143, Windows" from the browser's own description. Never the full string. */
export function browserOf(ua: string): string {
  const rules: [RegExp, string][] = [
    [/\bEdg(?:A|iOS)?\/(\d+)/, "Edge"],
    [/\bOPR\/(\d+)/, "Opera"],
    [/\bSamsungBrowser\/(\d+)/, "Samsung Internet"],
    [/\b(?:Firefox|FxiOS)\/(\d+)/, "Firefox"],
    [/\b(?:Chrome|CriOS)\/(\d+)/, "Chrome"],
    [/\bVersion\/(\d+)[^ ]* (?:Mobile\/\S+ )?Safari\//, "Safari"],
  ];
  const hit = rules.map(([r, name]) => [r.exec(ua)?.[1], name] as const).find(([v]) => v);
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : null;
  return [hit ? `${hit[1]} ${hit[0]}` : "Unknown browser", os].filter(Boolean).join(", ");
}

/** "Screen 1920 × 1080, window 1280 × 720". */
export const screenOf = (s: { width: number; height: number; innerWidth: number; innerHeight: number }): string =>
  `Screen ${Math.round(s.width)} × ${Math.round(s.height)}, window ${Math.round(s.innerWidth)} × ${Math.round(s.innerHeight)}`;
const SCREEN = /^Screen \d{1,5} × \d{1,5}, window \d{1,5} × \d{1,5}$/;
const VERSION = /^[\w .:·+-]{1,80}$/;

/* ------------------------------------------------------------------ */
/* Checks                                                               */
/* ------------------------------------------------------------------ */

export type NewFeedback = { type: FeedbackType; importance: Importance; description: string; page: string; step: string; siteId: string | null; version: string | null; screen: string | null };

export function parseFeedback(raw: unknown): { ok: true; value: NewFeedback } | { ok: false; error: string } {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  if (!oneOf(TYPES, r.type)) return { ok: false, error: "Choose Bug, Idea or Question." };
  if (!oneOf(IMPORTANCES, r.importance)) return { ok: false, error: "Choose how important it is." };
  const description = typeof r.description === "string" ? r.description.trim() : "";
  if (!description) return { ok: false, error: "Describe it in a few words." };
  if (description.length > MAX_TEXT) return { ok: false, error: `Keep the description to ${MAX_TEXT.toLocaleString("en-AU")} characters.` };
  const page = pageOf(r.page);
  return {
    ok: true,
    value: {
      type: r.type,
      importance: r.importance,
      description,
      page,
      step: stepOf(page),
      siteId: siteIdOf(page),
      version: typeof r.version === "string" && VERSION.test(r.version) ? r.version : null,
      screen: typeof r.screen === "string" && SCREEN.test(r.screen) ? r.screen : null,
    },
  };
}

/** Why a screenshot can't be sent, or null. */
export function screenshotProblem(mime: unknown, size: unknown): string | null {
  if (!oneOf(SCREENSHOT_MIMES, mime)) return "The screenshot must be a PNG or JPG.";
  if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) return "The screenshot is empty.";
  return size > MAX_SCREENSHOT_BYTES ? "The screenshot can be up to 5 MB." : null;
}

export function parseDecision(raw: { status: unknown; reply: unknown }): { ok: true; status: FeedbackStatus; reply: string | null } | { ok: false; error: string } {
  if (!oneOf(STATUSES, raw.status)) return { ok: false, error: "Choose a status." };
  const reply = typeof raw.reply === "string" ? raw.reply.trim() : "";
  if (reply.length > MAX_TEXT) return { ok: false, error: `Keep the reply to ${MAX_TEXT.toLocaleString("en-AU")} characters.` };
  return { ok: true, status: raw.status, reply: reply || null };
}

/* ------------------------------------------------------------------ */
/* Links and filters                                                    */
/* ------------------------------------------------------------------ */

/** Where an item came from; null once its site is gone. Never leaves this app, whatever was stored. */
export function sourceHref(f: { page: string; site_id: string | null }): string | null {
  const page = pageOf(f.page);
  return siteIdOf(page) && !f.site_id ? null : page;
}

export type Filters = { status: FeedbackStatus | null; type: FeedbackType | null; importance: Importance | null; user: string | null; from: string | null; to: string | null };

const day = (v: unknown): string | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) ? v : null;
};

/** The Admin list's filters from its address. Anything unknown means "all". */
export function parseFilters(sp: Record<string, string | string[] | undefined>): Filters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]);
  const pick = <T extends string>(list: readonly T[], k: string): T | null => {
    const v = one(k);
    return oneOf(list, v) ? v : null;
  };
  const user = one("user");
  return {
    status: pick(STATUSES, "status"),
    type: pick(TYPES, "type"),
    importance: pick(IMPORTANCES, "importance"),
    user: user && new RegExp(`^${UUID}$`, "i").test(user) ? user : null,
    from: day(one("from")),
    to: day(one("to")),
  };
}

export const isFiltered = (f: Filters): boolean => Object.values(f).some((v) => v !== null);

/** The moment a day starts in Sydney, daylight saving included. `add` days later when given. */
export function sydneyDayStart(date: string, add = 0): string {
  const [y, m, d] = date.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d + add);
  // Midnight is 10 or 11 hours behind UTC's: the one that reads 00 in Sydney.
  const hour = (t: number) => new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", hour: "2-digit", hourCycle: "h23" }).format(new Date(t));
  const eleven = utc - 11 * 3_600_000;
  return new Date(hour(eleven) === "00" ? eleven : utc - 10 * 3_600_000).toISOString();
}
