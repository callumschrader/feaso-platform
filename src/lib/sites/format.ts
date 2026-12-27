/** Display formatting for the site screens (pure, tested). AUD, en-AU. */
import type { ChecklistEntry } from "../engine/core/checklist.ts";
import { PHASE_LABELS, type RiskAllowance } from "../engine/core/risk.ts";

const money0 = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-AU", { maximumFractionDigits: 2 });

const ok = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** $1,234,567 (rounded to the dollar); "—" when missing. */
export function money(v: number | null | undefined): string {
  return ok(v) ? money0.format(Math.round(v) || 0) : "—";
}

export const monthsText = (n: number): string => `${n} ${n === 1 ? "month" : "months"}`;

/** "$40,000 and 2 months (Construction)". */
export function allowanceText(a: Pick<RiskAllowance, "cost" | "months" | "phase">): string {
  return `${[a.cost > 0 && money(a.cost), a.months > 0 && monthsText(a.months)].filter(Boolean).join(" and ")} (${PHASE_LABELS[a.phase]})`;
}

/** A checklist item's status in words. An Issue from before the two choices is a deal-breaker. */
export function checkText(e: ChecklistEntry | undefined): string {
  if (e?.s !== "Issue") return e?.s ?? "";
  return e.sev === "allow" ? "Issue – allow for it" : "Issue – deal-breaker";
}

/** $1.23m / $850k / $900 for compact figures. */
export function moneyShort(v: number | null | undefined): string {
  if (!ok(v)) return "—";
  const a = Math.abs(v);
  const sign = v < 0 ? "−" : "";
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}m`;
  if (a >= 1e4) return `${sign}$${Math.round(a / 1e3)}k`;
  return `${sign}$${Math.round(a)}`;
}

/** A ratio as a percentage: 0.1990 → "19.9%". "—" when missing (e.g. IRR with no answer). */
export function pct(v: number | null | undefined, digits = 1): string {
  return ok(v) ? `${(v * 100).toFixed(digits)}%` : "—";
}

/** A stored percentage number: 8.5 → "8.5%". */
export function pctValue(v: number | null | undefined): string {
  return ok(v) ? `${num.format(v)}%` : "—";
}

/** Plain number with up to 2 decimals and an optional unit: 12.2 → "12.2 m". */
export function quantity(v: number | null | undefined, unit = ""): string {
  if (!ok(v)) return "—";
  return unit ? `${num.format(v)} ${unit}` : num.format(v);
}

/** "2026-06-01" → "Jun 2026". */
export function monthYear(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return "—";
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const i = Number(m[2]) - 1;
  return i >= 0 && i < 12 ? `${names[i]} ${m[1]}` : "—";
}

/**
 * Heat-map colour for a margin on cost, as the current tool: red for a loss,
 * through sand, to olive at target + 10 points. Returns the text colour too.
 */
export function heatColour(margin: number | null | undefined, targetPct: number): { background: string; color: string } {
  if (!ok(margin)) return { background: "rgb(230,224,212)", color: "#283223" };
  const tg = targetPct / 100;
  const t = Math.max(0, Math.min(1, (margin + 0.05) / (tg + 0.15)));
  const k = [
    [169, 71, 47],
    [217, 191, 140],
    [143, 162, 117],
    [49, 61, 42],
  ];
  const x = t * 3;
  const i = Math.min(2, Math.floor(x));
  const f = x - i;
  const rgb = k[i].map((v, j) => Math.round(v + (k[i + 1][j] - v) * f));
  const dark = rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11 < 140;
  return { background: `rgb(${rgb.join(",")})`, color: dark ? "#f3ebdd" : "#283223" };
}

/** Only http(s) links are shown as links (research sources come from outside). */
export function safeUrl(u: unknown): string | null {
  if (typeof u !== "string") return null;
  try {
    const url = new URL(u.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

const PLANNING_VIEWER = "https://www.planningportal.nsw.gov.au/spatialviewer/#/find-a-property/address";
const LAND_VIEWER = "https://maps.six.nsw.gov.au/";

/**
 * The page a person can read for a source link (D1). The lookup records the
 * exact query it made, which opens as raw data; the same layers are on the
 * Planning Portal's map viewer, and the cadastre's on SIX Maps (neither has a
 * link to one property, so the address is searched there). Other links stay.
 */
export function readerUrl(u: unknown): string | null {
  const url = safeUrl(u);
  if (!url || !/\/rest\/services\//.test(url)) return url;
  const host = new URL(url).hostname;
  return host === "mapprod3.environment.nsw.gov.au" ? PLANNING_VIEWER : host === "portal.spatial.nsw.gov.au" ? LAND_VIEWER : url;
}

/** Readable names for sites research and sales often come from. */
const SITE_NAMES: Record<string, string> = {
  "domain.com.au": "Domain",
  "realestate.com.au": "realestate.com.au",
  "allhomes.com.au": "Allhomes",
  "homely.com.au": "Homely",
  "onthehouse.com.au": "OnTheHouse",
  "property.com.au": "property.com.au",
  "propertyvalue.com.au": "PropertyValue",
  "raineandhorne.com.au": "Raine & Horne",
  "mcgrath.com.au": "McGrath",
  "raywhite.com": "Ray White",
  "ljhooker.com.au": "LJ Hooker",
  "legislation.nsw.gov.au": "NSW Legislation",
  "planningportal.nsw.gov.au": "NSW Planning Portal",
  "planning.nsw.gov.au": "NSW Planning",
  "austlii.edu.au": "AustLII",
  "cbcity.nsw.gov.au": "Canterbury-Bankstown Council",
  "innerwest.nsw.gov.au": "Inner West Council",
  "spatial.nsw.gov.au": "NSW Spatial Services",
  "six.nsw.gov.au": "SIX Maps (NSW land parcels)",
};

/**
 * A short label for a link: the website's name ("Domain", "NSW Legislation"),
 * else its host without "www." (e.g. "example.com.au"). Null if not http(s).
 */
export function sourceLabel(u: unknown): string | null {
  const url = safeUrl(u);
  if (!url) return null;
  const host = new URL(url).hostname.toLowerCase().replace(/^www\d?\./, "");
  for (const [h, name] of Object.entries(SITE_NAMES)) if (host === h || host.endsWith(`.${h}`)) return name;
  return host;
}

/**
 * A source description for display beside its link chip: any URL, and the
 * link's own host, are taken out ("cl 4.3, legislation.nsw.gov.au (Claude
 * web research), 9 Dec 2026" → "cl 4.3, Claude web research, 9 Dec 2026"),
 * so no raw address shows as text. Stored descriptions are unchanged.
 */
export function sourceText(source: string | null | undefined, url?: unknown): string {
  let s = (source ?? "").replace(/https?:\/\/\S+/gi, " ");
  const href = safeUrl(url);
  if (href) {
    const host = new URL(href).hostname.toLowerCase();
    for (const h of new Set([host, host.replace(/^www\d?\./, "")])) s = s.split(h).join(" ");
  }
  return s
    .replace(/\(\s*,\s*/g, "(")
    .replace(/\(\s*\)/g, " ")
    .replace(/(^\s*|,\s*)\(([^()]*)\)/g, "$1$2")
    .replace(/\s+,/g, ",")
    .replace(/,(\s*,)+/g, ",")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;·:-]+|[\s,;·:-]+$/g, "")
    .trim();
}
