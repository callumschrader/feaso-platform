/**
 * Is a sale's link about that sale? (Owner, research-comps preview, 19 Dec
 * 2026.) A link the run saw isn't enough: Claude cited Domain's "Duplexes
 * Sold in Earlwood" results page for 44 Bayview Avenue, and the first sale on
 * that page was 37B Earlwood Avenue. Pure, tested.
 *
 * A link is kept only when the page is about the address:
 *  1. never a results page (a search or suburb list), whatever it mentions:
 *     its contents change and the link lands on other sales;
 *  2. the address is in the page's URL or title; or
 *  3. neither names any address, and the text the run read mentions this one
 *     more than any other.
 * Anything else is dropped and flagged with LINK_MISMATCH.
 */
import { STREET_TYPES } from "../planning/address.ts";
import { cleanAddress } from "./dedupe.ts";

export const LINK_MISMATCH = "link didn't match the address";

/** What the run saw of a page: every title it was shown with, and the text when it was opened. */
export type SeenPage = { titles: string[]; text: string };

const TYPE_WORDS = new Set([...Object.values(STREET_TYPES), "ROW", "RISE", "WALK", "MEWS", "QUAY", "GARDENS", "CIRCLE", "BOULEVARDE"]);

/** Upper case words only, street types spelt out, units as "2~12". */
function norm(s: string): string {
  return s
    .toUpperCase()
    .replace(/[’']/g, "")
    .replace(/\b(?:UNIT|APT|APARTMENT|VILLA|TOWNHOUSE)\s*(\d+[A-Z]?)\s*[/,]?\s*(?=\d)/g, "$1/")
    .replace(/\b(\d+[A-Z]?)\s*\/\s*(?=\d)/g, "$1~")
    .replace(/[^0-9A-Z~]+/g, " ")
    .trim()
    .split(" ")
    .map((t) => STREET_TYPES[t] ?? t)
    .join(" ");
}

/** "2/12 Banks St, Earlwood NSW 2206" → street "2~12 BANKS STREET", suburb "EARLWOOD". Null without a street number. */
function partsOf(address: string): { street: string; suburb: string } | null {
  const tokens = norm(cleanAddress(address)).split(" ");
  if (!/^\d/.test(tokens[0] ?? "")) return null;
  let end = tokens.findIndex((t, i) => i >= 2 && TYPE_WORDS.has(t)) + 1;
  if (!end) {
    // "5 The Boulevarde, Earlwood" style names without a known type: up to the comma.
    const unit = cleanAddress(address).replace(/^(\s*(?:unit|apt|apartment|villa|townhouse)\s*\d+[a-z]?)\s*,/i, "$1 ");
    end = norm(unit.split(",")[0]).split(" ").length;
  }
  if (end < 2) return null;
  const suburb = tokens.slice(end).join(" ").replace(/\b(NEW SOUTH WALES|NSW)\b|\b\d{4}\b/g, " ").replace(/\s+/g, " ").trim();
  return { street: tokens.slice(0, end).join(" "), suburb };
}

/** How often normalised text names the address; the same street in another suburb doesn't count. */
function mentions(hay: string, street: string, suburb: string): number {
  let n = 0;
  for (let i = hay.indexOf(street); i >= 0; i = hay.indexOf(street, i + 1)) {
    const after = hay.slice(i + street.length, i + street.length + 80);
    if ((i > 0 && hay[i - 1] !== " ") || (after && after[0] !== " ")) continue;
    const place = /^ ((?:[A-Z]+ ){1,5}?)(?:\d{4} )?(?:NSW|NEW SOUTH WALES)\b/.exec(after)?.[1].trim();
    if (place && suburb && !` ${place}`.endsWith(` ${suburb}`)) continue;
    n++;
  }
  return n;
}

const ANY_ADDRESS = new RegExp(`(?<![0-9A-Z~])((?:\\d+[A-Z]?~)?\\d+[A-Z]?) ((?:[A-Z]+ ){1,3}?)(${[...TYPE_WORDS].join("|")})(?![0-9A-Z])`, "g");

/** Street addresses in normalised text, with how often each appears. */
function addressesIn(hay: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of hay.matchAll(ANY_ADDRESS)) {
    const k = `${m[1]} ${m[2]}${m[3]}`;
    out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

function pathOf(url: string): string[] | null {
  try {
    const u = new URL(url.trim());
    let path = `${u.pathname}/${u.search.slice(1)}`;
    try {
      path = decodeURIComponent(path);
    } catch {
      // keep it encoded
    }
    return path.split(/[/&=?]/).filter(Boolean).map(norm);
  } catch {
    return null;
  }
}

const RESULTS_URL = /\/sold-listings(\/|$)|\/sold-properties(\/|$)|\/(?:sold|buy|rent|sale)\/(?:in-|list|search|[a-z-]+-nsw-\d{4}(?:\/|$))|\/list-\d+|[?&](?:suburb|suburbs|keywords|q)=/i;
const RESULTS_TITLE = /auction results|\b(?:properties|houses|homes|duplexes|townhouses|villas|terraces|apartments|units|listings|real estate)\b[^|]*\b(?:sold|for sale|in)\b/i;

/** A search or suburb results page (many sales), by its URL. */
export function isResultsPage(url: string | null | undefined): boolean {
  return !!url && RESULTS_URL.test(url);
}

/** True when the page at `url` is about `address` (rules above). */
export function linkMatches(url: string, address: string, page?: SeenPage | null): boolean {
  const parts = partsOf(address);
  const path = pathOf(url);
  if (!parts || !path || isResultsPage(url)) return false;
  const { street, suburb } = parts;
  // In a URL a unit is just another number: "2-12-banks-street" is 2/12, never 12.
  const inUrl = street.replace("~", " ");
  if (path.some((seg) => mentions(seg, inUrl, suburb) > 0 && !(!street.includes("~") && new RegExp(`^(?:UNIT )?\\d+[A-Z]? ${street}(?: |$)`).test(seg)))) return true;
  const titles = (page?.titles ?? []).map(norm);
  if (titles.some((t) => mentions(t, street, suburb) > 0)) return true;
  // The URL or a title names another address, or the title is a list's.
  if ([...path, ...titles].some((t) => addressesIn(t).size > 0)) return false;
  if ((page?.titles ?? []).some((t) => RESULTS_TITLE.test(t))) return false;
  if (!page?.text) return false;
  const body = norm(page.text.slice(0, 200_000));
  const mine = mentions(body, street, suburb);
  const others = [...addressesIn(body)].filter(([k]) => k !== street).map(([, n]) => n);
  return mine > 0 && mine > Math.max(0, ...others);
}

/** Links fit to show for a sale on file: a research sale's never include a results page. `dropped` when one was left out. */
export function shownLinks(source: string | null | undefined, urls: readonly (string | null | undefined)[]): { urls: string[]; dropped: boolean } {
  const all = urls.filter((u): u is string => !!u);
  const ok = source === "claude" ? all.filter((u) => !isResultsPage(u)) : all;
  return { urls: ok, dropped: ok.length < all.length };
}
