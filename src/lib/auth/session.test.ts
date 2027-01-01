import { beforeEach, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ role: "analyst" as string | null, aal: "aal1", path: "/precedents?a=1", getUser: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-jac-path": s.path }) }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`to ${to}`); } }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => {
    const q = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: s.role ? [{ id: "m1", org_id: "org", role: s.role, display_name: null }] : [] }) };
    return { from: () => q, auth: { getClaims: async () => ({ data: { claims: { sub: "u1", aal: s.aal } } }), getUser: s.getUser } };
  },
}));

import { requireAdmin, requireUser } from "./session";

const user = (on: boolean, meta = {}) => ({ data: { user: { factors: on ? [{ status: "verified" }] : [], app_metadata: meta } }, error: null });
const failed = (error: object) => ({ data: { user: null }, error });

beforeEach(() => {
  Object.assign(s, { role: "analyst", aal: "aal1", path: "/precedents?a=1" });
  s.getUser.mockReset().mockResolvedValue(user(false));
});

it("without 2FA, in; with it, the code first and then the page asked for", async () => {
  expect(await requireUser()).toMatchObject({ mfa: "none", twoFactor: { on: false } });
  s.getUser.mockResolvedValue(user(true));
  await expect(requireUser()).rejects.toThrow("to /auth/mfa?next=%2Fprecedents%3Fa%3D1");
  expect((await requireUser({ allowMfaPending: true })).mfa).toBe("challenge");
  s.path = "/auth/mfa?next=/x";
  await expect(requireUser()).rejects.toThrow(/^to \/auth\/mfa$/);
  s.aal = "aal2";
  expect((await requireUser()).mfa).toBe("none");
  s.getUser.mockResolvedValue(user(false, { two_factor_reset: true }));
  expect((await requireUser({ allowMfaPending: true })).mfa).toBe("offer");
});

it("an Admin always needs it, and an Analyst with a code is still not an Admin", async () => {
  s.aal = "aal2";
  s.getUser.mockResolvedValue(user(true));
  await expect(requireAdmin()).rejects.toThrow(/^to \/$/);
  s.role = "admin";
  expect((await requireAdmin()).mfa).toBe("none");
  s.getUser.mockResolvedValue(user(false));
  await expect(requireAdmin()).rejects.toThrow("to /auth/mfa");
});

it("a session that ended is cleared; one that can't be checked is an error, never '2FA is off'", async () => {
  s.getUser.mockResolvedValue(failed({ name: "AuthSessionMissingError" }));
  await expect(requireUser()).rejects.toThrow("to /auth/signed-out?next=%2Fprecedents%3Fa%3D1");
  expect(s.getUser).toHaveBeenCalledTimes(1);
  s.getUser.mockReset().mockResolvedValue(failed({ status: 503 }));
  await expect(requireUser()).rejects.toThrow("Couldn't check the session: 503");
  // One hiccup is tried again.
  s.getUser.mockReset().mockResolvedValueOnce(failed({ status: 503 })).mockResolvedValue(user(false));
  expect((await requireUser()).mfa).toBe("none");
});
