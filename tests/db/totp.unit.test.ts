import { describe, expect, it } from "vitest";
import { base32Decode, hotp, totp } from "./totp";

// RFC 6238 Appendix B (SHA-1 seed "12345678901234567890"), 8-digit values.
const SEED = Buffer.from("12345678901234567890", "ascii");
const vectors: [number, string][] = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];

describe("TOTP (RFC 6238)", () => {
  it.each(vectors)("t=%i → %s", (t, expected) => {
    expect(hotp(SEED, Math.floor(t / 30), 8)).toBe(expected);
  });

  it("decodes base32 and produces 6-digit codes", () => {
    // base32 of the RFC seed
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(base32Decode(secret).equals(SEED)).toBe(true);
    expect(totp(secret, 59_000)).toBe("287082");
  });

  it("rejects invalid base32", () => {
    expect(() => base32Decode("ABC1")).toThrow(/Invalid base32/);
  });
});
