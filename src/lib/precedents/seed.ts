/**
 * Seeding precedents from docs/research/precedents/seed.json (Package C2b).
 * Pure, tested: what the seed script would insert and what it skips. The
 * script writes with the secret key; nothing here touches the database.
 */
import { parsePrecedent, type PrecedentInput } from "./precedents.ts";

export type SeedPlan = {
  insert: (PrecedentInput & { street_key: string })[];
  /** Already on file (same DA number, case ignored) or repeated in the file. */
  skip: { address: string; da_number: string | null; why: string }[];
  issues: string[];
};

const key = (da: string | null) => (da ? da.trim().toLowerCase() : null);

export function planSeed(file: unknown, existingDaNumbers: readonly string[]): SeedPlan {
  const plan: SeedPlan = { insert: [], skip: [], issues: [] };
  const list = file && typeof file === "object" && Array.isArray((file as { precedents?: unknown }).precedents) ? (file as { precedents: unknown[] }).precedents : null;
  if (!list) return { ...plan, issues: ["The seed file has no precedents list"] };
  const seen = new Set(existingDaNumbers.map(key));
  list.forEach((raw, i) => {
    const p = parsePrecedent(raw);
    if (!p.ok) return void plan.issues.push(...p.issues.map((x) => `Row ${i + 1}: ${x}`));
    const k = key(p.value.da_number);
    if (k && seen.has(k)) return void plan.skip.push({ address: p.value.address, da_number: p.value.da_number, why: existingDaNumbers.some((d) => key(d) === k) ? "already on file" : "repeated in the file" });
    if (k) seen.add(k);
    plan.insert.push({ ...p.value, street_key: p.streetKey });
  });
  return plan;
}
