/**
 * Why Claude's API refused, in words a person can act on (Package D5c). A
 * spending limit once read as "couldn't open these pages". Pure, tested.
 * Every message here means nothing was charged, so the batch can be tried
 * again without a new approval.
 */
const LIMIT = "Claude's account has reached its spending limit in the Anthropic Console. Raise the limit there";
const TRY = "Nothing was charged. Try again in a few minutes.";
const FIXED = [
  `Claude is busy at the moment. ${TRY}`,
  "Claude didn't accept this server's key. Nothing was charged. Check it in the Anthropic Console.",
  "These pages are too big to send at once. Nothing was charged. Choose fewer pages.",
  "Claude couldn't open these pages. Nothing was charged. Try a clearer copy.",
  `Claude couldn't be reached. ${TRY}`,
] as const;
const [BUSY, KEY, BIG, PDF, OTHER] = FIXED;

export function apiProblem(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  const status = (e as { status?: unknown } | null)?.status ?? Number(/^\s*(\d{3})\b/.exec(m)?.[1]);
  if (/usage limits?|credit balance|billing/i.test(m)) {
    const until = /regain access on (\d{4})-(\d{2})-(\d{2})/.exec(m);
    return `${LIMIT}${until ? `, or wait until ${Number(until[3])} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(until[2]) - 1]} ${until[1]}` : ""}. Nothing was charged.`;
  }
  if (status === 429 || (typeof status === "number" && status >= 500)) return BUSY;
  if (status === 401 || status === 403) return KEY;
  if (status === 413 || /too large|too long|maximum.*(?:pages|tokens|size)/i.test(m)) return BIG;
  if (status === 400) return PDF;
  return OTHER;
}

export const isUncharged = (error: string | null | undefined): boolean => !!error && (error.startsWith(LIMIT) || (FIXED as readonly string[]).includes(error));
