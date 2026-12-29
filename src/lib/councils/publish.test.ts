import { describe, expect, it } from "vitest";
import { packById } from "../rules/packs.ts";
import type { RulePack } from "../rules/types.ts";
import { evidenceOf, fingerprint, inForceOn, nextVersion, noteOf, overtaken, refusals, storedCopy, type Target, type VersionRow } from "./publish.ts";
import type { Item } from "./draft.ts";

const TODAY = "2026-12-29";
const RW = packById("RANDWICK")!;
const row = (version: number, starts_on: string, over: Partial<VersionRow> = {}): VersionRow => ({ id: `v${version}`, org_id: "o", pack_id: "RANDWICK", version, starts_on, pack: { ...RW, version }, note: null, restored_from: null, published_by: "u", created_at: TODAY, ...over });
const target = (over: Partial<Target> = {}, recheck: string | null = "2027-12-29"): Target => ({ packId: "RANDWICK", version: 2, startsOn: TODAY, pack: storedCopy(RW, 2, recheck), restoredFrom: null, ...over });

describe("which version is in force", () => {
  const rows = [row(2, "2026-12-01"), row(3, "2027-02-01"), row(4, "2026-12-20", { pack: null })];
  it("the highest that has started, withdrawn ones included", () => {
    expect(inForceOn(rows, "2026-12-10").map((r) => r.version)).toEqual([2]);
    expect(inForceOn(rows, "2027-03-01").map((r) => r.version)).toEqual([4]);
    expect(inForceOn(rows, "2026-11-01")).toEqual([]);
  });
  it("numbers carry on from the highest there has been, or from the built-in file", () => {
    expect([nextVersion(rows, "RANDWICK"), nextVersion([], "RANDWICK"), nextVersion([], "MADEUP")]).toEqual([5, RW.version + 1, 1]);
  });
  it("a new version overtakes one still waiting for a later day, not one already in force", () => {
    expect(overtaken([row(2, "2026-12-01"), row(3, "2027-02-01")], "RANDWICK", TODAY).map((r) => r.version)).toEqual([3]);
    expect(overtaken([row(2, "2026-12-01"), row(3, "2027-02-01")], "RANDWICK", "2027-06-01")).toEqual([]);
    // Replaced already: the same day it started, or before its day came.
    expect(overtaken([row(2, TODAY), row(3, TODAY)], "RANDWICK", TODAY)).toEqual([]);
    expect(overtaken([row(2, "2027-02-01"), row(3, TODAY)], "RANDWICK", TODAY)).toEqual([]);
    expect(overtaken([row(2, "2027-02-01"), row(3, "2027-01-15")], "RANDWICK", TODAY).map((r) => r.version)).toEqual([3]);
  });
});

describe("why it can't be published", () => {
  it("nothing, for a sound pack today or later", () => {
    expect(refusals(target(), [], TODAY)).toEqual([]);
    expect(refusals(target({ startsOn: "2027-03-01" }), [], TODAY)).toEqual([]);
    expect(refusals(target({ pack: null }), [], TODAY)).toEqual([]);
  });
  it.each([
    ["a day already past", { startsOn: "2026-12-28" }, /start date has passed/],
    ["a day that isn't one", { startsOn: "2027-02-30" }, /day it starts/],
    ["a number taken meanwhile", { version: 3 }, /Another version/],
    ["a recheck date before it starts", { pack: storedCopy(RW, 2, TODAY) }, /recheck date/],
    ["a pack that breaks the built-in checks", { pack: storedCopy({ ...RW, rules: [] }, 2, null) }, /./],
    ["another pack's land", { packId: "MADEUP", version: 1, pack: storedCopy({ ...RW, id: "MADEUP" }, 1, null) }, /same land as RANDWICK/],
    ["an id that isn't its row's", { pack: { ...storedCopy(RW, 2, null), id: "OTHER" } }, /./],
  ] as [string, Partial<Target>, RegExp][])("%s", (_, over, why) => {
    expect(refusals(target(over), [], TODAY).join("; ")).toMatch(why);
  });
  it("another published council on the same land, now or still to come", () => {
    const other = { ...RW, id: "MADEUP", version: 1, applies: { ...RW.applies!, lep: "Madeup LEP 2020" } } as RulePack;
    const mine = storedCopy({ ...other, id: "SECOND" }, 1, null);
    for (const day of ["2026-12-01", "2027-06-01"]) expect(refusals(target({ packId: "SECOND", version: 1, pack: mine }), [row(1, day, { pack_id: "MADEUP", pack: other })], TODAY).join()).toMatch(/same land as MADEUP/);
  });
  it("an old recheck date doesn't stop going back to an earlier version", () => {
    expect(refusals(target({ pack: storedCopy(RW, 2, "2026-01-01"), restoredFrom: 1 }), [], TODAY)).toEqual([]);
  });
});

it("the stored copy never carries what checks have found", () => {
  const p = storedCopy({ ...RW, newer: [{ kind: "dcp", title: "x", date: null, url: null, note: null }] }, 7, null);
  expect(p).toMatchObject({ version: 7, recheckBy: null });
  expect(p).not.toHaveProperty("newer");
});

it("the fingerprint moves with the pack, the date, the draft and any version added", () => {
  const f = fingerprint(target(), [], "t1");
  expect(fingerprint(target(), [], "t1")).toBe(f);
  const others = [fingerprint(target({ startsOn: "2027-01-01" }), [], "t1"), fingerprint(target({}, null), [], "t1"), fingerprint(target(), [], "t2"), fingerprint(target(), [row(2, TODAY)], "t1")];
  expect(new Set([f, ...others]).size).toBe(5);
});

describe("kept with the version", () => {
  const item = (over: Partial<Item>) => ({ what: "Max building height", value: "9 m", document: "Madeup LEP", clause: "cl 4.3", page: 3, quotes: [{ page: 3, quote: "nine metres", state: "found" }], state: "auto", decision: null, ...over }) as Item;
  it("where each rule came from and how it was settled; one nobody reviewed says so", () => {
    const e = evidenceOf("d1", { items: [item({}), item({ state: "reviewed", decision: { action: "dismiss", reason: "a heading", text: "Dismissed, reviewed by Sam" } }), item({ state: "open" })], others: { kept: [], dropped: [{ title: "Old Plan", why: "industrial land", role: "not_applicable", documentId: null, evidence: [], missing: true, land: null, suburbs: [], url: null, by: "person" }] } });
    expect(e).toMatchObject({ draft: "d1", items: [{ how: "Confirmed by the checks", quotes: [{ page: 3, quote: "nine metres" }] }, { how: "Dismissed, reviewed by Sam: a heading" }, { how: "Not reviewed: published as unconfirmed" }], plans: [{ title: "Old Plan", none: "industrial land" }] });
  });
  it("too long: the pages stay and the quotes go", () => {
    const long = Array.from({ length: 1000 }, () => item({ quotes: [{ page: 3, quote: "x".repeat(1200), state: "found" }] as Item["quotes"] }));
    const e = evidenceOf("d1", { items: long, others: { kept: [], dropped: [] } });
    expect(e.trimmed).toBe(true);
    expect(e.items[0]).toMatchObject({ page: 3, quotes: [] });
  });
  it("a note never keeps contact details", () => {
    expect(noteOf("Updated for the 2027 DCP, call 0412 345 678")).not.toMatch(/0412/);
    expect([noteOf(" "), noteOf(3)]).toEqual([null, null]);
  });
});
