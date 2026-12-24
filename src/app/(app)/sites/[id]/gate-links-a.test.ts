/** The gates and their links, one part of the cases in test-gate-links.ts. */
import { vi } from "vitest";

vi.mock("next/navigation", () => import("./test-nav"));
vi.mock("./actions", () => new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : async () => ({ ok: true })) }));

const { CASES, gateLinkSuite } = await import("./test-gate-links");
gateLinkSuite(CASES.slice(0, 3));
