import { describe, expect, it } from "vitest";
import { changeNotice, noticeText, OWN_EMAIL, planMemberEdit, STALE } from "./member-edit.ts";

const now = { name: "Sam", email: "sam@example.com", isMe: false };
const form = { name: "Sam", nameWas: "Sam", email: "sam@example.com", emailWas: "sam@example.com", code: "" };

describe("planMemberEdit", () => {
  it("nothing changed, whatever the spaces and capitals", () => {
    expect(planMemberEdit(now, { ...form, name: " Sam ", email: " Sam@Example.com " })).toEqual({ ok: true, plan: { name: null, email: null } });
  });

  it("a name needs no code, and can be cleared", () => {
    expect(planMemberEdit(now, { ...form, name: "Samira" })).toEqual({ ok: true, plan: { name: { from: "Sam", to: "Samira" }, email: null } });
    expect(planMemberEdit(now, { ...form, name: "  " })).toMatchObject({ plan: { name: { to: null } } });
    expect(planMemberEdit({ ...now, name: null }, { ...form, name: "", nameWas: "" })).toMatchObject({ plan: { name: null } });
  });

  it("an email needs a valid address and a 6-digit code", () => {
    expect(planMemberEdit(now, { ...form, email: "nope" })).toEqual({ ok: false, error: "Enter a valid email address." });
    expect(planMemberEdit(now, { ...form, email: "new@example.com" })).toMatchObject({ ok: false, error: expect.stringContaining("6-digit code") });
    expect(planMemberEdit(now, { ...form, email: "New@Example.com", code: "123 456" })).toEqual({ ok: true, plan: { name: null, email: { from: "sam@example.com", to: "new@example.com", code: "123456" } } });
  });

  it("never your own email; your own name is fine", () => {
    const me = { ...now, isMe: true };
    expect(planMemberEdit(me, { ...form, email: "new@example.com", code: "123456" })).toEqual({ ok: false, error: OWN_EMAIL });
    expect(planMemberEdit(me, { ...form, name: "S" }).ok).toBe(true);
  });

  it("refuses a form opened before someone else's change", () => {
    expect(planMemberEdit(now, { ...form, nameWas: "Samuel" })).toEqual({ ok: false, error: STALE });
    expect(planMemberEdit(now, { ...form, emailWas: "older@example.com" })).toEqual({ ok: false, error: STALE });
  });
});

it("changeNotice: to the old address, naming both, and an odd address can't add to it", () => {
  const href = changeNotice("a?bcc=x&y@example.com", noticeText("a?bcc=x&y@example.com", "new@example.com", "Jo & Co", "help@example.com"));
  const url = new URL(href);
  expect(decodeURIComponent(url.pathname)).toBe("a?bcc=x&y@example.com");
  expect([...url.searchParams.keys()]).toEqual(["subject", "body"]);
  expect(url.searchParams.get("body")).toContain("Jo & Co changed your JACulator sign-in email from a?bcc=x&y@example.com to new@example.com.");
});

it("noticeText: an Admin with no name is 'An Admin', and a missing contact is their Admin", () => {
  for (const by of [null, " "]) expect(noticeText("a@example.com", "b@example.com", by, null).text).toMatch(/^Hi,\r\n\r\nAn Admin changed your[\s\S]*contact your Admin\.\r\n\r\nJACulator is JAC Projects' [^\r\n]+$/);
});
