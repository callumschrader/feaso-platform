import { describe, expect, it } from "vitest";
import { buildConfirmLink, defaultNextFor, isLinkType } from "./links";

describe("buildConfirmLink", () => {
  it("builds an /auth/confirm link with encoded parameters", () => {
    const link = buildConfirmLink("https://feaso-platform.vercel.app", "abc+/=123", "invite", "/auth/set-password");
    const url = new URL(link);
    expect(url.origin).toBe("https://feaso-platform.vercel.app");
    expect(url.pathname).toBe("/auth/confirm");
    expect(url.searchParams.get("token_hash")).toBe("abc+/=123");
    expect(url.searchParams.get("type")).toBe("invite");
    expect(url.searchParams.get("next")).toBe("/auth/set-password");
  });

  it("works for a localhost base", () => {
    expect(buildConfirmLink("http://localhost:3000", "t", "email", "/")).toBe(
      "http://localhost:3000/auth/confirm?token_hash=t&type=email&next=%2F",
    );
  });
});

describe("isLinkType", () => {
  it("accepts Supabase email link types only", () => {
    expect(isLinkType("invite")).toBe(true);
    expect(isLinkType("email")).toBe(true);
    expect(isLinkType("phone_change")).toBe(false);
    expect(isLinkType(null)).toBe(false);
  });
});

describe("defaultNextFor", () => {
  it("sends invites and recoveries to set a password", () => {
    expect(defaultNextFor("invite")).toBe("/auth/set-password");
    expect(defaultNextFor("recovery")).toBe("/auth/set-password");
    expect(defaultNextFor("email")).toBe("/");
    expect(defaultNextFor(null)).toBe("/");
  });
});
