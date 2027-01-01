import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const claims = vi.hoisted(() => ({ sub: "u1" as string | null }));
vi.mock("@/lib/supabase/config", () => ({ readPublicSupabaseConfig: () => ({ ok: true, url: "https://x.supabase.co", publishableKey: "k" }) }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getClaims: async () => ({ data: claims.sub ? { claims } : null }) } }) }));

import { PATH_HEADER } from "@/lib/auth/paths";
import { proxy } from "./proxy";

beforeEach(() => void (claims.sub = "u1"));
const go = (path: string, headers = {}) => proxy(new NextRequest(`https://app.example.com${path}`, { headers }));
const to = (r: Response) => r.headers.get("location")?.replace("https://app.example.com", "");

it("tells the page what was asked for, whatever the browser claims", async () => {
  const r = await go("/admin/spend?fy=2027", { [PATH_HEADER]: "/somewhere/else" });
  expect(r.headers.get(`x-middleware-request-${PATH_HEADER}`)).toBe("/admin/spend?fy=2027");
});

it("signed in and on /login: on to the page asked for, if it's ours", async () => {
  expect(to(await go("/login?next=%2Fprecedents%3Fa%3D1"))).toBe("/precedents?a=1");
  expect(to(await go("/login?next=https%3A%2F%2Fevil.example"))).toBe("/");
  expect(to(await go("/login"))).toBe("/");
});

it("signed out: to sign in, then back", async () => {
  claims.sub = null;
  expect(to(await go("/precedents?a=1"))).toBe("/login?next=%2Fprecedents%3Fa%3D1");
  expect(to(await go("/auth/signed-out?next=%2Fx"))).toBeUndefined();
});
