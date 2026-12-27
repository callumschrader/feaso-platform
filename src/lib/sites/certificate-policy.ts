/**
 * What an s10.7 certificate can't clear (Package D1; owner, 27 Dec 2026).
 *
 * For acid sulfate soils and aircraft noise the certificate answers "does the
 * council have a policy that restricts development?", not "is the land
 * mapped?". A "no" there clears the checklist item, or the pathway's land
 * test, only where the Planning Portal's map was read and shows nothing.
 * Pure, tested.
 */
import type { SiteBundle } from "./types.ts";

export const POLICY_TOPICS = {
  acidSulfate: { item: "Acid sulfate soils", layer: "acidSulfate" },
  aircraftNoise: { item: "Aircraft noise (ANEF 20+) – acoustic report", layer: "airportNoise" },
} as const;
export type PolicyTopic = keyof typeof POLICY_TOPICS;

export const isPolicyTopic = (topic: string): topic is PolicyTopic => Object.hasOwn(POLICY_TOPICS, topic);
export const isPolicyItem = (item: string): boolean => Object.values(POLICY_TOPICS).some((t) => t.item === item);

/** "clear": read, nothing there. "unread": no lookup, or the layer didn't load. */
export type MapAnswer = { state: "clear" | "mapped" | "unread"; classes: string[] };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** What the site's latest planning lookup shows for the topic. */
export function mapAnswer(bundle: Pick<SiteBundle, "planning">, topic: PolicyTopic): MapAnswer {
  const step = isObj(bundle.planning?.step_planning) ? bundle.planning.step_planning : {};
  const lookup = isObj(step.lookup) ? step.lookup : {};
  const layer = (Array.isArray(lookup.layers) ? lookup.layers : []).find((l) => isObj(l) && l.key === POLICY_TOPICS[topic].layer);
  if (!isObj(layer) || (layer.status !== "found" && layer.status !== "not found")) return { state: "unread", classes: [] };
  if (layer.status === "not found") return { state: "clear", classes: [] };
  const classes = (Array.isArray(layer.features) ? layer.features : []).flatMap((f) => (isObj(f) ? [f.ANEF_CODE, f.LAY_CLASS] : [])).filter((c): c is string => typeof c === "string" && !!c.trim());
  return { state: "mapped", classes: [...new Set(classes.map((c) => c.trim()))] };
}

const shown = (m: MapAnswer) => (m.classes.length ? m.classes.join(", ") : "the land as affected");

/** Why a certificate's "no" doesn't clear the item, or null when it does. */
export function notCleared(bundle: Pick<SiteBundle, "planning">, topic: PolicyTopic): string | null {
  const m = mapAnswer(bundle, topic);
  if (m.state === "clear") return null;
  const only = "The certificate only says the council has no policy restriction";
  return m.state === "mapped" ? `${only}. The Planning Portal's map shows ${shown(m)}, so it isn't cleared` : `${only}. The Planning Portal's map hasn't been read, so it isn't cleared`;
}
