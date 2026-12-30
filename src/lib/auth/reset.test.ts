import { describe, expect, it } from "vitest";
import { isPublicPath, safeNextPath } from "./paths";
import { cameFromLink, justSent, readResetFailure, resetFailureText } from "./reset";

describe("forgot password", () => {
  it("both pages open signed out, and sign-in never bounces back to the request form", () => {
    expect(["/auth/forgot", "/auth/reset", "/auth/set-password", "/auth/mfa", "/auth/resetx"].map(isPublicPath)).toEqual([true, true, false, false, false]);
    expect(safeNextPath("/auth/reset")).toBe("/auth/reset");
    expect(safeNextPath("/auth/forgot")).toBe("/");
  });

  it("a failed send reads back; anything else is nothing", () => {
    const f = { at: "2026-12-30T01:00:00.000Z", why: "x" };
    expect(readResetFailure({ reset_email_failed: f })).toEqual(f);
    for (const bad of [null, undefined, {}, { reset_email_failed: null }, { reset_email_failed: { at: "nope", why: "x" } }]) expect(readResetFailure(bad)).toBeNull();
  });

  it("says why in words, and a second try within a minute or so is no failure", () => {
    expect(resetFailureText("email_address_not_authorized", 400)).toContain("project team");
    expect(resetFailureText(undefined, 429)).toContain("limit");
    expect(resetFailureText(undefined, 500)).toContain("500");
    const now = new Date("2026-12-30T01:01:00Z");
    expect([justSent({ recovery_sent_at: "2026-12-30T01:00:10Z" }, now), justSent({ recovery_sent_at: "2026-12-30T00:50:00Z" }, now), justSent({}, now)]).toEqual([true, false, false]);
  });

  it("a session from a link can reset; one from a password uses the Password page", () => {
    expect(cameFromLink([{ method: "recovery", timestamp: 1 }])).toBe(true);
    expect(cameFromLink([{ method: "totp" }, { method: "otp" }])).toBe(true);
    expect(cameFromLink([{ method: "password" }, { method: "totp" }])).toBe(false);
    expect([cameFromLink([]), cameFromLink(undefined)]).toEqual([false, false]);
  });
});
