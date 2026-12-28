/**
 * Plants wrong figures in a saved answer and counts how many the free checks
 * catch (Package D5a). Pure, tested; used by scripts/live-council.mts and the
 * tests. "nearby": 10% down, 10% up and half as much again. "swapped": every
 * other number printed in the same quotes, which is how a table is misread.
 */
import { passes } from "./review.ts";
import { numbersIn } from "./text.ts";
import { validateCouncil } from "./validate.ts";

type Obj = Record<string, unknown>;
export type Seeded = { tried: number; caught: number; /** Would have been published as Confirmed. */ published: string[]; /** Not published, but nothing new points at the wrong figure. */ unnamed: string[] };

const SKIP = new Set(["type", "basis", "text", "from"]);
/** Every figure of a value, wherever it sits. A "from" that is a number is a table's first edge. */
function spots(v: unknown, path = ""): { at: Obj; key: string; path: string }[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => spots(x, `${path}[${i}]`));
  if (!v || typeof v !== "object") return [];
  return Object.entries(v as Obj).flatMap(([k, x]) => (typeof x === "number" ? [{ at: v as Obj, key: k, path: `${path}.${k}` }] : SKIP.has(k) ? [] : spots(x, `${path}.${k}`)));
}

export function seedErrors(answer: { rules: Obj[] }, ctx: Parameters<typeof validateCouncil>[1], how: "nearby" | "swapped"): Seeded {
  const out: Seeded = { tried: 0, caught: 0, published: [], unnamed: [] };
  for (const original of answer.rules) {
    const rule = structuredClone(original);
    const run = () => validateCouncil({ ...answer, rules: [rule], permissions: [], levies: [], majorRoads: null }, ctx).output.rules[0];
    const before = run();
    if (!before) continue;
    const printed = numbersIn((rule.quotes as { quote: string }[]).map((q) => q.quote).join(" "));
    for (const { at, key, path } of spots(rule.value)) {
      const was = at[key] as number;
      const others = how === "nearby" ? [0.9, 1.1, 1.5].map((m) => Math.round(was * m * 100) / 100) : printed;
      for (const n of new Set(others)) {
        // The same edge written the other way ("301" for "up to 300") isn't an error.
        if (Math.abs(n - was) < 1e-6 || (how === "swapped" && Math.abs(n - was - 1) < 1e-6 && ["upTo", "from"].includes(key) && was > 20)) continue;
        at[key] = n;
        const after = run();
        out.tried += 1;
        const name = `${rule.slot} ${path} ${was} → ${n}`;
        if (!after || after.flags.some((f) => !before.flags.includes(f))) out.caught += 1;
        else if (passes(after)) out.published.push(name);
        else out.unnamed.push(name);
      }
      at[key] = was;
    }
  }
  return out;
}

/** The same for a contributions plan's levies: every rate and cost step, moved and swapped. */
export function seedLevyErrors(answer: { levies: Obj[] }, ctx: Parameters<typeof validateCouncil>[1], how: "nearby" | "swapped"): Seeded {
  const out: Seeded = { tried: 0, caught: 0, published: [], unnamed: [] };
  for (const original of answer.levies) {
    const levy = structuredClone(original);
    const run = () => validateCouncil({ ...answer, rules: [], none: [], permissions: [], levies: [levy], majorRoads: null }, ctx).output.levies[0];
    const before = run();
    if (!before) continue;
    const printed = numbersIn((levy.quotes as { quote: string }[]).map((q) => q.quote).join(" "));
    for (const { at, key, path } of [...spots(levy.bands, "bands"), ...(typeof levy.amount === "number" ? [{ at: levy, key: "amount", path: "amount" }] : [])]) {
      const was = at[key] as number;
      for (const n of new Set(how === "nearby" ? (was ? [0.9, 1.1, 1.5].map((m) => Math.round(was * m * 100) / 100) : [0.5, 1]) : [...printed, 0])) {
        if (Math.abs(n - was) < 1e-6) continue;
        at[key] = n;
        const after = run();
        out.tried += 1;
        const name = `levy ${path} ${was} → ${n}`;
        // Steps out of order can't be used at all, so nothing is published.
        if (!after || after.flags.some((f) => !before.flags.includes(f))) out.caught += 1;
        else if (passes({ flags: after.flags })) out.published.push(name);
        else out.unnamed.push(name);
      }
      at[key] = was;
    }
  }
  return out;
}
