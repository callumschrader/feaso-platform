import { describe, expect, it } from "vitest";
import { canCheckLater, readCheckLater, withCheckLater } from "./check-later";
import { buildEngineRequest } from "./engine-request";
import { siteGates } from "./gates";
import { listBasis } from "./list-block";
import { offerConditions } from "./offer-conditions";
import { evaluateSite, requestHash } from "./results";
import { blankCheckItem } from "./to-resolve";
import { benchmarkBundle } from "./test-bundle";
import type { Json, SiteBundle, SiteRow } from "./types";

const AT = "2026-12-27T00:00:00.000Z";
const TODAY = "2026-12-27";
const stage = (b: SiteBundle) => siteGates(b, evaluateSite(b, new Date(AT)), TODAY);
const base = (site: Partial<SiteRow> = {}) => benchmarkBundle(0, { site: { site_area_accepted: false, site_area_source: "Agent", ...site } });
const later = (b: SiteBundle, id: string): SiteBundle => {
  const { resolve } = stage(b);
  const item = resolve.items.find((i) => i.id === id)!;
  return { ...b, site: { ...b.site, check_later: withCheckLater(b, resolve.checkLater, item, { by: "u", at: AT }) as unknown as Json } };
};
const ID = "unconfirmed:siteArea";
const gateItem = (b: SiteBundle, gate: "quick" | "full" | "offer", id: string) => stage(b).gates[gate].items.find((i) => i.id === id)!;

describe("accept and check later", () => {
  it("clears the current gates and moves to its own list, with the verdict and the engine request as they were", () => {
    const b = base();
    const done = later(b, ID);
    expect(gateItem(b, "quick", "quick.areaFrontage").state).toBe("open");
    expect(gateItem(b, "full", "full.unconfirmed").state).toBe("open");
    expect(gateItem(done, "quick", "quick.areaFrontage").state).toBe("done");
    expect(gateItem(done, "full", "full.unconfirmed").state).toBe("done");
    const [was, now] = [stage(b).resolve, stage(done).resolve];
    expect(now.count).toBe(was.count - 1);
    expect(now.checkLater.map((i) => i.id)).toEqual([ID]);
    expect(requestHash(buildEngineRequest(done))).toBe(requestHash(buildEngineRequest(b)));
    expect(evaluateSite(done).full?.verdict).not.toBe("go");
    // The Sites list's saved count is worked out again.
    expect(listBasis(done, null, TODAY)).not.toBe(listBasis(b, null, TODAY));
  });

  it("opens again when the value changes, not when only its source does", () => {
    const done = later(base(), ID);
    const ids = (site: Partial<SiteRow>) => stage({ ...done, site: { ...done.site, ...site } }).resolve.checkLater.map((i) => i.id);
    expect(ids({ site_area_source: "Another agent" })).toEqual([ID]);
    expect(ids({ site_area_m2: 640 })).toEqual([]);
    expect(stage({ ...done, site: { ...done.site, site_area_m2: 640 } }).resolve.items.map((i) => i.id)).toContain(ID);
    // Confirmed: off both lists.
    const ok = stage({ ...done, site: { ...done.site, site_area_accepted: true } }).resolve;
    expect([...ok.items, ...ok.checkLater].map((i) => i.id)).not.toContain(ID);
  });

  it("is a ticked condition of the offer, which clears Offer made only once saved (the same rule as other items)", () => {
    const done = later(base(), ID);
    const s = stage(done);
    const c = offerConditions(done, s.resolve, s.evaluation, TODAY).find((x) => x.key === "survey:siteArea")!;
    expect(c).toMatchObject({ include: true, saved: false, covers: expect.arrayContaining([ID]) });
    expect(c.from).toContain("Check later");
    const holds = (b: SiteBundle) => gateItem(b, "offer", "offer.openItems").items.map((i) => i.id).includes(ID);
    expect(holds(done)).toBe(true);
    const offer = (include: boolean) => ({ ...done, offer: { target_margin_pct: null, min_margin_pct: 15, conditions: [{ key: c.key, include, text: null, custom: false }], risks: [], updated_at: AT } }) as unknown as SiteBundle;
    expect(holds(offer(true))).toBe(false);
    expect(holds(offer(false))).toBe(true);
    // Still listed after Offer made, to clear in due diligence.
    const made = offer(true);
    expect(stage({ ...made, site: { ...made.site, status: "offer" } }).resolve.checkLater.map((i) => i.id)).toEqual([ID]);
  });

  it("every value accepted this way becomes a condition, our own floor area too", () => {
    const b = benchmarkBundle(0);
    b.site = { ...b.site, controls: { ...(b.site.controls as object), maxFSR: { value: 0.5, source: "Map", accepted: false } } as Json };
    const done = later(b, "unconfirmed:maxFSR");
    const s = stage(done);
    expect(offerConditions(done, s.resolve, s.evaluation, TODAY).find((x) => x.covers.includes("unconfirmed:maxFSR"))).toMatchObject({ include: true });
  });

  it("isn't offered for deal-breakers, failed tests, blanks, differences, duplicates or sales", () => {
    const can = (id: string, group: string, field = "x") => canCheckLater({ id, group, field } as never);
    expect(can(ID, "unconfirmed")).toBe(true);
    for (const [id, group] of [["flags:check:Flood planning area", "flags"], ["flags:fail:fsr", "flags"], ["gaps:maxFSR", "gaps"], ["differences:planning:zone", "differences"], ["duplicates:s1", "duplicates"]]) expect(can(id, group)).toBe(false);
    expect(can("unconfirmed:sale:s1", "unconfirmed", "sales")).toBe(false);
  });

  it("a stored entry for something that can't wait is ignored, and malformed ones are dropped", () => {
    const b = benchmarkBundle(0, { site: { site_area_m2: null } });
    const id = stage(b).resolve.items.find((i) => i.group === "gaps")!.id;
    expect(stage({ ...b, site: { ...b.site, check_later: { [id]: { basis: "x" } } } }).resolve.items.map((i) => i.id)).toContain(id);
    expect(readCheckLater({ a: 1, b: { label: "x" }, c: { basis: "h" } })).toEqual({ c: { basis: "h", label: "", note: null, by: null, at: null } });
  });

  it("taking one off the list keeps the others and drops stale entries", () => {
    const two = later(later(base({ frontage_accepted: false }), ID), "unconfirmed:frontage");
    const changed = { ...two, site: { ...two.site, frontage_m: 99 } };
    const r = stage(two).resolve;
    expect(Object.keys(withCheckLater(two, r.checkLater, r.checkLater[0], null))).toEqual([r.checkLater[1].id]);
    const c = stage(changed).resolve;
    expect(Object.keys(withCheckLater(changed, c.checkLater, c.items.find((i) => i.id === "unconfirmed:frontage")!, { by: "u", at: AT })).sort()).toEqual(["unconfirmed:frontage", ID].sort());
  });
});

describe("a checklist item nobody has answered (D4)", () => {
  const ITEM = "Contamination (previous uses)";
  const b = benchmarkBundle(0, { site: { checks: {} } });
  const item = blankCheckItem(b, ITEM)!;
  const parked: SiteBundle = { ...b, site: { ...b.site, check_later: withCheckLater(b, [], item, { by: "u", at: AT }) as unknown as Json } };
  it("isn't an item until someone puts it on the list, and leaves the figures alone", () => {
    const all = (x: SiteBundle) => [stage(x).resolve.items, stage(x).resolve.checkLater].map((l) => l.some((i) => i.id === item.id));
    expect([all(b), all(parked)]).toEqual([[false, false], [false, true]]);
    expect(stage(parked).resolve.count).toBe(stage(b).resolve.count);
    expect(requestHash(buildEngineRequest(parked))).toBe(requestHash(buildEngineRequest(b)));
  });
  it("is a ticked condition of the offer, and comes off once it's answered", () => {
    const s = stage(parked);
    expect(offerConditions(parked, s.resolve, s.evaluation, TODAY).find((c) => c.key === `todo:${ITEM}`)).toMatchObject({ include: true });
    const answered = { ...parked, site: { ...parked.site, checks: { [ITEM]: { s: "Clear / complies", n: "" } } as Json } };
    expect(stage(answered).resolve.checkLater.map((i) => i.id)).not.toContain(item.id);
    expect(blankCheckItem(answered, ITEM)).toBeNull();
  });
});
