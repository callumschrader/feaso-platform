import { afterEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { emailSender } from "./send";

const env = { RESEND_API_KEY: "re_test", EMAIL_FROM: "JACulator <noreply@example.com>" };
const email = { to: "old@example.com", subject: "S", text: "T", replyTo: "help@example.com" };
afterEach(() => vi.unstubAllGlobals());

const answer = (fetch: (url: string, init: RequestInit) => Promise<Response>) => {
  const f = vi.fn(fetch);
  vi.stubGlobal("fetch", f);
  return f;
};

it("is off unless both the key and the sender are set", () => {
  expect(emailSender({})).toBeNull();
  expect(emailSender({ ...env, RESEND_API_KEY: " " })).toBeNull();
  expect(emailSender({ ...env, EMAIL_FROM: undefined })).toBeNull();
});

it("sends plain text, with replies to the support address", async () => {
  const f = answer(async () => Response.json({ id: "1" }));
  expect(await emailSender(env)!(email)).toBeNull();
  const [url, init] = f.mock.calls[0];
  expect(url).toBe("https://api.resend.com/emails");
  expect(new Headers(init.headers).get("authorization")).toBe("Bearer re_test");
  expect(JSON.parse(String(init.body))).toEqual({ from: env.EMAIL_FROM, to: ["old@example.com"], subject: "S", text: "T", reply_to: "help@example.com" });
  await emailSender(env)!({ ...email, replyTo: null });
  expect(JSON.parse(String(f.mock.calls[1][1].body))).not.toHaveProperty("reply_to");
});

it("gives a short reason, never the service's own words", async () => {
  answer(async () => Response.json({ name: "daily_quota_exceeded", message: "for old@example.com" }, { status: 429 }));
  expect(await emailSender(env)!(email)).toBe("daily_quota_exceeded");
  answer(async () => Response.json({ name: "Bad key re_test" }, { status: 401 }));
  expect(await emailSender(env)!(email)).toBe("401");
  answer(async () => Promise.reject(new Error("re_test")));
  expect(await emailSender(env)!(email)).toBe("no_answer");
});
