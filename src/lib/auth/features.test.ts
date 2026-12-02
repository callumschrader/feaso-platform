import { describe, expect, it } from "vitest";
import { isSwitchOn } from "./features";

describe("isSwitchOn", () => {
  it.each(["on", "ON", " true ", "1", "yes"])("%j is on", (v) => {
    expect(isSwitchOn(v)).toBe(true);
  });

  it.each([undefined, "", "off", "false", "0", "no", "enabled"])("%j is off", (v) => {
    expect(isSwitchOn(v)).toBe(false);
  });
});
