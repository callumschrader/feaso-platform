import { afterEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/config", () => ({ readPublicSupabaseConfig: () => ({ ok: true, url: "https://x.supabase.co", publishableKey: "sb_publishable_test" }) }));
import { sendResetEmail, sendSignInEmail } from "./reset-email";

afterEach(() => vi.unstubAllGlobals());

const answer = (status: number, body: unknown) => {
  const fetch = vi.fn<(url: unknown, init: { body: string }) => Promise<Response>>(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

it("asks for a link that isn't tied to the browser asking, back to the reset page", async () => {
  const fetch = answer(200, {});
  expect(await sendResetEmail("a@example.com", "https://app.example.com")).toBeNull();
  const [url, init] = fetch.mock.calls[0];
  expect(new URL(String(url)).searchParams.get("redirect_to")).toBe("https://app.example.com/auth/reset");
  // A code challenge is what ties a link to one browser.
  expect(JSON.parse(init.body)).toMatchObject({ email: "a@example.com", code_challenge: null });
});

it("passes on why it wasn't sent", async () => {
  answer(429, { error_code: "over_email_send_rate_limit", message: "limit" });
  expect(await sendResetEmail("a@example.com", "https://app.example.com")).toEqual({ code: "over_email_send_rate_limit", status: 429 });
});

it("a sign-in link isn't tied to a browser either, keeps the page, and never makes an account", async () => {
  const fetch = answer(200, {});
  expect(await sendSignInEmail("a@example.com", "https://app.example.com", "/precedents?a=1")).toBeNull();
  const [url, init] = fetch.mock.calls[0];
  // The email template adds the token with "&", so there must always be a "?".
  expect(new URL(String(url)).searchParams.get("redirect_to")).toBe("https://app.example.com/auth/confirm?next=%2Fprecedents%3Fa%3D1");
  expect(JSON.parse(init.body)).toMatchObject({ email: "a@example.com", create_user: false, code_challenge: null });
});
