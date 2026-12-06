/**
 * Turns the throwaway world's org-A sites into complete duplex sites (STAGING
 * only, via the world's secret-key client):
 *  - "A shared"  (owned by aAnalyst1, organisation-visible): full view, research,
 *    one unconfirmed control (minFront), results saved by planRecalc/applyRecalc.
 *  - "A private" (owned by aAnalyst1): quick view, nothing saved.
 * Inputs are the Marrickville benchmark (sale price override $3m).
 */
import benchmarks from "../../docs/benchmarks.json";
import { applyRecalc, planRecalc } from "@/lib/sites/recalc";
import { ok, type World } from "./fixtures";

export const FINDINGS = "Dual occupancy is permitted with consent under the LEP.";

const { comps: _comps, id: _id, name: _name, ...rest } = benchmarks.sites[1].inputs;
export const MARRICKVILLE = rest;
void _comps;
void _id;
void _name;

const controls = (minFrontAccepted: boolean) => ({
  minLot: { value: 450, source: "LEP cl 4.1A", accepted: true },
  minFront: { value: 12, source: "DCP", accepted: minFrontAccepted },
  maxFSR: { value: 0.6, source: "LEP", accepted: true },
  maxHt: { value: 9.5, source: "LEP", accepted: true },
  minSub: { value: 250, source: "LEP", accepted: true },
});

export const PRODUCT = { type: "Attached side-by-side", title: "Torrens", quality: "Standard", beds: "4", baths: "3", cars: "1", pool: "None" };

export async function seedFeasoSites(w: World) {
  const db = w.admin;
  const site = (id: string, minFrontAccepted: boolean) =>
    db
      .from("sites")
      .update({
        site_area_m2: 600,
        frontage_m: 15,
        zone: "R2 Low Density",
        permissibility: "Permitted",
        controls: controls(minFrontAccepted),
        checks: { "Flood planning area": { s: "Clear / complies", n: "Outside the flood map" } },
        research_status: "done",
      })
      .eq("id", id);
  ok(await site(w.a.sharedSite, false), "seed shared site");
  ok(await site(w.a.privateSite, true), "seed private site");

  ok(await db.from("scenarios").update({ inputs: MARRICKVILLE, product: PRODUCT, mode: "full" }).eq("id", w.a.scenarioShared), "seed shared scenario");
  ok(await db.from("scenarios").update({ inputs: MARRICKVILLE, product: PRODUCT, mode: "quick" }).eq("id", w.a.scenarioPrivate), "seed private scenario");
  ok(await db.from("sites").update({ active_scenario_id: w.a.scenarioShared }).eq("id", w.a.sharedSite), "active shared");
  ok(await db.from("sites").update({ active_scenario_id: w.a.scenarioPrivate }).eq("id", w.a.privateSite), "active private");

  ok(
    await db
      .from("research_runs")
      .update({
        finished_at: "2026-11-28T03:00:00Z",
        step_claude: {
          date: "2026-11-28",
          summary: FINDINGS,
          planning: "FSR 0.6:1, height 9.5 m.",
          sales: "Two nearby sales.",
          gaps: "Flood certificate.",
          sources: [{ title: "NSW legislation", url: "https://legislation.nsw.gov.au/" }],
        },
      })
      .eq("id", w.a.researchShared),
    "seed research",
  );

  // Save results for the shared site only (the private one stays unsaved).
  const plan = await planRecalc(db, w.orgA);
  const shared = { ...plan, writes: plan.writes.filter((x) => x.scenarioId === w.a.scenarioShared) };
  await applyRecalc(db, shared);
}
