/**
 * Loaded before every test file (unit and database): tests never call the
 * paid Claude API or email anyone through Resend. The keys are removed and any request to either throws, so
 * a test that forgets to pass a replayed ClaudeFn fails instead of spending.
 */
delete process.env.ANTHROPIC_API_KEY;
delete process.env.RESEND_API_KEY;
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (/^https?:\/\/([a-z0-9-]+\.)*anthropic\.com/i.test(url)) throw new Error(`Tests must not call the paid Claude API (${url}).`);
  if (/^https?:\/\/([a-z0-9-]+\.)*resend\.com/i.test(url)) throw new Error("Tests must not send email.");
  return realFetch(input, init);
}) as typeof fetch;
