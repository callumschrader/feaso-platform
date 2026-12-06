/**
 * The contract each development type implements (types only). Core does the
 * money; a module turns its own scenario inputs into core inputs and supplies
 * its planning standards and quick-screen checks.
 */
import type { Analysis } from "./analyse.ts";
import type { CoreInputs } from "./types.ts";
import type { StandardsTest } from "./verdict.ts";

export const DEV_TYPES = ["duplex", "townhouses"] as const;
export type DevType = (typeof DEV_TYPES)[number];

export interface QuickChecks {
  /** A fail here makes the quick screen No-go. */
  gating: StandardsTest[];
  /** Only "unresolved" matters for these (makes it Marginal). */
  other: StandardsTest[];
}

export interface DevTypeModule<Site = unknown> {
  devType: DevType;
  label: string;
  /** Exit labels this type accepts in `inputs.scenario`. */
  exits: readonly string[];
  /** Maps scenario inputs to core inputs (sets dwellings and sold). Throws EngineInputError. */
  toCoreInputs(inputs: unknown): CoreInputs;
  /** Strict check of the site and planning inputs. Throws EngineInputError. */
  validateSite(site: unknown): Site;
  /** Planning standards for the full feasibility. */
  standards(site: Site, inputs: CoreInputs): StandardsTest[];
  /** Checks for the quick screen. */
  quickChecks(site: Site, inputs: CoreInputs, analysis: Analysis): QuickChecks;
}
