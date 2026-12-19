import { describe, expect, it } from "vitest";
import type { Frontage } from "../planning/boundaries";
import { interpret } from "../planning/interpret";
import { lookUpPlanning, type PlanningLookup } from "../planning/lookup";
import { FIXTURES, replayFetch } from "../planning/test-fetch";
import { benchmarkBundle } from "./test-bundle";
import { roadConstraint, settleConstraints } from "./lookup-constraints";
import { researchProposals } from "./research-proposals";
import type { ResearchOutput } from "../research/validate";

const earlwood = async () => {
  const l = await lookUpPlanning(replayFetch(["earlwood"]), FIXTURES.earlwood.address, { now: new Date("2026-12-19T02:00:00Z"), backoffMs: 0, attempts: 1 });
  return { l, found: interpret(l.layers, "2026-12-19", null) };
};
const withRoads = (...fs: Partial<Frontage>[]): PlanningLookup =>
  ({ site: { urls: ["lots", "corridors", "https://roads.example/q"], analysis: { frontages: fs.map((f) => ({ road: "HOMER ST", role: "primary", majorRoad: false, ...f })) } } }) as unknown as PlanningLookup;

describe("roadConstraint", () => {
  it("43 Prince Edward Ave: a local road on the recorded road network, so not found", async () => {
    const { l } = await earlwood();
    expect(roadConstraint(l)).toMatchObject({ status: "not found", from: "lookup", note: expect.stringContaining("Prince Edward Ave as a local road"), sourceUrl: l.site!.urls[2] });
  });

  it("major: found, also on a lookup from before the class was kept", () => {
    expect(roadConstraint(withRoads({ hierarchy: 3, majorRoad: true }))).toMatchObject({ status: "found", note: expect.stringContaining("Homer St as an arterial road") });
    expect(roadConstraint(withRoads({ majorRoad: true })).status).toBe("found");
  });

  it("never reads as clear when the road may be classified, wasn't matched, or wasn't read", () => {
    for (const l of [withRoads({ hierarchy: 4 }), withRoads({ hierarchy: 5 }), withRoads({ hierarchy: null }), withRoads({}), withRoads({ hierarchy: 6 }, { hierarchy: null, role: "corner" }), withRoads(), null]) {
      expect(roadConstraint(l)).toMatchObject({ status: "not checked", note: expect.stringContaining("schedule of classified roads") });
    }
    // A sliver of boundary isn't a frontage.
    expect(roadConstraint(withRoads({ hierarchy: 6 }, { hierarchy: 2, majorRoad: true, role: "minor" })).status).toBe("not found");
  });
});

describe("settleConstraints", () => {
  const web = (item: ResearchOutput["constraints"][number]["item"], status: "found" | "not found" | "not checked") => ({ item, status, note: "web", sourceUrl: status === "not checked" ? null : "https://council.example/a" });
  const by = (cs: ResearchOutput["constraints"]) => Object.fromEntries(cs.map((c) => [c.item, [c.status, c.from ?? "web"]]));

  it("the maps fill what the web left open; a mapped hazard stands; the web's own findings are kept", async () => {
    const { l, found } = await earlwood();
    const r = by(settleConstraints([web("flood", "found"), web("acidSulfate", "not found"), web("heritage", "not checked"), web("contamination", "not found")], l, found));
    expect(r.flood).toEqual(["found", "web"]);
    expect(r.acidSulfate).toEqual(["found", "lookup"]); // mapped on the Portal
    expect(r.heritage).toEqual(["not found", "lookup"]);
    expect(r.contamination).toEqual(["not found", "web"]);
    expect(r.slope).toEqual(["not checked", "web"]); // no landslide map isn't an answer on slope
    expect(r.roads).toEqual(["not found", "lookup"]);
    expect(r).not.toHaveProperty("easements");
    expect(r).not.toHaveProperty("trees");
  });

  it("without a lookup nothing is filled in; an easement or tree a page showed is kept", () => {
    const r = by(settleConstraints([web("trees", "found"), web("easements", "not checked")], null, null));
    expect(r.trees).toEqual(["found", "web"]);
    expect(r).not.toHaveProperty("easements");
    expect(Object.entries(r).filter(([k]) => k !== "trees").every(([, v]) => v[0] === "not checked")).toBe(true);
  });

  it("into the checklist: the road class with its own source; mapped hazards aren't proposed twice", async () => {
    const { l, found } = await earlwood();
    const out = { controls: {}, listing: null, constraints: settleConstraints([], l, found) } as unknown as ResearchOutput;
    const p = researchProposals(out, null, benchmarkBundle(0), "2026-12-19T02:00:00Z");
    expect(p.map((x) => x.field)).toEqual(["check:Classified road, road widening or access"]);
    expect(p[0]).toMatchObject({ value: { s: "", n: expect.stringContaining("Confirm via s10.7") }, source: "NSW road network (Spatial Services), 19 Dec 2026" });
  });
});
