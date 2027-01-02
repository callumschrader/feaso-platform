/**
 * Options that pass but aren't ranked or recommended yet (owner, 2 Jan 2027):
 * the size or pattern of the new Torrens lots isn't settled, or the site's
 * width isn't. What's open, and what would settle it. Pure, tested.
 */
import type { PathwayOption } from "./types.ts";

type Held = Pick<PathwayOption, "lotsOpen" | "widthOpen">;

export const isHeld = (o: Held): boolean => !!(o.lotsOpen || o.widthOpen);

/** What isn't settled, in words. */
export const heldText = (o: Held): string => [o.widthOpen, o.lotsOpen && `its new lots aren't settled (${o.lotsOpen.why})`].filter(Boolean).join("; ");

/** What would settle it. */
export const heldFix = (o: Held): string => [o.widthOpen && "check the frontage against a deposited plan or survey on Site and planning", o.lotsOpen?.fix].filter(Boolean).join(", and ");

/**
 * Why nothing is recommended, when the option worth the most is held: the
 * next one isn't promoted in its place. Null when nothing held is worth more.
 */
export function heldBack(options: readonly PathwayOption[], best: PathwayOption | null): PathwayOption | null {
  const top = options.filter((o) => o.rankable && o.money && isHeld(o)).sort((a, b) => b.money!.rlv - a.money!.rlv)[0];
  return top && (!best?.money || top.money!.rlv > best.money.rlv) ? top : null;
}
