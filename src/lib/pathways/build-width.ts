/**
 * The app's own minimum practical width for two dwellings side by side on
 * separate lots (owner, 2 Jan 2027). It isn't a planning control: it's tested
 * beside them, never in place of a stricter one, and nothing recorded as
 * evidence clears it. Pure, tested.
 *
 * Change the thresholds here and nowhere else.
 */
import type { Fact, PathwayTest } from "./types.ts";

/** Metres, for each new lot. */
export const BUILD_WIDTH = {
  /** Narrower than this: No-go. */
  min: 4,
  /** Narrower than this: Marginal, with a warning. */
  comfortable: 5,
} as const;

export const BUILD_WIDTH_ID = "app_build_width";
export const TOO_NARROW = "Too narrow to build";

const n = (v: number) => v.toLocaleString("en-AU", { maximumFractionDigits: 2 });
const EPS = 1e-9;
const resultFor = (w: number) => (w < BUILD_WIDTH.min - EPS ? "fail" : w < BUILD_WIDTH.comfortable - EPS ? "warning" : "pass") as PathwayTest["result"];

/**
 * `widths`: each way the new lots' width is known (the frontage, the map's
 * width at the building line), the one a person gives first. A narrower one
 * that isn't confirmed and would change the answer leaves it open; so does a
 * width the app doubts.
 */
export function buildWidthTest(widths: readonly Fact[], doubt: string | null): PathwayTest {
  const base = { id: BUILD_WIDTH_ID, label: "Practical width, each new lot", measure: "build_width" as const, kind: null, clause: "App rule, not a planning control" };
  const known = widths.filter((w): w is { value: number; confirmed: boolean } => w.value !== null);
  if (!known.length) return { ...base, result: "unconfirmed", detail: `Not known / ${BUILD_WIDTH.min} m`, margin: null, note: null };
  const [first] = known;
  const narrowest = known.reduce((a, b) => (b.value < a.value ? b : a));
  // The same answer either way rests on the person's own figure.
  const w = resultFor(narrowest.value) === resultFor(first.value) ? { value: Math.min(first.value, narrowest.value), confirmed: first.confirmed } : narrowest;
  const r = resultFor(w.value);
  const open = doubt !== null || !w.confirmed;
  const says = r === "fail" ? `${TOO_NARROW}: each new lot needs at least ${BUILD_WIDTH.min} m.` : r === "warning" ? `Narrow to build: under ${BUILD_WIDTH.comfortable} m leaves little room for stairs, parking and light.` : null;
  return {
    ...base,
    result: open ? "unconfirmed" : r,
    detail: `${n(w.value)} / ${BUILD_WIDTH.min} m`,
    margin: (w.value - BUILD_WIDTH.min) / BUILD_WIDTH.min,
    note: [open ? "The width isn't settled yet." : null, says].filter(Boolean).join(" ") || null,
    actual: w.value,
    actualConfirmed: !open,
  };
}
