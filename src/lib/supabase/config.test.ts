import { describe, expect, it } from "vitest";
import { readPublicSupabaseConfig } from "./config";

describe("readPublicSupabaseConfig (smoke test)", () => {
  it("reports both variables missing when empty", () => {
    expect(
      readPublicSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: "",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "   ",
      }),
    ).toEqual({
      ok: false,
      missing: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"],
    });
  });

  it("returns a trimmed URL without trailing slash when set", () => {
    expect(
      readPublicSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: " https://example.supabase.co/ ",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      }),
    ).toEqual({
      ok: true,
      url: "https://example.supabase.co",
      publishableKey: "sb_publishable_test",
    });
  });
});
