import { describe, expect, it } from "vitest";
import { checkNewPassword, normaliseEmail, parseInvite, parseRole } from "./invite";

describe("parseRole", () => {
  it("accepts the three roles only", () => {
    expect(parseRole("admin")).toBe("admin");
    expect(parseRole("analyst")).toBe("analyst");
    expect(parseRole("viewer")).toBe("viewer");
    expect(parseRole("owner")).toBeNull();
    expect(parseRole("Admin")).toBeNull();
    expect(parseRole(undefined)).toBeNull();
  });
});

describe("normaliseEmail", () => {
  it("trims and lower-cases", () => {
    expect(normaliseEmail("  Jo.Smith@Example.COM ")).toBe("jo.smith@example.com");
  });

  it.each(["", "jo", "jo@", "@example.com", "jo@example", "jo smith@example.com", null, 5])("rejects %j", (v) => {
    expect(normaliseEmail(v)).toBeNull();
  });
});

describe("parseInvite", () => {
  it("returns clean values with link delivery by default", () => {
    expect(parseInvite({ email: "A@B.com", role: "viewer", displayName: "  Alex  " })).toEqual({
      ok: true,
      value: { email: "a@b.com", role: "viewer", displayName: "Alex", delivery: "link" },
    });
  });

  it("accepts email delivery", () => {
    const r = parseInvite({ email: "a@b.com", role: "analyst", delivery: "email" });
    expect(r.ok && r.value.delivery).toBe("email");
  });

  it("reports the first problem", () => {
    expect(parseInvite({ email: "nope", role: "admin" })).toEqual({ ok: false, error: "Enter a valid email address." });
    expect(parseInvite({ email: "a@b.com", role: "boss" })).toEqual({ ok: false, error: "Choose a role." });
  });
});

describe("checkNewPassword", () => {
  it("requires 12 to 72 characters and a matching confirmation", () => {
    expect(checkNewPassword("short", "short")).toMatch(/at least 12/);
    expect(checkNewPassword("x".repeat(73), "x".repeat(73))).toMatch(/72/);
    expect(checkNewPassword("correct horse battery", "correct horse batterY")).toMatch(/match/);
    expect(checkNewPassword("correct horse battery", "correct horse battery")).toBeNull();
  });
});
