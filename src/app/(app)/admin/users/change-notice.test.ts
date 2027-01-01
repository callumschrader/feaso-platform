import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ edit: vi.fn(), sender: vi.fn(), send: vi.fn(), support: vi.fn(), name: null as string | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getSiteUrl: vi.fn(), requireAdmin: async () => ({ id: "admin", email: "private@example.com", membership: { orgId: "org", displayName: mocks.name } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { id: "m1", user_id: "u1", role: "analyst" } }) };
    return { from: () => q, rpc: async () => ({ error: null }) };
  },
}));
vi.mock("@/lib/auth/member-run", async (real) => ({ ...(await real<object>()), editMember: mocks.edit }));
vi.mock("@/lib/email/send", () => ({ emailSender: mocks.sender }));
vi.mock("@/lib/feedback/support", () => ({ loadSupportEmail: mocks.support }));

import { saveMember } from "./actions";

const form = new FormData();
form.set("membershipId", "m1");
const moved = { ok: true, changed: true, invited: false, emailFrom: "old@example.com", emailTo: "new@example.com" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.edit.mockResolvedValue(moved);
  mocks.sender.mockReturnValue(mocks.send);
  mocks.send.mockResolvedValue(null);
  mocks.support.mockResolvedValue("help@example.com");
});

it("tells the old address, replies to support, and never gives the Admin's own email", async () => {
  expect((await saveMember(null, form))?.notice).toEqual({ to: "old@example.com" });
  expect(mocks.send).toHaveBeenCalledTimes(1);
  const sent = mocks.send.mock.calls[0][0];
  expect(sent).toMatchObject({ to: "old@example.com", replyTo: "help@example.com" });
  expect(sent.text).toContain("An Admin changed your JACulator sign-in email from old@example.com to new@example.com.");
  expect(JSON.stringify(sent)).not.toContain("private@example.com");
});

it("a failed or switched-off notice leaves the change saved and the email ready to send", async () => {
  mocks.send.mockResolvedValue("daily_quota_exceeded");
  expect(await saveMember(null, form)).toMatchObject({ ok: expect.stringContaining("Email changed"), notice: { failed: true, href: expect.stringMatching(/^mailto:old@example\.com\?/) } });
  mocks.sender.mockReturnValue(null);
  const off = await saveMember(null, form);
  expect(off?.notice?.href).toMatch(/^mailto:/);
  expect(off?.notice?.failed).toBeUndefined();
});

it("sends nothing by itself for someone who never signed in, or when only the name changed", async () => {
  mocks.edit.mockResolvedValue({ ...moved, invited: true });
  expect((await saveMember(null, form))?.notice?.href).toMatch(/^mailto:/);
  mocks.edit.mockResolvedValue({ ...moved, emailFrom: null, emailTo: null });
  expect(await saveMember(null, form)).toEqual({ ok: "Saved." });
  expect(mocks.send).not.toHaveBeenCalled();
});
