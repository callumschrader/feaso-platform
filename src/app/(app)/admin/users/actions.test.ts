import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUserById: vi.fn(),
  generateLink: vi.fn(),
  requireAdmin: vi.fn(),
  membership: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: mocks.requireAdmin,
  getSiteUrl: async () => "https://app.example.com",
}));
// Only the Supabase clients are faked: the real members.ts runs.
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    auth: { admin: { getUserById: mocks.getUserById, generateLink: mocks.generateLink } },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => {
    const query = { select: () => query, eq: () => query, maybeSingle: mocks.membership };
    return { from: () => query };
  },
}));

import { newLink } from "./actions";

function form() {
  const f = new FormData();
  f.set("membershipId", "m1");
  return f;
}

function authUser(fields: Record<string, unknown>) {
  mocks.getUserById.mockResolvedValue({ data: { user: { id: "u1", email: "a@example.com", ...fields } } });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireAdmin.mockResolvedValue({ id: "admin", membership: { orgId: "org" } });
  mocks.membership.mockResolvedValue({ data: { id: "m1", user_id: "u1", role: "analyst" } });
  mocks.generateLink.mockResolvedValue({ data: { properties: { hashed_token: "tok" } }, error: null });
});

describe("newLink", () => {
  it("refuses someone who has already signed in, and generates no token", async () => {
    authUser({ email_confirmed_at: "2026-12-01T00:00:00Z", last_sign_in_at: "2026-12-01T00:00:00Z" });
    const res = await newLink(null, form());
    expect(res?.error).toMatch(/already signed in/);
    expect(res?.link).toBeUndefined();
    expect(mocks.generateLink).not.toHaveBeenCalled();
  });

  it("still gives an invitee who hasn't signed in a new invite link", async () => {
    authUser({});
    const res = await newLink(null, form());
    expect(res?.error).toBeUndefined();
    expect(res?.link).toContain("token_hash=tok");
    expect(mocks.generateLink).toHaveBeenCalledWith(expect.objectContaining({ type: "invite" }));
  });

  it("does nothing when the caller isn't an Admin", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("redirect"));
    await expect(newLink(null, form())).rejects.toThrow("redirect");
    expect(mocks.generateLink).not.toHaveBeenCalled();
  });
});
