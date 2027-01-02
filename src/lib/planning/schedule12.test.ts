import { describe, expect, it } from "vitest";
import { schedule12 } from "./schedule12";

const PUNCHBOWL = { lat: -33.92535, lng: 151.05552 };
/** About `m` metres south of it. */
const south = (m: number) => ({ lat: PUNCHBOWL.lat - m / 111195, lng: PUNCHBOWL.lng });

describe("Housing SEPP s 164(1)(k)", () => {
  it("within 800 m in a straight line is excluded", () => expect(schedule12(south(700))).toEqual({ status: "found", classes: ["Punchbowl"] }));
  it("just past it, an entrance could still be within 800 m: not settled", () => expect(schedule12(south(900)).status).toBe("failed"));
  it("further away is clear", () => expect(schedule12(south(1200)).status).toBe("not found"));
  it("a site with no location is never clear", () => expect(schedule12({ lat: null, lng: null }).status).toBe("failed"));
});
