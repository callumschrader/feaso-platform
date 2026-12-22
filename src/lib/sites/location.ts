/**
 * The site's location (sites.lat / lng): the NSW address point a planning
 * lookup matched to the site's address. Research measures each sale's
 * distance from it. Its source and Confirmed flag live in
 * field_meta.location (no entry = confirmed, as for every researched value).
 * Pure, tested.
 */
import { readable, searchText } from "../planning/address.ts";
import { readFieldMeta } from "./field-meta.ts";
import type { SiteRow } from "./types.ts";

const PREFIX = "NSW address point for ";

/** The source line a lookup gives the location ("NSW address point for 43 PRINCE EDWARD AVENUE EARLWOOD, 7 Dec 2026"). */
export function addressPointSource(matched: string, on: string): string {
  return `${PREFIX}${matched}, ${on}`;
}

/** The address the point was matched to, read back from that source line; null for any other source. */
export function matchedAddressOf(source: string | null | undefined): string | null {
  if (!source?.startsWith(PREFIX)) return null;
  const rest = source.slice(PREFIX.length);
  // The date is the last comma's part; addresses in the address-point form have no commas.
  const cut = rest.lastIndexOf(", ");
  const matched = (cut >= 0 ? rest.slice(0, cut) : rest).trim();
  return matched || null;
}

/**
 * Whether the matched address is the site's address, as the lookup searched
 * for it: the same, or the same followed by the suburb ("43 PRINCE EDWARD
 * AVENUE" matches "43 PRINCE EDWARD AVENUE EARLWOOD"). Null when either is unknown.
 */
export function addressMatches(siteAddress: string | null | undefined, matched: string | null): boolean | null {
  if (!matched || !siteAddress?.trim()) return null;
  const want = searchText(siteAddress);
  if (!want) return null;
  const got = matched.toUpperCase().replace(/\s+/g, " ").trim();
  return got === want || got.startsWith(`${want} `);
}

/**
 * A Google Maps link to the point (Maps URLs, the documented
 * "search/?api=1&query=lat,lng" form). Only a link: nothing is sent until
 * someone clicks it, and it opens in a new tab (SourceLink).
 */
export function mapLink(point: { lat: number; lng: number } | null): string | null {
  if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
  return `https://www.google.com/maps/search/?api=1&query=${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
}

export type LocationView = {
  point: { lat: number; lng: number } | null;
  /** "6 Brook Street Coogee": the matched address, readable. */
  matched: string | null;
  /** False when the site's address has changed since, or never matched: look up again. */
  matches: boolean | null;
  source: string | null;
  sourceUrl: string | null;
  /** Null when no lookup set it (nothing to confirm). */
  accepted: boolean | null;
  /** "6.123456, 151.123456" */
  coordinates: string | null;
};

export function locationView(site: Pick<SiteRow, "lat" | "lng" | "address" | "field_meta">): LocationView {
  const point = site.lat !== null && site.lng !== null ? { lat: site.lat, lng: site.lng } : null;
  const e = readFieldMeta(site.field_meta).fields.location;
  const raw = matchedAddressOf(e?.source);
  return {
    point,
    matched: raw ? readable(raw) : null,
    matches: addressMatches(site.address, raw),
    source: e?.source ?? null,
    sourceUrl: e?.sourceUrl ?? null,
    accepted: e ? e.accepted : null,
    coordinates: point ? `${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}` : null,
  };
}
