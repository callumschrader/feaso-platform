import { describe, expect, it } from "vitest";
import { isPublicPath, safeNextPath, withNext } from "./paths";

describe("isPublicPath", () => {
  it.each(["/login", "/auth/confirm", "/auth/signed-out", "/r/abc123"])("%s is public", (p) => {
    expect(isPublicPath(p)).toBe(true);
  });

  it.each(["/", "/admin/users", "/auth/mfa", "/auth/set-password", "/no-access", "/login-x", "/r", "/sites"])(
    "%s needs a session",
    (p) => {
      expect(isPublicPath(p)).toBe(false);
    },
  );
});

describe("withNext", () => {
  it("keeps the page and its query, and leaves out home and anything unsafe", () => {
    expect(withNext("/auth/mfa", "/admin/spend?fy=2027&x=a b")).toBe("/auth/mfa?next=%2Fadmin%2Fspend%3Ffy%3D2027%26x%3Da%2520b");
    for (const raw of ["/", null, "//evil.com", "/auth/mfa?next=/auth/mfa"]) expect(withNext("/auth/mfa", raw)).toBe("/auth/mfa");
  });
});

describe("safeNextPath", () => {
  it("keeps same-site paths, including query and hash", () => {
    expect(safeNextPath("/admin/users")).toBe("/admin/users");
    expect(safeNextPath("/sites?status=full#top")).toBe("/sites?status=full#top");
  });

  it.each([
    null,
    undefined,
    "",
    "admin",
    "https://evil.com",
    "//evil.com/path",
    "/\\evil.com",
    "javascript:alert(1)",
    " //evil.com",
    "/login",
    "/login?next=/x",
    "/auth/confirm?token_hash=x",
    "/auth/mfa?next=/x",
    "/auth/signed-out?next=/x",
  ])("falls back for %j", (raw) => {
    expect(safeNextPath(raw)).toBe("/");
  });

  it("uses the given fallback", () => {
    expect(safeNextPath("https://evil.com", "/auth/set-password")).toBe("/auth/set-password");
  });
});
