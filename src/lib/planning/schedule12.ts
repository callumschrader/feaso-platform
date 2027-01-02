/**
 * Housing SEPP s 164(1)(k): Chapter 6 leaves out land within 800 m of a public
 * entrance to a Schedule 12 station. Pure, tested. A straight line, unlike the
 * walking distance in s 163.
 *
 * Each station is one mapped point, not its entrances, so a distance from 800 m
 * to 800 m plus the entrance allowance can't be settled here. Within 800 m of
 * the point counts as excluded: it never reads as clear.
 */
import STATIONS from "./data/schedule12-stations.json" with { type: "json" };
import { ENTRANCE_ALLOWANCE_M, WALK_M } from "./lmr.ts";

const RAD = Math.PI / 180;

/** Metres between two points, close enough over a few kilometres. */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const x = (b.lng - a.lng) * RAD * Math.cos(((a.lat + b.lat) / 2) * RAD);
  return Math.hypot(x, (b.lat - a.lat) * RAD) * 6371008.8;
}

export function schedule12(at: { lat: number | null; lng: number | null }): { status: "found" | "not found" | "failed"; classes: string[] } {
  const { lat, lng } = at;
  if (typeof lat !== "number" || typeof lng !== "number") return { status: "failed", classes: [] };
  const near = STATIONS.stations.map((s) => ({ name: s.name, m: metres({ lat, lng }, s) })).sort((a, b) => a.m - b.m)[0];
  if (near.m <= WALK_M) return { status: "found", classes: [near.name] };
  return { status: near.m <= WALK_M + ENTRANCE_ALLOWANCE_M ? "failed" : "not found", classes: [] };
}
