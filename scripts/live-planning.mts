/**
 * LIVE CHECK (run by hand, never in npm test or test:e2e): runs the planning
 * lookup against the real NSW services for the ITP 5 test addresses and
 * checks the values the research brief expects (research-brief §6).
 *
 *   npm run live:planning                 check only
 *   npm run live:planning -- --record     also re-record the test fixtures
 *                                         (src/lib/planning/fixtures/*.json)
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

const { values } = parseArgs({ options: { record: { type: "boolean", default: false } } });

type Expect = { zone?: string; council?: string; maxHt?: number; maxFSR?: number | null; lotDp?: string; areaNear?: number };
const ADDRESSES: { slug: string; address: string; expect: Expect }[] = [
  // FSR: the CB LEP 2023 sets 0.5:1 for R2 by clause, so no FSR is mapped (the lookup reports a gap).
  { slug: "earlwood", address: "43 Prince Edward Ave, Earlwood", expect: { zone: "R2 Low Density Residential", council: "Canterbury-Bankstown LEP 2023", maxHt: 8.5, maxFSR: null, lotDp: "Lot 15 DP 13843", areaNear: 619 } },
  { slug: "marrickville", address: "10 Cary St, Marrickville", expect: { zone: "R2 Low Density Residential", council: "Inner West LEP 2022", areaNear: 646 } },
  { slug: "gerringong", address: "4 Morrow St, Gerringong", expect: { zone: "R2 Low Density Residential", council: "Kiama LEP 2011", lotDp: "Lot 2 DP 610559", areaNear: 1024 } },
];

let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`  ${ok ? "✓" : "✖"} ${what}`);
  if (!ok) failures++;
};

for (const { slug, address, expect } of ADDRESSES) {
  const recorded: Record<string, unknown> = {};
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
  const i = interpret(r.layers, r.checkedAt.slice(0, 10));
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
  for (const g of i.gaps) console.log(`    gap: ${g.field}: ${g.note}`);
  console.log(`    LMR: ${i.lmr.note}`);

  if (values.record) {
    const failed = r.layers.filter((l) => l.status === "failed").map((l) => l.label);
    if (failed.length || r.address.status === "failed" || r.lot?.status === "failed" || r.property?.status === "failed") {
      console.log(`    not recorded: some requests failed (${failed.join(", ") || "address/cadastre"}). Run again.`);
      failures++;
    } else {
      mkdirSync("src/lib/planning/fixtures", { recursive: true });
      writeFileSync(`src/lib/planning/fixtures/${slug}.json`, JSON.stringify({ address, recordedAt: r.checkedAt, responses: recorded }, null, 1) + "\n");
      console.log(`    recorded src/lib/planning/fixtures/${slug}.json`);
    }
  }
}

console.log(failures ? `\n✖ ${failures} check(s) failed.\n` : "\n✓ All checks passed.\n");
process.exit(failures ? 1 : 0);
