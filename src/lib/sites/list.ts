/**
 * The Sites list's view of a scenario's saved results (pure, tested). Reads
 * only `results->status` and `results->summary`, so the list stays small.
 */
import { verdictFor } from "./results.ts";

export type ListSummary = {
  verdict: string | null;
  incomplete: boolean;
  profit: number | null;
  marginOnCost: number | null;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const VERDICTS = new Set(["go", "marginal", "no-go"]);

export function listSummary(row: { mode?: unknown; status?: unknown; summary?: unknown } | null): ListSummary {
  const summary = row?.summary;
  if (!row || !summary || typeof summary !== "object" || Array.isArray(summary)) {
    return { verdict: null, incomplete: row?.status === "incomplete", profit: null, marginOnCost: null };
  }
  const s = summary as Record<string, unknown>;
  const v = verdictFor(
    { verdictQuick: s.verdictQuick as never, verdictFull: s.verdictFull as never },
    row.mode === "full" ? "full" : "quick",
  );
  return {
    verdict: typeof v === "string" && VERDICTS.has(v) ? v : null,
    incomplete: row.status === "incomplete",
    profit: num(s.profit),
    marginOnCost: num(s.marginOnCost),
  };
}
