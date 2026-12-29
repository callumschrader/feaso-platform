/** Duplex (dual occupancy) module: two dwellings, sell both or sell one and keep one. */
import { withDefaults, type OrgSettings } from "../core/defaults.ts";
import type { DevTypeModule } from "../core/module.ts";
import { saleEvidenceCheck } from "../core/standards-marks.ts";
import type { CoreInputs } from "../core/types.ts";
import { EngineInputError, validateCoreInputs } from "../core/validate.ts";
import { CONTRIBUTIONS_TEST, duplexStandards, PRICE_TEST, validateDuplexSite, type DuplexSite } from "./standards.ts";

export const DUPLEX_DWELLINGS = 2;
export const DUPLEX_EXITS = ["Sell both", "Sell one, keep one"] as const;
export type DuplexExit = (typeof DUPLEX_EXITS)[number];

const SOLD: Readonly<Record<DuplexExit, number>> = { "Sell both": 2, "Sell one, keep one": 1 };

/** Duplex scenario inputs: core inputs without dwellings/sold, plus the exit label. */
export type DuplexInputs = Omit<CoreInputs, "dwellings" | "sold"> & { scenario: DuplexExit };

/** Scenario defaults: core defaults plus the "Sell both" exit. */
export function duplexWithDefaults<T extends object>(partial: T, org: OrgSettings = {}) {
  return withDefaults({ scenario: "Sell both", ...partial }, org);
}

/** Maps duplex inputs to core inputs. Refuses any exit label other than the two duplex ones. */
export function duplexToCore(inputs: unknown): CoreInputs {
  const x = (typeof inputs === "object" && inputs !== null ? inputs : {}) as Record<string, unknown>;
  const scenario = x.scenario;
  const exitOk = (DUPLEX_EXITS as readonly unknown[]).includes(scenario);
  let core: CoreInputs | undefined;
  const issues: string[] = [];
  if (!exitOk) issues.push(`scenario: must be one of ${DUPLEX_EXITS.map((e) => `"${e}"`).join(", ")}`);
  // Duplex sales are always at the end (as the current tool): staged sales are townhouses only.
  if (x.salesTiming !== undefined && x.salesTiming !== "end") issues.push('salesTiming: duplex sales settle at the end ("end")');
  try {
    core = validateCoreInputs({
      ...x,
      salesTiming: undefined,
      dwellings: DUPLEX_DWELLINGS,
      sold: exitOk ? SOLD[scenario as DuplexExit] : DUPLEX_DWELLINGS,
    });
  } catch (e) {
    if (!(e instanceof EngineInputError)) throw e;
    issues.push(...e.issues);
  }
  if (issues.length || !core) throw new EngineInputError(issues);
  return core;
}

export const duplexModule: DevTypeModule<DuplexSite> = {
  devType: "duplex",
  label: "Duplex (dual occupancy)",
  exits: DUPLEX_EXITS,
  toCoreInputs: duplexToCore,
  validateSite: validateDuplexSite,
  standards: (site, inputs) => duplexStandards(site, inputs.gfaEach),
  quickChecks(site, inputs, analysis) {
    const tests = duplexStandards(site, inputs.gfaEach);
    // A semi-detached pair has no minimum site area: its lot size takes that place.
    const gating = tests.filter((t) => t.id === "siteArea" || t.id === "frontage" || t.id === "permissibility" || (site.pathway === "semi_torrens" && t.id === "subdivision"));
    const assumed = tests.filter((t) => t.id === PRICE_TEST || t.id === CONTRIBUTIONS_TEST || (t.id === "fsr" && t.unconfirmed?.includes("gfaEach")));
    return { gating, other: [saleEvidenceCheck(inputs, analysis), ...assumed] };
  },
};
