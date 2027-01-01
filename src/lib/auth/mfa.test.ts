import { describe, expect, it } from "vitest";
import { mfaStep, parseTotpCode, qrDataUrl } from "./mfa";

describe("mfaStep", () => {
  it("Analysts and Viewers: nothing while it's off, a code once it's on, an offer after a reset", () => {
    for (const role of ["analyst", "viewer"] as const) {
      expect(mfaStep({ role, aal: "aal1", hasVerifiedFactor: false })).toBe("none");
      expect(mfaStep({ role, aal: "aal1", hasVerifiedFactor: true })).toBe("challenge");
      expect(mfaStep({ role, aal: undefined, hasVerifiedFactor: true, wasReset: true })).toBe("challenge");
      expect(mfaStep({ role, aal: "aal2", hasVerifiedFactor: true })).toBe("none");
      expect(mfaStep({ role, aal: "aal1", hasVerifiedFactor: false, wasReset: true })).toBe("offer");
      expect(mfaStep({ role, aal: "aal2", hasVerifiedFactor: false })).toBe("none");
    }
  });

  it("never asks someone who isn't a member", () => {
    expect(mfaStep({ role: null, aal: "aal1", hasVerifiedFactor: true, wasReset: true })).toBe("none");
  });

  it("an Admin whose authenticator was removed sets it up again, whatever the session says", () => {
    expect(mfaStep({ role: "admin", aal: "aal2", hasVerifiedFactor: false })).toBe("enroll");
    expect(mfaStep({ role: "admin", aal: "aal1", hasVerifiedFactor: false, wasReset: true })).toBe("enroll");
  });

  it("asks an Admin without a factor to enrol", () => {
    expect(mfaStep({ role: "admin", aal: "aal1", hasVerifiedFactor: false })).toBe("enroll");
    expect(mfaStep({ role: "admin", aal: undefined, hasVerifiedFactor: false })).toBe("enroll");
  });

  it("asks an Admin with a factor for a code", () => {
    expect(mfaStep({ role: "admin", aal: "aal1", hasVerifiedFactor: true })).toBe("challenge");
  });

  it("lets an Admin through once the session is aal2", () => {
    expect(mfaStep({ role: "admin", aal: "aal2", hasVerifiedFactor: true })).toBe("none");
  });
});

describe("parseTotpCode", () => {
  it("accepts 6 digits, with or without spaces", () => {
    expect(parseTotpCode("123456")).toBe("123456");
    expect(parseTotpCode(" 123 456 ")).toBe("123456");
  });

  it.each(["12345", "1234567", "12a456", "", null, 123456])("rejects %j", (v) => {
    expect(parseTotpCode(v)).toBeNull();
  });
});

describe("qrDataUrl", () => {
  it("URL-encodes raw SVG from Supabase", () => {
    const out = qrDataUrl('data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1#"/></svg>');
    expect(out).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
    expect(out).not.toContain("#");
    expect(out).not.toContain("<");
  });

  it("passes through an already-encoded image data URL", () => {
    expect(qrDataUrl("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
  });

  it("rejects anything else", () => {
    expect(qrDataUrl("javascript:alert(1)")).toBeNull();
  });
});
