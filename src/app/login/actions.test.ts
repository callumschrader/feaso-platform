import { afterEach, beforeEach, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth/features", () => ({ EMAIL_LINKS_ENABLED: true }));
vi.mock("@/lib/auth/session", () => ({ getSiteUrl: async () => "https://app.example.com" }));
vi.mock("@/lib/auth/reset-email", () => ({ sendSignInEmail: send }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

import { sendSignInLink } from "./actions";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("the answer and its timing never say whether the account exists", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const form = new FormData();
  form.set("email", "a@example.com");
  form.set("next", "//evil.example.com");
  const answers = [];
  // Sent; no such account; a second try within a minute (real accounts only); no answer.
  for (const result of [null, { code: "otp_disabled", status: 422 }, { code: "over_email_send_rate_limit", status: 429 }, new Error("down")]) {
    if (result instanceof Error) send.mockRejectedValueOnce(result);
    else send.mockResolvedValueOnce(result);
    let done = false;
    const answer = sendSignInLink(null, form).finally(() => (done = true));
    await vi.advanceTimersByTimeAsync(2400);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    answers.push(await answer);
  }
  expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
  expect(answers[0]?.message).toContain("If that email belongs to an account");
  expect(send).toHaveBeenCalledWith("a@example.com", "https://app.example.com", "/");
});
