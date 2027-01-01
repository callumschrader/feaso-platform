/** Admin → Users: editing a member and sending a reset, against staging. No email is sent: the sender is passed in. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, createWorld, destroyWorld, enrollAndVerifyTotp, must, ok, signInFresh, type World } from "./fixtures";
import { totp } from "./totp";
import { OWN_EMAIL } from "@/lib/auth/member-edit";
import { BAD_CODE, changeRole, editMember, EMAIL_TAKEN, JUST_SENT, NOT_SENT, OTHER_ORG, sendChangeNotice, sendMemberReset, type Membership } from "@/lib/auth/member-run";
import { cameFromLink, readResetFailure } from "@/lib/auth/reset";
import { twoFactorOn, twoFactorStatus, wasReset } from "@/lib/auth/two-factor";
import { ADMIN_KEEPS, NOT_ON, OWN_RESET, RESET_NOT_ON, RESET_OTHER_ORG, resetTwoFactor, turnedOn, turnOff } from "@/lib/auth/two-factor-run";

let w: World;
const me = () => ({ id: w.users.aAdmin.id, orgId: w.orgA });
const member = async (id: string) => must(await w.admin.from("memberships").select("id, user_id, role, display_name").eq("user_id", id).eq("org_id", w.orgA).single(), "member") as Membership;
const user = async (id: string) => must(await w.admin.auth.admin.getUserById(id), "user").user!;
const audit = async (id: string) =>
  (must(await w.admin.from("audit_log").select("user_id, detail").eq("entity", "memberships").eq("entity_id", id).eq("action", "share").order("created_at"), "audit") as { user_id: string; detail: Record<string, unknown> }[]).map((r) => ({ by: r.user_id, ...r.detail }));
const code = () => totp(w.users.aAdmin.totpSecret!);

async function edit(id: string, change: { name?: string; email?: string; code?: string }, db = w.users.aAdmin.client) {
  const m = await member(id);
  const email = (await user(id)).email!;
  return editMember(db, w.admin, me(), m, { name: m.display_name ?? "", nameWas: m.display_name ?? "", email, emailWas: email, code: "", ...change });
}

beforeAll(async () => {
  w = await createWorld();
}, 120_000);
afterAll(() => destroyWorld(w), 60_000);

describe("editing a member", () => {
  it("name and role are saved and recorded, old to new", async () => {
    const id = w.users.aViewer.id;
    expect(await edit(id, { name: "Vera" })).toMatchObject({ ok: true, changed: true, emailTo: null });
    expect(await changeRole(w.users.aAdmin.client, me(), await member(id), "analyst")).toEqual({ ok: true });
    expect(await member(id)).toMatchObject({ display_name: "Vera", role: "analyst" });
    expect(await audit((await member(id)).id)).toEqual([
      { by: w.users.aAdmin.id, event: "member_changed", user_id: id, field: "name", from: "aViewer", to: "Vera" },
      { by: w.users.aAdmin.id, event: "member_changed", user_id: id, field: "role", from: "viewer", to: "analyst" },
    ]);
  });

  it("a wrong code, a taken email or your own changes nothing", async () => {
    const id = w.users.aAnalyst2.id;
    const before = (await user(id)).email;
    expect(await edit(id, { name: "Not saved", email: `${w.runId}-x@example.com`, code: "000000" })).toEqual({ ok: false, error: BAD_CODE });
    expect(await edit(id, { email: w.users.bAnalyst.email.toUpperCase(), code: code() })).toEqual({ ok: false, error: EMAIL_TAKEN });
    expect(await edit(w.users.aAdmin.id, { email: `${w.runId}-x@example.com`, code: code() })).toEqual({ ok: false, error: OWN_EMAIL });
    ok(await w.admin.from("memberships").insert({ org_id: w.orgB, user_id: id, role: "viewer" }), "second org");
    expect(await edit(id, { email: `${w.runId}-x@example.com`, code: code() })).toEqual({ ok: false, error: OTHER_ORG });
    ok(await w.admin.from("memberships").delete().eq("org_id", w.orgB).eq("user_id", id), "leave it");
    expect((await user(id)).email).toBe(before);
    expect((await member(id)).display_name).toBe("aAnalyst2");
    expect(await audit((await member(id)).id)).toEqual([]);
  });

  it("an email change keeps the password, open sessions and 2FA; a link sent to the old address dies", async () => {
    const u = w.users.aAnalyst1;
    const open = await signInFresh(u);
    const enrolled = must(await open.auth.mfa.enroll({ factorType: "totp", friendlyName: "phone" }), "enrol") as { id: string; totp: { secret: string } };
    must(await open.auth.mfa.challengeAndVerify({ factorId: enrolled.id, code: totp(enrolled.totp.secret) }), "2FA on");
    const link = must(await w.admin.auth.admin.generateLink({ type: "recovery", email: u.email }), "old link");
    const to = `${w.runId}-moved@example.com`;

    expect(await edit(u.id, { email: to, code: code() })).toEqual({ ok: true, emailFrom: u.email, emailTo: to, invited: false, changed: true });

    const after = await user(u.id);
    expect(after.email).toBe(to);
    expect(after.email_confirmed_at).toBeTruthy();
    expect(after.factors?.filter((f) => f.status === "verified").map((f) => f.id)).toEqual([enrolled.id]);
    must(await open.auth.refreshSession(), "the open session still works");
    expect((await anonClient().auth.signInWithPassword({ email: u.email, password: u.password })).error).not.toBeNull();
    must(await anonClient().auth.signInWithPassword({ email: to, password: u.password }), "new address, same password");
    expect((await anonClient().auth.verifyOtp({ token_hash: link.properties!.hashed_token, type: "recovery" })).error).not.toBeNull();
    expect(await audit((await member(u.id)).id)).toEqual([{ by: w.users.aAdmin.id, event: "member_changed", user_id: u.id, field: "email", from: u.email, to }]);
    // The Admin's own session came through the code check.
    expect((await w.users.aAdmin.client.auth.getClaims()).data!.claims.aal).toBe("aal2");
  });

  it("someone who isn't an Admin with 2FA can't change a name or role", async () => {
    const id = w.users.aAnalyst2.id;
    const noMfa = await signInFresh(w.users.aAdmin);
    for (const db of [w.users.aAnalyst2.client, noMfa]) {
      expect((await edit(id, { name: "Forged" }, db)).ok).toBe(false);
      expect((await changeRole(db, me(), await member(id), "admin")).ok).toBe(false);
    }
    expect(await member(id)).toMatchObject({ display_name: "aAnalyst2", role: "analyst" });
  });
});

describe("sending a reset", () => {
  const send = async (id: string, sender: Parameters<typeof sendMemberReset>[4], now?: Date) => sendMemberReset(w.users.aAdmin.client, w.admin, me(), await member(id), sender, now);

  it("sent, then the cooldown; recorded", async () => {
    const id = w.users.aAnalyst2.id;
    const to: string[] = [];
    expect(await send(id, async (email) => (to.push(email), null))).toEqual({ ok: true });
    expect(to).toEqual([w.users.aAnalyst2.email]);
    // A generated link stamps the time as a real email does.
    must(await w.admin.auth.admin.generateLink({ type: "recovery", email: w.users.aAnalyst2.email }), "stamp");
    const at = Date.parse((await user(id)).recovery_sent_at!);
    expect(await send(id, async (email) => (to.push(email), null), new Date(at + 50_000))).toEqual({ ok: false, error: JUST_SENT });
    expect(await send(id, async (email) => (to.push(email), null), new Date(at + 61_000))).toEqual({ ok: true });
    expect(to).toHaveLength(2);
    expect((await audit((await member(id)).id)).filter((r) => (r as { event?: string }).event === "password_reset_email")).toHaveLength(2);
  });

  it("a failure says so, shows on Users and is recorded", async () => {
    const id = w.users.aViewer.id;
    expect(await send(id, async () => ({ code: "email_address_not_authorized", status: 400 }))).toEqual({ ok: false, error: NOT_SENT });
    expect(readResetFailure((await user(id)).app_metadata)?.why).toContain("project team");
    expect((await audit((await member(id)).id)).at(-1)).toMatchObject({ event: "password_reset_email_failed", reason: "email_address_not_authorized" });
  });

  it("not to someone who has never signed in", async () => {
    const made = must(await w.admin.auth.admin.createUser({ email: `${w.runId}-new@example.com` }), "new").user!;
    try {
      ok(await w.admin.from("memberships").insert({ org_id: w.orgA, user_id: made.id, role: "viewer" }), "member");
      expect(await send(made.id, async () => null)).toMatchObject({ ok: false, error: expect.stringContaining("invite link") });
    } finally {
      await w.admin.auth.admin.deleteUser(made.id);
    }
  });

  it("the emailed link opens in any browser: its keys give a session that can only be a link's", async () => {
    const link = must(await w.admin.auth.admin.generateLink({ type: "recovery", email: w.users.aAnalyst2.email }), "link");
    const hop = await fetch(link.properties!.action_link, { redirect: "manual" });
    const h = new URLSearchParams(new URL(hop.headers.get("location")!).hash.slice(1));
    expect(h.get("type")).toBe("recovery");
    const c = anonClient();
    must(await c.auth.setSession({ access_token: h.get("access_token")!, refresh_token: h.get("refresh_token")! }), "session");
    expect(cameFromLink((await c.auth.getClaims()).data!.claims.amr)).toBe(true);
  });
});

describe("the notice to an old address", () => {
  it("is recorded as sent or failed, and not at all where email is off", async () => {
    const m = await member(w.users.aAnalyst2.id);
    const tell = (send: Parameters<typeof sendChangeNotice>[3], db = w.users.aAdmin.client) => sendChangeNotice(db, me(), m, send);
    const events = async () => (await audit(m.id)).filter((r) => String((r as { event?: string }).event).startsWith("email_change_notice"));
    expect(await tell(null)).toBe("off");
    expect(await events()).toEqual([]);
    expect(await tell(async () => null)).toBe("sent");
    expect(await tell(async () => "daily_quota_exceeded")).toBe("failed");
    expect(await tell(() => Promise.reject(new Error("down")))).toBe("failed");
    const by = { by: w.users.aAdmin.id, user_id: m.user_id };
    expect(await events()).toEqual([
      { ...by, event: "email_change_notice" },
      { ...by, event: "email_change_notice" },
      { ...by, event: "email_change_notice_failed", reason: "daily_quota_exceeded" },
      { ...by, event: "email_change_notice" },
      { ...by, event: "email_change_notice_failed", reason: "no_answer" },
    ]);
    // One that can't be recorded isn't sent.
    let sent = false;
    expect(await tell(async () => ((sent = true), null), await signInFresh(w.users.aAdmin))).toBe("failed");
    expect(sent).toBe(false);
  });
});

describe("two-factor: on, off and reset", () => {
  const self = async (id: string) => ({ ...me(), id, membershipId: (await member(id)).id, role: (await member(id)).role as "admin" | "analyst" | "viewer" });
  const events = async (id: string) => (await audit((await member(id)).id)).filter((r) => String((r as { event?: string }).event).startsWith("two_factor"));

  it("your own: on and off are recorded; a wrong code leaves it on; an Admin can't turn it off", async () => {
    const u = w.users.aAnalyst2;
    const c = await signInFresh(u);
    expect(await turnOff(c, w.admin, await self(u.id), "000000")).toBe(NOT_ON);
    const secret = await enrollAndVerifyTotp(c, "own");
    await turnedOn(c, w.admin, await self(u.id));
    expect(twoFactorOn(await user(u.id))).toBe(true);
    expect(await turnOff(c, w.admin, await self(u.id), "000000")).toBe(BAD_CODE);
    expect(twoFactorOn(await user(u.id))).toBe(true);
    expect(await turnOff(c, w.admin, await self(u.id), totp(secret))).toBeNull();
    expect(twoFactorOn(await user(u.id))).toBe(false);
    must(await c.auth.getUser(), "still signed in");
    const by = { by: u.id, user_id: u.id };
    expect(await events(u.id)).toEqual([{ ...by, event: "two_factor_on" }, { ...by, event: "two_factor_off" }]);

    expect(await turnOff(w.users.aAdmin.client, w.admin, await self(w.users.aAdmin.id), code())).toBe(ADMIN_KEEPS);
    expect(twoFactorOn(await user(w.users.aAdmin.id))).toBe(true);
  });

  it("a reset signs them out, removes it and is recorded; every refusal changes nothing", async () => {
    const u = w.users.aViewer;
    const reset = async (id: string, c: string, db = w.users.aAdmin.client) => resetTwoFactor(db, w.admin, me(), await member(id), c);
    expect(await reset(u.id, code())).toEqual({ ok: false, error: RESET_NOT_ON });
    const phone = await signInFresh(u);
    await enrollAndVerifyTotp(phone, "phone");

    expect(await reset(u.id, "000000")).toEqual({ ok: false, error: BAD_CODE });
    expect(await reset(w.users.aAdmin.id, code())).toEqual({ ok: false, error: OWN_RESET });
    // Someone with no authenticator, and an Admin's session without the code, get nowhere.
    expect((await reset(u.id, code(), w.users.aAnalyst2.client)).ok).toBe(false);
    ok(await w.admin.from("memberships").insert({ org_id: w.orgB, user_id: u.id, role: "viewer" }), "second org");
    expect(await reset(u.id, code())).toEqual({ ok: false, error: RESET_OTHER_ORG });
    ok(await w.admin.from("memberships").delete().eq("org_id", w.orgB).eq("user_id", u.id), "leave it");
    expect(twoFactorOn(await user(u.id))).toBe(true);
    must(await phone.auth.getUser(), "still signed in");
    expect(await events(u.id)).toEqual([]);

    expect(await reset(u.id, code())).toEqual({ ok: true, email: u.email });
    const after = await user(u.id);
    expect(after.factors ?? []).toEqual([]);
    expect(wasReset(after)).toBe(true);
    expect(twoFactorStatus("viewer", after)).toBe("2FA reset, not set up again yet");
    expect((await phone.auth.getUser()).error?.name).toBe("AuthSessionMissingError");
    expect((await phone.auth.refreshSession()).error).not.toBeNull();
    expect(await events(u.id)).toEqual([{ by: w.users.aAdmin.id, user_id: u.id, event: "two_factor_reset" }]);

    // The password alone signs them in; setting it up again takes the mark off.
    const again = await signInFresh(u);
    await enrollAndVerifyTotp(again, "new-phone");
    await turnedOn(again, w.admin, await self(u.id));
    expect(wasReset(await user(u.id))).toBe(false);
  });
});
