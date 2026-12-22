/**
 * LIVE CHECK (run by hand, never in npm test or test:e2e): runs the planning
 * lookup against the real NSW services for the ITP 5 test addresses and
 * checks the values the research brief expects (research-brief §6).
 *
 *   npm run live:planning                 check only
 *   npm run live:planning -- --record     also re-record the test fixtures
 *                                         (src/lib/planning/fixtures/*.json)
 *   … --only <slug> [--survey-only]       one address; only its street survey fixture
 *
 * Free: the services are public. Nothing is written to any database.
 * Re-record only when a service changes shape, then re-run npm test and
 * review the fixture diff before committing it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { FetchFn } from "../src/lib/planning/arcgis.ts";
import { interpret } from "../src/lib/planning/interpret.ts";
import { lookUpPlanning } from "../src/lib/planning/lookup.ts";
import { fetchStreetSurvey } from "../src/lib/planning/street-survey.ts";

// --only <slug>: one address. --survey-only: record only the street survey fixtures, not the lookup's.
const { values } = parseArgs({ options: { record: { type: "boolean", default: false }, only: { type: "string" }, "survey-only": { type: "boolean", default: false } } });
/** Street lot surveys (C2b) run for these, recorded as <slug>-street.json. */
const SURVEYS = ["neville", "marrickville"];

type Expect = {
  zone?: string;
  council?: string;
  maxHt?: number;
  maxFSR?: number | null;
  lotDp?: string;
  areaNear?: number;
  /** Local Provisions (Clause Application Map) class, e.g. "Area 2". */
  localProvisions?: string;
  /** Primary street frontage (m, ±0.3). */
  frontageNear?: number;
  siteType?: string;
  lmr?: "outside" | "check";
};
const ADDRESSES: { slug: string; address: string; expect: Expect }[] = [
  // FSR: the CB LEP 2023 sets 0.5:1 for R2 by clause, so no FSR is mapped (the lookup reports a gap).
  // LMR: outside (Hurlstone Park station is ~787 m away but isn't an LMR station; the owner's LMR viewer check agrees, 12 Dec 2026).
  {
    slug: "earlwood",
    address: "43 Prince Edward Ave, Earlwood",
    expect: { zone: "R2 Low Density Residential", council: "Canterbury-Bankstown LEP 2023", maxHt: 8.5, maxFSR: null, lotDp: "Lot 15 DP 13843", areaNear: 624, localProvisions: "Area 2", frontageNear: 14.0, siteType: "mid_block", lmr: "outside" },
  },
  { slug: "marrickville", address: "10 Cary St, Marrickville", expect: { zone: "R2 Low Density Residential", council: "Inner West LEP 2022", areaNear: 646 } },
  { slug: "gerringong", address: "4 Morrow St, Gerringong", expect: { zone: "R2 Low Density Residential", council: "Kiama LEP 2011", lotDp: "Lot 2 DP 610559", areaNear: 1014, lmr: "outside" } },
  // Pathway engine acceptance sites (docs/pathway-engine-and-council-rule-packs.md §7).
  { slug: "minnamorra", address: "76 Minnamorra Ave, Earlwood", expect: { council: "Canterbury-Bankstown LEP 2023", areaNear: 677, localProvisions: "Area 2", frontageNear: 17.4, siteType: "mid_block" } },
  // Since subdivided (CD-730/2025): the address point is now on the ~397 m² lot.
  { slug: "bayview", address: "44 Bayview Ave, Earlwood", expect: { council: "Canterbury-Bankstown LEP 2023", areaNear: 397, localProvisions: "Area 2", lmr: "check" } },
  // Cadastre ~540 m² vs 551.3 m² on the deposited plan; Essex St at the rear.
  { slug: "neville", address: "59 Neville St, Marrickville", expect: { council: "Inner West LEP 2022", areaNear: 540, frontageNear: 11.4, siteType: "rear_road", lmr: "check" } },
  // Randwick rule pack: the LEP name, the Lot Size Map minimum and a mapped FSR that cl 4.4A replaces.
  { slug: "maroubra", address: "50 Torrington Rd, Maroubra", expect: { zone: "R2 Low Density Residential", council: "Randwick LEP 2012", maxHt: 9.5, maxFSR: 0.5, areaNear: 325, lmr: "outside" } },
];

let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`  ${ok ? "✓" : "✖"} ${what}`);
  if (!ok) failures++;
};

for (const { slug, address, expect } of ADDRESSES.filter((a) => !values.only || a.slug === values.only)) {
  let recorded: Record<string, unknown> = {};
  const fetchFn: FetchFn = async (url, init) => {
    const res = await fetch(url, { signal: init?.signal, cache: "no-store" });
    const text = await res.text();
    if (res.ok) {
      try {
        const json = JSON.parse(text) as Record<string, unknown>;
        if (!json.error) {
          delete json.fields;
          delete json.fieldAliases;
          recorded[url] = json;
        }
      } catch {
        /* the gateway's HTML error page: not recorded, the lookup retries */
      }
    }
    return { ok: res.ok, status: res.status, text: async () => text };
  };

  console.log(`\n${address}`);
  const r = await lookUpPlanning(fetchFn, address);
  const i = interpret(r.layers, r.checkedAt.slice(0, 10), r.lmr?.screen ?? null);
  check(r.address.status === "found", `address found (${r.address.matched ?? r.address.error})`);
  for (const l of r.layers) console.log(`    ${l.status.padEnd(9)} ${l.label}${l.error ? ` (${l.error})` : ""}`);
  if (expect.zone) check(i.zone?.value === expect.zone, `zone ${i.zone?.value ?? "none"}`);
  if (expect.council) check(i.council?.value === expect.council, `LEP ${i.council?.value ?? "none"}`);
  if (expect.maxHt !== undefined) check(i.maxHt?.value === expect.maxHt, `height ${i.maxHt?.value ?? "none"}`);
  if (expect.maxFSR !== undefined) check((i.maxFSR?.value ?? null) === expect.maxFSR, `FSR ${i.maxFSR?.value ?? "none (gap)"}`);
  if (expect.lotDp) check(r.lot?.lotDp === expect.lotDp, `lot/DP ${r.lot?.lotDp ?? "none"}`);
  if (expect.areaNear) {
    const a = r.property?.areaM2 ?? null;
    check(a !== null && Math.abs(a - expect.areaNear) / expect.areaNear < 0.05, `area ${a ?? "none"} m² (expected about ${expect.areaNear} m²)`);
  }
  const a = r.site?.analysis;
  const primary = a?.frontages.find((f) => f.role === "primary");
  if (expect.localProvisions) check(i.localProvisions?.value === expect.localProvisions, `local provisions ${i.localProvisions?.value ?? "none"}`);
  if (expect.frontageNear) check(!!primary && Math.abs(primary.lengthM - expect.frontageNear) <= 0.3, `frontage ${primary ? `${primary.lengthM} m to ${primary.road}` : "none"}`);
  if (expect.siteType) check(a?.siteType === expect.siteType, `site type ${a?.siteType ?? "none"}`);
  if (expect.lmr) check(r.lmr?.screen?.state === expect.lmr, `LMR ${r.lmr?.screen?.state ?? "not run"}`);
  if (a) {
    for (const b of a.boundaries) console.log(`    boundary ${String(b.lengthM).padStart(6)} m  ${b.kind === "road" ? `road: ${b.road}` : b.kind === "lot" ? `neighbour: ${b.neighbour}` : "other"}`);
    console.log(`    widths: ${a.widths.map((w) => `${w.setbackM} m → ${w.widthM ?? "?"}`).join(", ")}`);
    for (const n of a.notes) console.log(`    note: ${n}`);
  }
  for (const g of i.gaps) console.log(`    gap: ${g.field}: ${g.note}`);
  console.log(`    LMR: ${r.lmr?.screen?.note ?? "not run"}`);

  if (values.record && !values["survey-only"]) {
    const failed = r.layers.filter((l) => l.status === "failed").map((l) => l.label);
    if (failed.length || r.address.status === "failed" || r.lot?.status === "failed" || r.property?.status === "failed" || r.site?.status === "failed" || r.lmr?.status === "failed") {
      console.log(`    not recorded: some requests failed (${failed.join(", ") || "address/cadastre"}). Run again.`);
      failures++;
    } else {
      mkdirSync("src/lib/planning/fixtures", { recursive: true });
      writeFileSync(`src/lib/planning/fixtures/${slug}.json`, JSON.stringify({ address, recordedAt: r.checkedAt, responses: recorded }, null, 1) + "\n");
      console.log(`    recorded src/lib/planning/fixtures/${slug}.json`);
    }
  }

  const front = a?.frontages.find((f) => f.role === "primary");
  if (SURVEYS.includes(slug) && front && r.property?.rings) {
    recorded = {};
    const s = await fetchStreetSurvey(fetchFn, { street: front.road, site: { rings: r.property.rings, front } });
    check(s.status === "found", `street survey of ${front.road}: ${s.status}${s.error ? ` (${s.error})` : ""}`);
    for (const l of s.survey?.lots ?? []) console.log(`    ${String(l.distanceM).padStart(4)} m  ${(l.address ?? "?").padEnd(34)} ${String(l.area).padStart(7)} m²  ${String(l.frontage).padStart(6)} m  ${l.counts ? "" : "✗ "}${l.why ?? ""}`);
    for (const n of s.survey?.notes ?? []) console.log(`    note: ${n}`);
    if (values.record && s.status === "found") {
      writeFileSync(`src/lib/planning/fixtures/${slug}-street.json`, JSON.stringify({ address, street: front.road, recordedAt: new Date().toISOString(), responses: recorded }, null, 1) + "\n");
      console.log(`    recorded src/lib/planning/fixtures/${slug}-street.json`);
    }
  }
}

console.log(failures ? `\n✖ ${failures} check(s) failed.\n` : "\n✓ All checks passed.\n");
process.exit(failures ? 1 : 0);
