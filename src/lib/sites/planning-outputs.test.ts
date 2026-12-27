/** Package D3: permissibility and lot sizes worked out by the lookup, on recorded sites. */
import { PACKS } from "../rules/packs";
import { describe, expect, it } from "vitest";
import { interpret } from "../planning/interpret";
import { lookUpPlanning } from "../planning/lookup";
import { FIXTURES, replayFetch, type FixtureName } from "../planning/test-fetch";
import { withCheckLater } from "./check-later";
import { applyEdit } from "./edit";
import { buildEngineRequest } from "./engine-request";
import { readFieldMeta } from "./field-meta";
import { siteGates } from "./gates";
import { offerConditions } from "./offer-conditions";
import { permissibilityOf } from "./pathways";
import { planFill, planningProposals } from "./proposals";
import { evaluateSite, requestHash } from "./results";
import { benchmarkBundle, sized, townhouseBundle } from "./test-bundle";
import { NO_MINIMUM, type Json, type PlanningRunRow, type SiteBundle, type SiteRow } from "./types";

const AT = "2026-12-27T02:00:00.000Z";
const TODAY = "2026-12-27";
const CTX = { userId: "u", at: AT };
const BLANK = { value: null, source: "Not yet entered", accepted: false };

async function lookup(name: FixtureName) {
  return lookUpPlanning(replayFetch([name]), FIXTURES[name].address, { now: new Date(AT), backoffMs: 0, attempts: 1 });
}
async function looked(name: FixtureName, site: Partial<SiteRow> = {}): Promise<SiteBundle> {
  const l = await lookup(name);
  const b = sized(benchmarkBundle(0));
  b.site = { ...b.site, address: FIXTURES[name].address, zone: null, council: null, permissibility: "Check", controls: Object.fromEntries(["minLot", "minFront", "maxFSR", "maxHt", "minSub"].map((k) => [k, BLANK])), field_meta: {}, facts: {}, ...site };
  const fill = planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r", AT, PACKS);
  b.site = { ...b.site, ...fill.patch } as SiteRow;
  b.planning = { id: "r", status: "ok", started_at: AT, finished_at: AT, updated_at: AT, step_planning: JSON.parse(JSON.stringify({ lookup: l })), proposals: JSON.parse(JSON.stringify(fill.proposals)) } as PlanningRunRow;
  return b;
}
const again = async (b: SiteBundle, name: FixtureName) => {
  const l = await lookup(name);
  const fill = planFill(b.site, planningProposals(l, interpret(l.layers, TODAY, l.lmr?.screen ?? null), b), "r2", AT, PACKS);
  return { site: { ...b.site, ...(fill.patch ?? {}) } as SiteRow, fill };
};
const meta = (b: Pick<SiteBundle, "site">) => readFieldMeta(b.site.field_meta).fields.permissibility;
const stage = (b: SiteBundle) => siteGates(b, evaluateSite(b, new Date(AT)), TODAY);
const ids = (b: SiteBundle) => stage(b).resolve.items.map((i) => i.id);
const permitTest = (b: SiteBundle) => evaluateSite(b).standards!.find((t) => t.id === "permissibility")!.status;

describe("permissibility arrives from the lookup", () => {
  it("Canterbury-Bankstown: the LEP permits it, confirmed, nothing left to do", async () => {
    const b = await looked("earlwood");
    expect([b.site.permissibility, meta(b)?.accepted, permitTest(b)]).toEqual(["Permitted", true, "pass"]);
    expect(ids(b).filter((i) => i.includes("permissibility"))).toEqual([]);
  });

  it("Inner West: via s 166, unconfirmed, so the verdict is Marginal at best until someone ticks it", async () => {
    const b = await looked("neville", { controls: benchmarkBundle(0).site.controls });
    expect([b.site.permissibility, meta(b)?.accepted, permitTest(b)]).toEqual(["Permitted", false, "unresolved"]);
    expect(stage(b).resolve.items.find((i) => i.id === "unconfirmed:permissibility")!.text).toMatch(/Permitted via Housing SEPP s 166 – Unconfirmed \(exclusions not all checked/);
    const ticked = applyEdit(b, { fieldMeta: { fields: { permissibility: true } } }, CTX).bundle;
    expect([permitTest(ticked), permissibilityOf(ticked, TODAY)!.confirmed]).toEqual(["pass", true]);
    // Looking up again keeps the tick.
    expect(meta({ site: (await again(ticked, "neville")).site })?.accepted).toBe(true);
  });

  it("no rule pack in R2: s 166, unconfirmed, no longer an open question", async () => {
    const b = await looked("gerringong");
    expect(b.site.zone).toMatch(/^R2/);
    expect([b.site.permissibility, meta(b)?.accepted]).toEqual(["Permitted", false]);
  });

  it("an override stands through another lookup; handing it back takes the rules' answer", async () => {
    const b = await looked("earlwood");
    const over = applyEdit(b, { permission: { choice: "override", value: "Prohibited", reason: "Council planner, 20 Dec" } }, CTX).bundle;
    expect([over.site.permissibility, permitTest(over)]).toEqual(["Prohibited", "fail"]);
    expect((await again(over, "earlwood")).site.permissibility).toBe("Prohibited");
    const back = applyEdit(over, { permission: { choice: "rules" } }, CTX).bundle;
    expect([back.site.permissibility, meta(back)?.accepted, meta(back)?.override]).toEqual(["Permitted", true, undefined]);
  });

  it("an answer typed before D3 stands when it agrees and shows Differs when it doesn't; nothing is overwritten", async () => {
    const agrees = await looked("earlwood", { permissibility: "Permitted" });
    expect([agrees.site.permissibility, meta(agrees)]).toEqual(["Permitted", undefined]);
    const b = await looked("earlwood", { permissibility: "Prohibited" });
    expect(b.site.permissibility).toBe("Prohibited");
    // Once by the lookup's own difference, and still there when that's gone.
    expect(ids(b).filter((i) => i.endsWith("permissibility") || i.includes("differences")).length).toBeGreaterThan(0);
    expect(ids({ ...b, planning: { ...b.planning!, proposals: [] } })).toContain("differences:permissibility");
  });

  it("townhouses are never answered by the dual occupancy rules", () => {
    expect(permissibilityOf({ ...townhouseBundle(), planning: { step_planning: {} } as never }, TODAY)).toBeNull();
  });
});

describe("minimum lot sizes", () => {
  it("off the Lot Size Map in the Inner West: the pack says there's no minimum, confirmed", async () => {
    const b = await looked("neville");
    const c = (b.site.controls as Record<string, unknown>).minSub;
    const lotMap = (await lookup("neville")).layers.find((x) => x.key === "lotSize")!;
    expect(lotMap.status).toBe("not found");
    expect(c).toMatchObject({ value: null, none: true, accepted: true, source: expect.stringMatching(/^From rule pack IW: .*not on the Lot Size Map$/) });
    expect((await again(b, "neville")).fill.proposals.find((p) => p.field === "minSub")).toMatchObject({ outcome: "same", display: NO_MINIMUM });
    // A blank on an older site says looking up again answers it.
    const old = { ...b, site: { ...b.site, controls: { ...(b.site.controls as object), minSub: BLANK } as Json } };
    expect(stage(old).resolve.items.find((i) => i.id === "gaps:minSub")!.text).toMatch(/no minimum: look up planning again/);
  });

  it("a map that didn't load never reads as no minimum", async () => {
    const l = await lookup("neville");
    const layers = l.layers.map((x) => (x.key === "lotSize" ? { ...x, status: "failed" as const, features: [] } : x));
    const b = sized(benchmarkBundle(0));
    expect(planningProposals({ ...l, layers }, interpret(layers, TODAY, null), b).some((p) => p.none)).toBe(false);
  });

  const later = (b: SiteBundle, id: string): SiteBundle => {
    const { resolve } = stage(b);
    return { ...b, site: { ...b.site, check_later: withCheckLater(b, resolve.checkLater, resolve.items.find((i) => i.id === id)!, { by: "u", at: AT }) as unknown as Json } };
  };

  it("a blank minimum accepted to check later: 'Not known – check later', Marginal at best, gate clear, and an offer condition", async () => {
    const full = benchmarkBundle(0, { site: { status: "full" } });
    const blank = { ...full, site: { ...full.site, controls: { ...(full.site.controls as object), minLot: BLANK } as Json } };
    expect(evaluateSite(blank).status).not.toBe("ok");
    const b = later(blank, "gaps:minLot");
    const r = evaluateSite(b);
    expect(r.status).toBe("ok");
    expect(r.standards!.find((t) => t.id === "siteArea")).toEqual({ id: "siteArea", label: expect.any(String), status: "unresolved", detail: "Not known – check later" });
    expect(r.full!.verdict).toBe("marginal");
    expect(JSON.stringify(buildEngineRequest(b).site)).not.toContain('"minLot":0');
    const s = stage(b);
    expect([s.resolve.items.map((i) => i.id).includes("gaps:minLot"), s.resolve.checkLater.map((i) => i.id)]).toEqual([false, ["gaps:minLot"]]);
    expect(s.gates.full.items.find((i) => i.id === "full.result")!.state).toBe("done");
    expect(offerConditions(b, s.resolve, s.evaluation, TODAY).some((c) => c.covers.includes("gaps:minLot"))).toBe(true);
    // A figure ends it.
    const found = applyEdit(b, { controls: { minLot: { value: 450, source: "LEP", accepted: true } } }, CTX).bundle;
    expect([buildEngineRequest(found).site.undetermined, stage(found).resolve.checkLater]).toEqual([undefined, []]);
  });

  it("only lot sizes: a blank FSR can't be left, and no other request gains a key", () => {
    const b = benchmarkBundle(0);
    const blank = { ...b, site: { ...b.site, controls: { ...(b.site.controls as object), maxFSR: BLANK } as Json } };
    expect(() => later(blank, "gaps:maxFSR")).not.toThrow();
    expect(buildEngineRequest(later(blank, "gaps:maxFSR")).site).not.toHaveProperty("undetermined");
    expect(buildEngineRequest(b).site).not.toHaveProperty("undetermined");
    expect(requestHash(buildEngineRequest({ ...b, site: { ...b.site, check_later: {} as Json } }))).toBe(requestHash(buildEngineRequest(b)));
  });
});
