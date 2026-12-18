/**
 * Resolving a "Possible duplicate" pair on the Sales step (A2b): "Same sale –
 * merge" keeps one row and folds the other into it. Pure: what may be kept,
 * and the writes, for save.ts to apply.
 *
 * - A row used in the price is the one kept, and its values don't change. When
 *   both or neither are used, the person chooses.
 * - The kept row gains every source link (`source_url` stays its main link;
 *   `source_urls` at most 20) and fills its empty details from the other.
 *   It becomes licensed if either was, so a licensed link never reaches Viewers.
 * - A different price or date is offered for Accept or Reject: the kept row's
 *   stand unless the person accepts the other's (`price: "other"`).
 * - Writes come in two steps around deleting the duplicate: links and details
 *   first (a failure there loses nothing), then what could clash with the
 *   duplicate's unique keys (address key, date).
 * - The kept row also takes the duplicate's "not a duplicate" decisions.
 *
 * "Not a duplicate – keep both" (planKeepBoth) writes each row's id into the
 * other's `distinct_from`, so `duplicatePairs` never flags the pair again.
 */
import { duplicatePairs } from "../research/dedupe.ts";
import type { SaleRow } from "./types.ts";

export type MergeRequest = { keep: string; remove: string; price: "keep" | "other" };

export const MAX_LINKS = 20;
/** At most this many "not a duplicate" decisions per sale (the database checks it too). */
export const MAX_DISTINCT = 50;

/** Details a kept row takes from the other when its own are empty. */
const FILL = ["land_m2", "gfa_m2", "beds", "baths", "cars", "description", "adj_reason", "new_build", "distance_m"] as const;

export type MergeChoice = {
  /** The rows that may be kept: one when only one is used in the price. */
  keepable: string[];
  /** Price or date differ: the person accepts or rejects the other's. */
  differs: boolean;
};

export function mergeChoice(a: SaleRow, b: SaleRow): MergeChoice {
  const keepable = a.included && !b.included ? [a.id] : b.included && !a.included ? [b.id] : [a.id, b.id];
  return { keepable, differs: a.price !== b.price || (a.sold_date ?? null) !== (b.sold_date ?? null) };
}

export function parseMergeRequest(raw: unknown): MergeRequest | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.keep !== "string" || typeof r.remove !== "string" || r.keep === r.remove) return null;
  if (r.price !== "keep" && r.price !== "other") return null;
  return { keep: r.keep, remove: r.remove, price: r.price };
}

const empty = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

export type MergePlan =
  | { ok: true; keep: SaleRow; remove: SaleRow; before: Record<string, unknown>; after: Record<string, unknown> }
  | { ok: false; error: string };

export function planMerge(rows: readonly SaleRow[], req: MergeRequest): MergePlan {
  const keep = rows.find((r) => r.id === req.keep);
  const remove = rows.find((r) => r.id === req.remove);
  if (!keep || !remove) return { ok: false, error: "One of these sales is no longer on the site. Reload to see the changes." };
  if (!duplicatePairs(rows).some(([x, y]) => (x === keep.id && y === remove.id) || (x === remove.id && y === keep.id))) {
    return { ok: false, error: "These two sales aren't flagged as a possible duplicate." };
  }
  const choice = mergeChoice(keep, remove);
  if (!choice.keepable.includes(keep.id)) return { ok: false, error: "Keep the sale used in the price." };

  const before: Record<string, unknown> = {};
  const links = [...new Set([keep.source_url, ...(keep.source_urls ?? []), remove.source_url, ...(remove.source_urls ?? [])].filter((u): u is string => !!u && !!u.trim()))];
  const main = keep.source_url?.trim() ? keep.source_url : (links[0] ?? null);
  const others = links.filter((u) => u !== main).slice(0, MAX_LINKS);
  if (main !== keep.source_url) before.source_url = main;
  if (JSON.stringify(others) !== JSON.stringify(keep.source_urls ?? [])) before.source_urls = others;
  const k = keep as unknown as Record<string, unknown>;
  const o = remove as unknown as Record<string, unknown>;
  for (const f of FILL) if (empty(k[f]) && !empty(o[f])) before[f] = o[f];
  if (keep.seen_in === "search_only" && remove.seen_in === "opened") before.seen_in = "opened";
  if (remove.licensed && !keep.licensed) before.licensed = true;
  const distinct = [...new Set([...(keep.distinct_from ?? []), ...(remove.distinct_from ?? [])])].filter((id) => id !== keep.id && id !== remove.id);
  if (distinct.length > MAX_DISTINCT) return { ok: false, error: "This sale has too many \"not a duplicate\" decisions to merge." };
  if (JSON.stringify(distinct) !== JSON.stringify(keep.distinct_from ?? [])) before.distinct_from = distinct;

  const after: Record<string, unknown> = {};
  if (empty(keep.address_key) && !empty(remove.address_key)) after.address_key = remove.address_key;
  if (req.price === "other" && choice.differs) {
    after.price = remove.price;
    after.sold_date = remove.sold_date;
    after.sold_date_precision = remove.sold_date_precision ?? "day";
  }
  return { ok: true, keep, remove, before, after };
}

export type KeepBothRequest = { a: string; b: string };

export function parseKeepBothRequest(raw: unknown): KeepBothRequest | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.a !== "string" || typeof r.b !== "string" || r.a === r.b) return null;
  return { a: r.a, b: r.b };
}

export type KeepBothPlan = { ok: true; writes: { sale: SaleRow; distinct_from: string[] }[] } | { ok: false; error: string };

/** "Not a duplicate – keep both": each row lists the other, so the pair is never flagged again. */
export function planKeepBoth(rows: readonly SaleRow[], req: KeepBothRequest): KeepBothPlan {
  const a = rows.find((r) => r.id === req.a);
  const b = rows.find((r) => r.id === req.b);
  if (!a || !b) return { ok: false, error: "One of these sales is no longer on the site. Reload to see the changes." };
  if (!duplicatePairs(rows).some(([x, y]) => (x === a.id && y === b.id) || (x === b.id && y === a.id))) {
    return { ok: false, error: "These two sales aren't flagged as a possible duplicate." };
  }
  const writes = [
    { sale: a, distinct_from: [...new Set([...(a.distinct_from ?? []), b.id])] },
    { sale: b, distinct_from: [...new Set([...(b.distinct_from ?? []), a.id])] },
  ];
  if (writes.some((w) => w.distinct_from.length > MAX_DISTINCT)) return { ok: false, error: "This sale has too many \"not a duplicate\" decisions." };
  return { ok: true, writes };
}
