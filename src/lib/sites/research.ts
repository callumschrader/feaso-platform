/**
 * Reads stored research (research_runs.step_claude) for display. The content
 * came from outside (the current tool / Claude), so every field is checked and
 * only http(s) source links are kept as links. Pure, tested.
 */
import { safeUrl } from "./format.ts";
import type { Json, ResearchRow } from "./types.ts";

export type ResearchView = {
  date: string | null;
  summary: string;
  planning: string;
  sales: string;
  gaps: string;
  sources: { title: string; url: string | null }[];
};

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function readResearch(row: ResearchRow | null): ResearchView | null {
  if (!row) return null;
  const c: Json = row.step_claude;
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;
  const sources = Array.isArray(c.sources)
    ? c.sources.flatMap((s) => {
        if (!s || typeof s !== "object" || Array.isArray(s)) return [];
        const url = safeUrl(s.url);
        const title = text(s.title) || url || "";
        return title ? [{ title, url }] : [];
      })
    : [];
  const view: ResearchView = {
    date: text(c.date) || row.finished_at?.slice(0, 10) || null,
    summary: text(c.summary),
    planning: text(c.planning),
    sales: text(c.sales),
    gaps: text(c.gaps),
    sources,
  };
  return view.summary || view.planning || view.sales || view.gaps || sources.length ? view : null;
}
