import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUserById: vi.fn(),
  generateLink: vi.fn(),
  requireAdmin: vi.fn(),
  membership: vi.fn(),
  listUsers: vi.fn(),
  updateUserById: vi.fn(),
  inserted: vi.fn(),
  rpc: vi.fn(),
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
    auth: { admin: { getUserById: mocks.getUserById, generateLink: mocks.generateLink, listUsers: mocks.listUsers, updateUserById: mocks.updateUserById } },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => {
    const query = {
      select: () => query,
      eq: () => query,
      insert: () => query,
      maybeSingle: mocks.membership,
      single: mocks.inserted,
      // "is this person already a member?" resolves to no rows
      then: (done: (v: unknown) => void) => done({ data: [], error: null }),
    };
    return { from: () => query, rpc: mocks.rpc };
  },
}));

import { inviteMember, newLink } from "./actions";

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
  mocks.generateLink.mockResolvedValue({ data: { user: { id: "u1" }, properties: { hashed_token: "tok" } }, error: null });
  mocks.listUsers.mockResolvedValue({ data: { users: [] }, error: null });
  mocks.updateUserById.mockResolvedValue({ error: null });
  mocks.inserted.mockResolvedValue({ data: { id: "m1" }, error: null });
  mocks.rpc.mockResolvedValue({ error: null });
});

/** Recorded once, with no link, token or email in the entry. */
function expectLogged() {
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
  expect(mocks.rpc).toHaveBeenCalledWith("log_event", {
    p_org_id: "org",
    p_action: "share",
    p_entity: "memberships",
    p_entity_id: "m1",
    p_detail: { event: "access_link", delivery: "link" },
  });
}

function inviteForm() {
  const f = new FormData();
  f.set("email", "a@example.com");
  f.set("role", "analyst");
  return f;
}

describe("inviteMember", () => {
  const signedIn = { id: "u1", email: "a@example.com", email_confirmed_at: "2026-12-01T00:00:00Z", last_sign_in_at: "2026-12-01T00:00:00Z" };

  it("re-inviting someone who has signed in restores them without any link", async () => {
    mocks.listUsers.mockResolvedValue({ data: { users: [{ ...signedIn, banned_until: "2100-01-01T00:00:00Z" }] }, error: null });
    authUser(signedIn);
    const res = await inviteMember(null, inviteForm());
    expect(mocks.updateUserById).toHaveBeenCalledWith("u1", { ban_duration: "none" });
    expect(res?.error).toBeUndefined();
    expect(res?.link).toBeUndefined();
    expect(res?.note).toMatch(/existing password/);
    expect(mocks.generateLink).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("re-inviting someone who never signed in gives a link and records it", async () => {
    const never = { id: "u1", email: "a@example.com" };
    mocks.listUsers.mockResolvedValue({ data: { users: [never] }, error: null });
    authUser(never);
    const res = await inviteMember(null, inviteForm());
    expect(res?.link).toContain("token_hash=tok");
    expectLogged();
  });

  it("a new invite gives a link and records it", async () => {
    const res = await inviteMember(null, inviteForm());
    expect(res?.link).toContain("token_hash=tok");
    expectLogged();
  });

  it("withholds a new invite's link when it can't be recorded", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "42501" } });
    const res = await inviteMember(null, inviteForm());
    expect(res?.link).toBeUndefined();
    expect(res?.error).toMatch(/audit log/);
  });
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
    expectLogged();
  });

  it("withholds the link when it can't be recorded", async () => {
    authUser({});
    mocks.rpc.mockResolvedValue({ error: { code: "42501" } });
    const res = await newLink(null, form());
    expect(res?.link).toBeUndefined();
    expect(res?.error).toMatch(/audit log/);
  });

  it("does nothing when the caller isn't an Admin", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("redirect"));
    await expect(newLink(null, form())).rejects.toThrow("redirect");
    expect(mocks.generateLink).not.toHaveBeenCalled();
  });
});
