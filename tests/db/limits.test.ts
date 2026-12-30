/** Monthly limits per person on STAGING, inside the organisation's cap. No paid calls. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { limitFor, loadUserLimits, saveUserLimit } from "@/lib/spend/limits";
import { mySpendBand, releaseSpend, reserveSpend, settleSpend } from "@/lib/spend/ledger";
import { saveSpendSettings } from "@/lib/spend/settings";
import { createWorld, destroyWorld, must, ok, signInFresh, type World } from "./fixtures";

let w: World;
type Who = keyof World["users"];
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await destroyWorld(w);
});
beforeEach(async () => {
  const open = must(await w.admin.from("api_usage").select("id").eq("org_id", w.orgA).eq("status", "reserved"), "open") as { id: string }[];
  for (const r of open) await releaseSpend(w.admin, r.id);
  ok(await w.admin.from("user_spend_limits").delete().eq("org_id", w.orgA), "limits");
  ok(await w.admin.from("organisations").update({ monthly_spend_cap_aud: 200, analyst_monthly_limit_aud: 20 }).eq("id", w.orgA), "caps");
});
const reserve = (u: Who, amountAud = 12) => reserveSpend(w.admin, { orgId: w.orgA, siteId: null, runId: null, userId: w.users[u].id, kind: "research", amountAud });
const set = (u: Who, choice: string, amount = "") => saveUserLimit(w.users.aAdmin.client, w.orgA, w.users[u].id, choice, amount);

describe("reserve_spend and a person's limit", () => {
  it("an Analyst starts while under A$20, so the last call can go over; another Analyst isn't affected", async () => {
    expect((await reserve("aAnalyst1")).ok).toBe(true);
    expect((await reserve("aAnalyst1")).ok).toBe(true);
    expect(await reserve("aAnalyst1", 1)).toMatchObject({ ok: false, refused: true, by: "user", userSpentAud: 24, userLimitAud: 20 });
    expect((await reserve("aAnalyst2")).ok).toBe(true);
  });
  it("what counts is the actual cost once settled", async () => {
    const r = await reserve("aAnalyst2");
    if (!r.ok) throw new Error("refused");
    await settleSpend(w.admin, r.usageId, "m", { byModel: [], searches: 0, fetches: 0 }, 1.5);
    expect((await loadUserLimits(w.users.aAdmin.client, w.orgA))!.spent.get(w.users.aAnalyst2.id) ?? 0).toBeLessThan(1);
  });
  it("calls started together can't both be the last", async () => {
    const all = await Promise.all(Array.from({ length: 8 }, () => reserve("aAnalyst1")));
    expect(all.filter((r) => r.ok)).toHaveLength(2);
  });
  it("Admins have no limit unless one is set; the organisation's cap stays strict", async () => {
    expect((await reserve("aAdmin", 150)).ok).toBe(true);
    expect(await reserve("aAdmin", 60)).toMatchObject({ ok: false, by: "organisation" });
    await set("aAdmin", "own", "5");
    expect(await reserve("aAdmin", 1)).toMatchObject({ ok: false, by: "user", userLimitAud: 5 });
  });
  it("their own limit, none, A$0, and back to the default", async () => {
    await set("aAnalyst1", "own", "0");
    expect(await reserve("aAnalyst1", 1)).toMatchObject({ ok: false, by: "user" });
    await set("aAnalyst1", "none");
    for (let i = 0; i < 3; i++) expect((await reserve("aAnalyst1")).ok).toBe(true);
    await set("aAnalyst1", "default");
    expect(await reserve("aAnalyst1", 1)).toMatchObject({ ok: false, by: "user", userLimitAud: 20 });
  });
});

describe("who sees what", () => {
  it("a person learns only their own band; Viewers and Admins without a limit get none", async () => {
    const band = (u: Who) => mySpendBand(w.users[u].client, w.orgA);
    expect(await band("aAnalyst1")).toBe("ok");
    await reserve("aAnalyst1", 16);
    expect(await band("aAnalyst1")).toBe("near");
    await reserve("aAnalyst1", 4);
    expect([await band("aAnalyst1"), await band("aAnalyst2"), await band("aViewer"), await band("aAdmin"), await band("bAnalyst")]).toEqual(["used", "ok", null, null, null]);
  });
  it("only Admins with 2FA read or set limits; changes are audited", async () => {
    await set("aAnalyst1", "own", "35");
    for (const c of [w.users.aAnalyst1.client, w.users.aViewer.client, w.users.bAdmin.client, await signInFresh(w.users.aAdmin)]) {
      expect((await c.from("user_spend_limits").select("id").eq("org_id", w.orgA)).data ?? []).toHaveLength(0);
      expect((await saveUserLimit(c, w.orgA, w.users.aAnalyst2.id, "own", "500")).ok).toBe(false);
    }
    const l = (await loadUserLimits(w.users.aAdmin.client, w.orgA))!;
    expect(limitFor(l, w.users.aAnalyst1.id, "analyst")).toEqual({ choice: "own", aud: 35 });
    expect(limitFor(l, w.users.aAnalyst2.id, "analyst")).toEqual({ choice: "default", aud: 20 });
    expect(must(await w.admin.from("audit_log").select("id").eq("org_id", w.orgA).eq("entity", "user_spend_limits").eq("user_id", w.users.aAdmin.id), "audit").length).toBeGreaterThan(0);
  });
  it("the Analysts' default is saved with the budget", async () => {
    const seen = must(await w.admin.from("organisations").select("updated_at").eq("id", w.orgA).single(), "org").updated_at as string;
    const me = { orgId: w.orgA, role: "admin" as const };
    expect(await saveSpendSettings(w.users.aAdmin.client, me, { cap: "200", rate: "1.55", analystLimit: "20.5" }, seen)).toMatchObject({ ok: false });
    expect(await saveSpendSettings(w.users.aAdmin.client, me, { cap: "200", rate: "1.55", analystLimit: "45" }, seen)).toMatchObject({ ok: true });
    expect((await loadUserLimits(w.users.aAdmin.client, w.orgA))!.analystDefault).toBe(45);
  });
});
