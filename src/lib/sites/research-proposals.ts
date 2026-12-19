/**
 * The values Claude research proposes for a site (Phase 5c-2). Pure, tested.
 * They go through the same rules as the planning lookup's (proposals.ts):
 * empty fields are filled unconfirmed with their source, equal ones are left,
 * differences wait for Accept or Reject, and nothing is confirmed.
 *
 * The Planning Portal is the authority for zone, FSR, height and minimum
 * subdivision lot size: where it gave a value and research agrees, nothing is
 * proposed; where research differs, the proposal is held ("Differs from the
 * Planning Portal") with both values shown, even if the site field is empty.
 *
 * A rule pack's value (P2) stands above both: research that agrees with the
 * pack, or only repeats the map value the pack overrides, proposes nothing,
 * and research that differs is held.
 *
 * Constraints go to the checklist: found → "Needs review" with Claude's note;
 * not found → no status, note "Not found by web research (confirm via s10.7)".
 * "Not checked" proposes nothing. Listing price guides and results are never
 * proposed (owner decision 5c Q3): they stay in the Research panel.
 */
import type { Interpreted } from "../planning/interpret.ts";
import { CONSTRAINT_ITEMS } from "../research/prompt.ts";
import type { ResearchOutput, ResearchSale } from "../research/validate.ts";
import { configFor, devTypeOf } from "./dev-types.ts";
import type { PackValue } from "./pack-proposals.ts";
import type { Proposal } from "./proposals.ts";
import type { SiteBundle } from "./types.ts";

export const PORTAL_DIFFERS = "Differs from the Planning Portal";
export const PACK_DIFFERS = "Differs from the rule pack";
export const NOT_FOUND_NOTE = "Not found by web research (confirm via s10.7)";

const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" });

function host(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return "web";
  }
}

const UNITS: Record<string, (v: number) => string> = {
  minLot: (v) => `${v.toLocaleString("en-AU")} m²`,
  minFront: (v) => `${v.toLocaleString("en-AU")} m`,
  sitePerDwelling: (v) => `${v.toLocaleString("en-AU")} m²`,
  maxFSR: (v) => `${v}:1`,
  maxHt: (v) => `${v.toLocaleString("en-AU")} m`,
  minSub: (v) => `${v.toLocaleString("en-AU")} m²`,
};

/** The Portal's values, from the planning lookup used by this run (null if none). */
export type PortalValues = Pick<Interpreted, "zone" | "maxFSR" | "maxHt" | "minSub"> | null;

const zoneCode = (z: string) => z.trim().split(/\s+/)[0]?.toUpperCase() ?? "";

export function researchProposals(out: ResearchOutput, portal: PortalValues, bundle: Pick<SiteBundle, "scenario">, at: string, packs: readonly PackValue[] = []): Proposal[] {
  const cfg = configFor(devTypeOf(bundle as SiteBundle));
  const on = dateText(at);
  const res: Proposal[] = [];
  const src = (clause: string, url: string) => `${clause ? `${clause}, ` : ""}${host(url)} (Claude web research), ${on}`;
  const add = (p: Omit<Proposal, "outcome">) => res.push({ ...p, outcome: "pending" });

  const zone = out.controls.zone;
  if (zone) {
    const pz = portal?.zone?.value;
    if (!pz || zoneCode(pz) !== zoneCode(zone.value)) {
      add({
        field: "zone",
        label: "Zoning",
        value: zone.value,
        display: zone.value,
        source: src(zone.clause, zone.sourceUrl),
        sourceUrl: zone.sourceUrl,
        ...(pz ? { hold: true, note: `${PORTAL_DIFFERS} (Portal: ${pz}). The Portal is the authority; check the LEP map before accepting.` } : {}),
      });
    }
  }
  const perm = out.controls.permissibility;
  if (perm) {
    add({ field: "permissibility", label: "Permissibility", value: perm.value, display: perm.value, source: src(perm.clause, perm.sourceUrl), sourceUrl: perm.sourceUrl });
  }
  for (const k of ["minLot", "minFront", "sitePerDwelling", "maxFSR", "maxHt", "minSub"] as const) {
    const v = out.controls[k];
    if (!v || !(cfg.controlKeys as readonly string[]).includes(k)) continue;
    const pv = k === "maxFSR" || k === "maxHt" || k === "minSub" ? portal?.[k]?.value : undefined;
    if (pv !== undefined && pv !== null && Math.abs(pv - v.value) < 1e-9) continue;
    const pack = packs.find((x) => x.control === k);
    if (pack && Math.abs(pack.value - v.value) < 1e-9) continue;
    const hold = pack
      ? { hold: true, note: `${PACK_DIFFERS} (${UNITS[k](pack.value)}, ${pack.rule.instrument} ${pack.rule.clause}). Check the instrument before accepting.` }
      : pv !== undefined && pv !== null
        ? { hold: true, note: `${PORTAL_DIFFERS} (Portal: ${UNITS[k](pv)}). The Portal is the authority; check the LEP before accepting.` }
        : {};
    add({
      field: k,
      label: cfg.controlLabels[k] ?? k,
      value: v.value,
      display: UNITS[k](v.value),
      source: src(v.clause, v.sourceUrl),
      sourceUrl: v.sourceUrl,
      ...hold,
    });
  }

  // Site area, frontage and lot/DP from the listing, only when its page was opened.
  const l = out.listing;
  if (l?.opened) {
    const url = l.sourceUrls[0];
    const s = `Listing (${host(url)}, Claude web research), ${on}; not a survey`;
    if (l.landArea) add({ field: "siteArea", label: "Site area", value: Math.round(l.landArea), display: `${Math.round(l.landArea).toLocaleString("en-AU")} m²`, source: s, sourceUrl: url });
    if (l.frontage) add({ field: "frontage", label: "Frontage", value: l.frontage, display: `${l.frontage.toLocaleString("en-AU")} m`, source: s, sourceUrl: url });
    if (l.lotDp) add({ field: "lotDp", label: "Lot / DP", value: l.lotDp, display: l.lotDp, source: s, sourceUrl: url });
  }

  for (const c of out.constraints) {
    if (c.status === "not checked") continue;
    const item = CONSTRAINT_ITEMS[c.item];
    if (c.from === "lookup") {
      // The lookup proposed its mapped hazards itself; its road class only reaches the checklist here.
      if (c.item === "roads") {
        const value = c.status === "found" ? { s: "Needs review", n: c.note } : { s: "", n: `${c.note} Confirm via s10.7.` };
        add({ field: `check:${item}`, label: item, value, display: [value.s, value.n].filter(Boolean).join(": "), source: `NSW road network (Spatial Services), ${on}`, sourceUrl: c.sourceUrl });
      }
      continue;
    }
    const value = c.status === "found" ? { s: "Needs review", n: c.note || "Found by web research." } : { s: "", n: c.note ? `${NOT_FOUND_NOTE}: ${c.note}` : NOT_FOUND_NOTE };
    add({
      field: `check:${item}`,
      label: item,
      value,
      display: [value.s, value.n].filter(Boolean).join(": "),
      source: c.sourceUrl ? src("", c.sourceUrl) : `Claude web research, ${on}`,
      sourceUrl: c.sourceUrl,
    });
  }
  return res;
}

/** A difference between a research sale and the same sale already on the site (accepting it updates the price and date). */
export function saleDifference(d: { saleId: string; address: string; current: { price: number | null; sold_date: string | null }; found: ResearchSale }, at: string): Proposal {
  const money = (v: number | null) => (v === null ? "no price" : `$${v.toLocaleString("en-AU")}`);
  const when = (v: string | null, month = false) => (v ? (month ? v.slice(0, 7) : v) : "no date");
  return {
    field: `sale:${d.saleId}`,
    label: `Sale: ${d.address}`,
    value: { s: String(d.found.price), n: d.found.soldDate },
    display: `${money(d.found.price)}, ${when(d.found.soldDate, d.found.precision === "month")}`,
    current: `${money(d.current.price)}, ${when(d.current.sold_date)}`,
    source: `${d.found.url ? `${host(d.found.url)} (Claude web research)` : "Claude web research"}, ${dateText(at)}`,
    sourceUrl: d.found.url,
    outcome: "pending",
    hold: true,
  };
}
