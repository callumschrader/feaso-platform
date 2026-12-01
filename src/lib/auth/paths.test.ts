import { describe, expect, it } from "vitest";
import { isPublicPath, safeNextPath } from "./paths";

describe("isPublicPath", () => {
  it.each(["/login", "/auth/confirm", "/r/abc123"])("%s is public", (p) => {
    expect(isPublicPath(p)).toBe(true);
  });

  it.each(["/", "/admin/users", "/auth/mfa", "/auth/set-password", "/no-access", "/login-x", "/r", "/sites"])(
    "%s needs a session",
    (p) => {
      expect(isPublicPath(p)).toBe(false);
    },
  );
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
  ])("falls back for %j", (raw) => {
    expect(safeNextPath(raw)).toBe("/");
  });

  it("uses the given fallback", () => {
    expect(safeNextPath("https://evil.com", "/auth/set-password")).toBe("/auth/set-password");
  });
});
