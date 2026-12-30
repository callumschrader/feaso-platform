/**
 * Package D5b against STAGING: published rule packs (who may read and add
 * them, start dates, withdrawing, rolling back), what a site uses, and two
 * organisations kept apart.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { FIXTURES, replayFetch } from "@/lib/planning/test-fetch";
import { sydneyDay } from "@/lib/rules/label";
import { packById, PACKS } from "@/lib/rules/packs";
import type { RulePack } from "@/lib/rules/types";
import { packsOf } from "@/lib/rules/versions";
import { loadSiteBundle } from "@/lib/sites/load";
import { runPlanningLookup } from "@/lib/sites/planning-run";
import { coveringPackOf } from "@/lib/sites/pathways";
import { buildEngineRequest } from "@/lib/sites/engine-request";
import { evaluateSite, requestHash } from "@/lib/sites/results";
import { refreshListBlock, type Actor } from "@/lib/sites/save";
import { currencyOf } from "@/lib/sites/staleness";
import { createWorld, destroyWorld, must, type TestUser, type World } from "./fixtures";
import { createShared } from "./share-fixtures";

let w: World;
let siteA: string;
let siteB: string;
let packId: string;
const today = sydneyDay(new Date());
const tomorrow = sydneyDay(new Date(Date.now() + 36 * 3_600_000));
const bundle = async (u: TestUser, id: string) => (await loadSiteBundle(u.client, id, { includeResearch: true }))!;
const copy = (version: number, over: Partial<RulePack> = {}): RulePack => ({ ...structuredClone(packById(packId)!), version, ...over });
const publish = (u: TestUser, org: string, pack: RulePack | null, over: object = {}) =>
  u.client.from("rule_pack_versions").insert({ org_id: org, pack_id: pack?.id ?? packId, version: pack?.version, starts_on: today, pack, ...over });
const nameA = async () => coveringPackOf(await bundle(w.users.aAnalyst1, siteA))?.name;
let n: number;

beforeAll(async () => {
  w = await createWorld();
  const make = async (u: TestUser, org: string) => {
    const me: Actor = { userId: u.id, orgId: org, role: "analyst" };
    const r = await createShared(u.client, me, { name: "Packs", address: FIXTURES.earlwood.address });
    if (!r.ok) throw new Error(r.error);
    expect((await runPlanningLookup(u.client, me, r.siteId, replayFetch(["earlwood"]))).ok).toBe(true);
    return r.siteId;
  };
  [siteA, siteB] = await Promise.all([make(w.users.aAnalyst1, w.orgA), make(w.users.bAnalyst, w.orgB)]);
  const pack = coveringPackOf(await bundle(w.users.aAnalyst1, siteA))!;
  packId = pack.id;
  n = pack.version;
});
afterAll(async () => {
  await destroyWorld(w);
});

describe("with nothing published", () => {
  it("a site has no packs of its own and uses the built-in list", async () => {
    const b = await bundle(w.users.aAnalyst1, siteA);
    expect(b.rulePacks).toBeUndefined();
    expect(packsOf(b)).toBe(PACKS);
  });
});

describe("who may publish", () => {
  it("only an Admin of the organisation; and only as themselves; state packs never", async () => {
    for (const u of [w.users.aAnalyst1, w.users.aViewer, w.users.bAnalyst]) expect((await publish(u, w.orgA, copy(n + 1))).error?.code, "not an Admin").toBe("42501");
    expect((await publish(w.users.aAdmin, w.orgB, copy(n + 1))).error?.code, "another organisation").toBe("42501");
    expect((await publish(w.users.aAdmin, w.orgA, copy(n + 1), { published_by: w.users.aAnalyst1.id })).error?.code, "as someone else").toBe("42501");
    expect((await publish(w.users.aAdmin, w.orgA, { ...structuredClone(packById("STATE-LMR")!) })).error?.code, "a state pack").toBe("23514");
    expect((await publish(w.users.aAdmin, w.orgA, copy(n + 1), { version: n + 2 })).error?.code, "a version that isn't the pack's").toBe("23514");
  });
});

describe("a published version", () => {
  it("is used by that organisation's sites only, and their Sites list values go stale", async () => {
    const before = await currencyOf(w.admin, [siteA, siteB]);
    expect([before.get(siteA)?.list, before.get(siteB)?.list]).toEqual([true, true]);
    must(await publish(w.users.aAdmin, w.orgA, copy(n + 1, { name: "Published by A" })).select("id"), "publish");
    expect(await nameA()).toBe("Published by A");
    const b = await bundle(w.users.bAnalyst, siteB);
    expect(b.rulePacks).toBeUndefined();
    expect(coveringPackOf(b)?.name).toBe(packById(packId)!.name);
    const after = await currencyOf(w.admin, [siteA, siteB]);
    expect([after.get(siteA), after.get(siteB)]).toEqual([{ results: true, list: false }, { results: true, list: true }]);
  });

  it("saving the site brings its list value up to date, and the engine request doesn't move", async () => {
    const u = w.users.aAnalyst1;
    const b = await bundle(u, siteA);
    expect(requestHash(buildEngineRequest(b))).toBe(requestHash(buildEngineRequest({ ...b, rulePacks: undefined })));
    await refreshListBlock(u.client, { userId: u.id, orgId: w.orgA, role: "analyst" }, b, evaluateSite(b));
    expect((await currencyOf(w.admin, [siteA])).get(siteA)).toEqual({ results: true, list: true });
  });

  it("members read it, other organisations don't, and nobody changes or deletes it", async () => {
    const read = async (u: TestUser) => [((await u.client.from("rule_pack_versions").select("id")).data ?? []).length, ((await u.client.from("current_rule_packs").select("pack_id")).data ?? []).length];
    for (const u of [w.users.aAdmin, w.users.aAnalyst2, w.users.aViewer]) expect(await read(u)).toEqual([1, 1]);
    expect(await read(w.users.bAnalyst)).toEqual([0, 0]);
    expect((await w.users.aAdmin.client.from("rule_pack_versions").update({ note: "x" }).eq("org_id", w.orgA)).error?.code).toBe("42501");
    expect((await w.users.aAdmin.client.from("rule_pack_versions").delete().eq("org_id", w.orgA)).error?.code).toBe("42501");
    const log = must(await w.admin.from("audit_log").select("action, user_id").eq("org_id", w.orgA).eq("entity", "rule_pack_versions"), "audit");
    expect(log).toEqual([{ action: "create", user_id: w.users.aAdmin.id }]);
  });

  it("waits for its start day", async () => {
    must(await publish(w.users.aAdmin, w.orgA, copy(n + 2, { name: "From tomorrow" }), { starts_on: tomorrow }).select("id"), "publish");
    expect(await nameA()).toBe("Published by A");
  });

  it("can't take a number already passed", async () => {
    expect((await publish(w.users.aAdmin, w.orgA, copy(n + 1))).error?.code).toBe("23505");
  });

  it("that breaks the pack checks isn't used: the built-in one is, and the problem is logged", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    must(await publish(w.users.aAdmin, w.orgA, copy(n + 3, { name: "Broken", rules: [] })).select("id"), "publish");
    expect(await nameA()).toBe(packById(packId)!.name);
    expect(log.mock.calls.flat().join(" ")).toMatch(new RegExp(`${packId} v${n + 3} isn't used`));
    log.mockRestore();
  });

  it("rolls back by publishing the earlier one again, and withdrawn goes back to the file", async () => {
    must(await publish(w.users.aAdmin, w.orgA, copy(n + 4, { name: "Published by A" }), { restored_from: n + 1 }).select("id"), "roll back");
    expect(await nameA()).toBe("Published by A");
    must(await publish(w.users.aAdmin, w.orgA, null, { version: n + 5 }).select("id"), "withdraw");
    const b = await bundle(w.users.aAnalyst1, siteA);
    expect(b.rulePacks).toBeUndefined();
    expect(coveringPackOf(b)?.name).toBe(packById(packId)!.name);
  });
});
