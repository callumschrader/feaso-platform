import { describe, expect, it } from "vitest";
import { normaliseBaseUrl, resolveSiteUrl } from "./site-url";

describe("normaliseBaseUrl", () => {
  it("keeps only the origin", () => {
    expect(normaliseBaseUrl("https://feaso-platform.vercel.app/")).toBe("https://feaso-platform.vercel.app");
    expect(normaliseBaseUrl(" http://localhost:3000/x ")).toBe("http://localhost:3000");
  });

  it.each([undefined, null, "", "feaso.app", "ftp://x.com", "javascript:alert(1)"])("rejects %j", (v) => {
    expect(normaliseBaseUrl(v)).toBeNull();
  });
});

describe("resolveSiteUrl", () => {
  it("prefers the configured URL over the request host", () => {
    expect(resolveSiteUrl("https://feaso-platform.vercel.app", { host: "evil.com", proto: "https" })).toBe(
      "https://feaso-platform.vercel.app",
    );
  });

  it("falls back to the request origin", () => {
    expect(resolveSiteUrl(undefined, { host: "localhost:3000", proto: null })).toBe("http://localhost:3000");
    expect(resolveSiteUrl("", { host: "feaso-platform.vercel.app", proto: null })).toBe(
      "https://feaso-platform.vercel.app",
    );
  });

  it("returns null with nothing to go on", () => {
    expect(resolveSiteUrl(undefined, { host: null, proto: null })).toBeNull();
  });
});
