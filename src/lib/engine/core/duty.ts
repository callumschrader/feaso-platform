import { DUTY_TABLES } from "./duty-tables.ts";

/**
 * NSW transfer duty: the base of the bracket the value falls in plus the rate on
 * the excess, never below the minimum. A value exactly on a threshold uses the
 * lower bracket (as the current tool does), so $103,000 gives $1,662.50.
 */
export function duty(value: number, tableId: string): number {
  const table = DUTY_TABLES[tableId];
  if (!table) throw new Error(`Unknown duty table "${tableId}"`);
  let b = table.brackets[0];
  for (const x of table.brackets) if (value > x.over) b = x;
  return Math.max(table.minimum, b.base + (value - b.over) * b.rate);
}
