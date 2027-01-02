/**
 * Which day's rules an application is assessed under. Pure, tested.
 *
 * The day that matters is when the application is lodged, not today (Codes SEPP
 * cl 1.13(10): a complying development application lodged but not decided
 * before 1 Feb 2027 stays under the old rules; Inner West DCP 2026 s 1.2: a DA
 * lodged before 1 Jan 2027 stays under the old DCPs). Nothing lodged means
 * today's rules. A day someone plans to lodge on works the same way, until it
 * has passed: then it's today again.
 *
 * It applies only to the kind of application that was lodged: a DA's date says
 * nothing about a complying development certificate.
 */
import type { RouteId } from "./types.ts";

export const APPLICATIONS = ["DA", "CDC"] as const;
export type Application = (typeof APPLICATIONS)[number];
/** `planned`: not lodged yet, and expected on this day. */
export type Lodgement = { application: Application; date: string; planned: boolean };

/** An LMR option is a DA. */
export const applicationOf = (route: RouteId): Application => (route === "CDC" ? "CDC" : "DA");

export function rulesDay(l: Lodgement | null | undefined, route: RouteId, today: string): string {
  if (!l || l.application !== applicationOf(route)) return today;
  return l.planned && l.date < today ? today : l.date;
}
