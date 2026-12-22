/**
 * Test helper (no test of its own): a fetch that replays responses recorded
 * by `npm run live:planning -- --record`. Unknown URLs answer 404, so a test
 * never reaches the network.
 */
import bayview from "./fixtures/bayview.json" with { type: "json" };
import earlwood from "./fixtures/earlwood.json" with { type: "json" };
import gerringong from "./fixtures/gerringong.json" with { type: "json" };
import marrickville from "./fixtures/marrickville.json" with { type: "json" };
import marrickvilleStreet from "./fixtures/marrickville-street.json" with { type: "json" };
import maroubra from "./fixtures/maroubra.json" with { type: "json" };
import minnamorra from "./fixtures/minnamorra.json" with { type: "json" };
import neville from "./fixtures/neville.json" with { type: "json" };
import nevilleStreet from "./fixtures/neville-street.json" with { type: "json" };
import type { FetchFn } from "./arcgis.ts";

export const FIXTURES = { earlwood, marrickville, gerringong, minnamorra, bayview, neville, maroubra, "neville-street": nevilleStreet, "marrickville-street": marrickvilleStreet } as const;
export type FixtureName = keyof typeof FIXTURES;

/** Replays one or more recorded lookups; `override` replaces answers for URLs containing a key. */
export function replayFetch(names: FixtureName[], override: Record<string, () => { status: number; body: string }> = {}): FetchFn & { calls: string[] } {
  const responses: Record<string, unknown> = Object.assign({}, ...names.map((n) => FIXTURES[n].responses));
  const calls: string[] = [];
  const fn = (async (url: string) => {
    calls.push(url);
    const key = Object.keys(override).find((k) => url.includes(k));
    if (key) {
      const r = override[key]();
      return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => r.body };
    }
    const body = responses[url];
    return body === undefined ? { ok: false, status: 404, text: async () => "not recorded" } : { ok: true, status: 200, text: async () => JSON.stringify(body) };
  }) as FetchFn & { calls: string[] };
  fn.calls = calls;
  return fn;
}
