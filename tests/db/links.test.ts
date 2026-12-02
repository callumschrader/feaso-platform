/**
 * Checks the Supabase Auth behaviour that the Admin page and /auth/confirm
 * rely on. STAGING only (npm run test:db).
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, anonClient, must, ok, sweepStale } from "./fixtures";

let admin: SupabaseClient;
const runId = `rls-${Date.now()}-${randomBytes(3).toString("hex")}`;
const email = (label: string) => `${runId}-${label}@example.com`;
const created: string[] = [];

beforeAll(async () => {
  await sweepStale();
  admin = adminClient();
});

afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

async function inviteLink(address: string) {
  const data = must(
    await admin.auth.admin.generateLink({ type: "invite", email: address, options: { redirectTo: "http://localhost:3000/auth/confirm" } }),
    "generate invite",
  );
  const user = data.user!;
  const properties = data.properties!;
  if (!created.includes(user.id)) created.push(user.id);
  return { user, properties };
}

describe("invite links (Create invite link / New invite link)", () => {
  it("create the user without signing anyone in, and work exactly once", async () => {
    const { user, properties } = await inviteLink(email("invitee"));
    expect(user.email_confirmed_at ?? null).toBeNull();

    const browser = anonClient();
    const first = await browser.auth.verifyOtp({ token_hash: properties.hashed_token, type: "invite" });
    expect(first.error).toBeNull();
    expect(first.data.session?.user.id).toBe(user.id);

    const second = await anonClient().auth.verifyOtp({ token_hash: properties.hashed_token, type: "invite" });
    expect(second.error).not.toBeNull();
  });

  it("can be re-issued for an invitee who never used the first link", async () => {
    const address = email("reinvite");
    const first = await inviteLink(address);
    const again = await inviteLink(address);
    expect(again.user.id).toBe(first.user.id);
    const res = await anonClient().auth.verifyOtp({ token_hash: again.properties.hashed_token, type: "invite" });
    expect(res.error).toBeNull();
  });
});

describe("sign-in links for confirmed users", () => {
  it("magiclink token_hash verifies with type 'email'", async () => {
    const address = email("confirmed");
    const user = must(await admin.auth.admin.createUser({ email: address, password: randomBytes(18).toString("base64url"), email_confirm: true }), "create").user!;
    created.push(user.id);
    const link = must(await admin.auth.admin.generateLink({ type: "magiclink", email: address }), "magiclink");
    const res = await anonClient().auth.verifyOtp({ token_hash: link.properties!.hashed_token, type: "email" });
    expect(res.error).toBeNull();
    expect(res.data.session?.user.id).toBe(user.id);
  });
});

describe("removing a user (ban)", () => {
  it("blocks password sign-in until unbanned", async () => {
    const address = email("banned");
    const password = randomBytes(18).toString("base64url");
    const user = must(await admin.auth.admin.createUser({ email: address, password, email_confirm: true }), "create").user!;
    created.push(user.id);

    ok(await admin.auth.admin.updateUserById(user.id, { ban_duration: "876000h" }), "ban");
    const blocked = await anonClient().auth.signInWithPassword({ email: address, password });
    expect(blocked.error).not.toBeNull();

    ok(await admin.auth.admin.updateUserById(user.id, { ban_duration: "none" }), "unban");
    const allowed = await anonClient().auth.signInWithPassword({ email: address, password });
    expect(allowed.error).toBeNull();
  });
});

describe("sign-in link form (shouldCreateUser: false)", () => {
  it("never creates an account for an unknown email", async () => {
    const address = email("stranger");
    await anonClient().auth.signInWithOtp({ email: address, options: { shouldCreateUser: false } });
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    expect(data.users.some((u) => u.email === address)).toBe(false);
  });
});
