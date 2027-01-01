import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sessionEnded, twoFactorNotice, twoFactorStatus } from "./two-factor";
import { resetTwoFactor } from "./two-factor-run";

const on = { factors: [{ status: "verified" }] } as never;
const reset = { app_metadata: { two_factor_reset: true } } as never;

it("the status of each member", () => {
  expect(twoFactorStatus("viewer", on)).toBe("2FA on");
  expect(twoFactorStatus("analyst", {})).toBe("2FA off (optional)");
  expect(twoFactorStatus("analyst", { factors: [{ status: "unverified" }] } as never)).toBe("2FA off (optional)");
  expect(twoFactorStatus("admin", {})).toBe("2FA needed, not set up yet");
  for (const role of ["admin", "analyst"] as const) expect(twoFactorStatus(role, reset)).toBe("2FA reset, not set up again yet");
  // A reset that stopped before removing the authenticator.
  expect(twoFactorStatus("analyst", { ...(on as object), ...(reset as object) })).toBe("2FA on");
});

it("a session has ended only when Supabase says so, never when it can't be asked", () => {
  for (const e of [{ name: "AuthSessionMissingError" }, { code: "session_not_found" }, { code: "user_not_found" }, { code: "bad_jwt" }]) expect(sessionEnded(e)).toBe(true);
  for (const e of [{ name: "AuthRetryableFetchError" }, { code: "over_request_rate_limit" }, { code: "unexpected_failure" }, {}]) expect(sessionEnded(e)).toBe(false);
});

it("the notices say what changed and who to contact", () => {
  const all = (["on", "off", "reset"] as const).map((c) => twoFactorNotice(c, "help@example.com"));
  expect(new Set(all.map((n) => n.subject)).size).toBe(3);
  for (const n of all) expect(n.text).toContain("contact help@example.com.");
  expect(all[2].text).toContain("An Admin reset two-factor authentication");
  expect(twoFactorNotice("off", null).text).toContain("contact your Admin.");
});

describe("a reset, step by step", () => {
  const me = { id: "admin", orgId: "org" };
  const m = { id: "m1", user_id: "u1", role: "analyst", display_name: null };
  const bad = { error: { code: "broken" } };

  /** `fails`: the step that goes wrong. */
  function run(fails?: string) {
    const steps: string[] = [];
    const step = (name: string, result: object = { error: null }) => async () => (steps.push(name), fails === name ? bad : result);
    const db = {
      rpc: vi.fn(async (_: string, a: { p_detail: { event: string; step?: string } }) => (steps.push([a.p_detail.event, a.p_detail.step].filter(Boolean).join(":")), fails === "log" ? bad : { error: null })),
      auth: { mfa: { listFactors: async () => ({ data: { totp: [{ id: "mine", status: "verified" }] } }), challengeAndVerify: step("code") } },
    } as unknown as SupabaseClient;
    const others = { select: () => others, eq: () => others, neq: () => others, limit: async () => ({ data: [], error: null }) };
    const secret = {
      from: () => others,
      rpc: step("end_sessions"),
      auth: {
        admin: {
          getUserById: async () => ({ data: { user: { id: "u1", email: "a@example.com", factors: [{ id: "f1", status: "verified" }, { id: "f2", status: "unverified" }] } }, error: null }),
          updateUserById: step("mark"),
          mfa: { deleteFactor: step("remove") },
        },
      },
    } as unknown as SupabaseClient;
    vi.spyOn(console, "error").mockImplementation(() => {});
    return resetTwoFactor(db, secret, me, m, "123456").then((r) => ({ r, steps }));
  }

  it("code, record, mark, sign out, then remove every authenticator", async () => {
    expect(await run()).toEqual({ r: { ok: true, email: "a@example.com" }, steps: ["code", "two_factor_reset", "mark", "end_sessions", "remove", "remove"] });
  });

  it("nothing happens without a right code, or a record of it", async () => {
    expect((await run("code")).steps).toEqual(["code"]);
    expect((await run("log")).steps).toEqual(["code", "two_factor_reset"]);
  });

  it.each([
    ["mark", "two_factor_reset_failed:mark", "Nothing was changed"],
    ["end_sessions", "two_factor_reset_failed:sign_out", "couldn't be signed out"],
    ["remove", "two_factor_reset_failed:remove", "authenticator couldn't be removed"],
  ])("%s fails: it stops there, says so and records it", async (fails, recorded, says) => {
    const { r, steps } = await run(fails);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining(says) });
    expect(steps.slice(-2)).toEqual([fails, recorded]);
  });
});
