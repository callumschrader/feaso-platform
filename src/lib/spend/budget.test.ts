import { describe, expect, it } from "vitest";
import { bandFor, bandMessage, isStale, parseCap, parseRate, refusalMessage, refusedMessage, summariseMonth, sydneyMonth, userBandMessage, type UsageRow } from "./budget";

describe("parseCap (whole dollars, A$0–1,000)", () => {
  it("accepts whole dollars in range, with or without $ and commas", () => {
    expect(parseCap("100")).toEqual({ ok: true, value: 100 });
    expect(parseCap("$1,000")).toEqual({ ok: true, value: 1000 });
    expect(parseCap("A$0")).toEqual({ ok: true, value: 0 });
    expect(parseCap(250)).toEqual({ ok: true, value: 250 });
  });
  it("refuses cents, out of range and non-numbers", () => {
    for (const bad of ["100.5", "-1", "1001", "abc", "", null, undefined]) expect(parseCap(bad).ok).toBe(false);
  });
});

describe("parseRate (1.0–2.5, up to 4 dp)", () => {
  it("accepts rates in range", () => {
    expect(parseRate("1.55")).toEqual({ ok: true, value: 1.55 });
    expect(parseRate("1")).toEqual({ ok: true, value: 1 });
    expect(parseRate("2.5")).toEqual({ ok: true, value: 2.5 });
    expect(parseRate("1.5432")).toEqual({ ok: true, value: 1.5432 });
  });
  it("refuses out of range, too many decimals and non-numbers", () => {
    for (const bad of ["0.99", "2.51", "1.55555", "x", ""]) expect(parseRate(bad).ok).toBe(false);
  });
});

describe("bands (match public.spend_band)", () => {
  it("near from 80%, used at 100%; a A$0 cap is used", () => {
    expect(bandFor(79.99, 100)).toBe("ok");
    expect(bandFor(80, 100)).toBe("near");
    expect(bandFor(99.99, 100)).toBe("near");
    expect(bandFor(100, 100)).toBe("used");
    expect(bandFor(0, 0)).toBe("used");
  });
  it("messages carry no figures", () => {
    expect(bandMessage("ok")).toBeNull();
    expect(bandMessage(null)).toBeNull();
    for (const b of ["near", "used"] as const) expect(bandMessage(b)).not.toMatch(/\d/);
    expect(refusalMessage(false, 95, 100, 12)).not.toMatch(/\d/);
    expect(refusalMessage(true, 95, 100, 12)).toContain("A$5.00 of A$100 left");
  });
});

describe("sydneyMonth", () => {
  it("uses Sydney time across the month boundary", () => {
    // 31 Dec 2026 13:30 UTC is 1 Jan 2027 00:30 in Sydney (AEDT, UTC+11).
    expect(sydneyMonth(new Date("2026-12-31T13:30:00Z"))).toBe("2027-01");
    expect(sydneyMonth(new Date("2026-12-31T12:59:00Z"))).toBe("2026-12");
    // 30 Jun 14:30 UTC is 1 Jul 00:30 in Sydney (AEST, UTC+10).
    expect(sydneyMonth(new Date("2026-06-30T14:30:00Z"))).toBe("2026-07");
  });
});

describe("summariseMonth", () => {
  const now = new Date("2026-12-08T10:00:00Z");
  const row = (o: Partial<UsageRow>): UsageRow => ({ status: "settled", reserved_aud: 12, cost_aud: 3, created_at: "2026-12-08T09:59:00Z", ...o });

  it("counts settled costs and open reservations; ignores released rows and other months", () => {
    const s = summariseMonth(
      [
        row({ cost_aud: 3.5 }),
        row({ cost_aud: 14 }), // over the estimate: counted as it is
        row({ status: "reserved", cost_aud: null }),
        row({ status: "released", cost_aud: null }),
        row({ cost_aud: 50, created_at: "2026-11-30T12:00:00Z" }), // 30 Nov, 11 pm Sydney: last month
      ],
      100,
      now,
    );
    expect(s).toMatchObject({ settledAud: 17.5, reservedAud: 12, totalAud: 29.5, remainingAud: 70.5, band: "ok", runs: 3, notSettled: 0 });
    expect(s.fraction).toBeCloseTo(0.295, 9);
  });

  it("flags reservations left open past 6 minutes, still counted in full", () => {
    const old = row({ status: "reserved", cost_aud: null, created_at: "2026-12-08T09:50:00Z" });
    expect(isStale(old, now)).toBe(true);
    expect(isStale(row({ status: "reserved", cost_aud: null }), now)).toBe(false);
    expect(summariseMonth([old], 100, now)).toMatchObject({ reservedAud: 12, notSettled: 1 });
  });

  it("near and used bands, and nothing remaining past the cap", () => {
    expect(summariseMonth([row({ cost_aud: 85 })], 100, now).band).toBe("near");
    expect(summariseMonth([row({ cost_aud: 101 })], 100, now)).toMatchObject({ band: "used", remainingAud: 0 });
  });
});

describe("a person's own limit", () => {
  const r = { by: "user" as const, spentAud: 30, capAud: 100, userSpentAud: 21.5, userLimitAud: 20 };
  it("an Analyst is told to ask, with no figures; an Admin sees them", () => {
    expect(refusedMessage(false, r, 12)).toBe("You've reached your monthly research limit. Ask an Admin.");
    expect(refusedMessage(true, r, 12)).toContain("A$21.50 used of A$20");
  });
  it("the organisation's budget keeps its own message", () => {
    expect(refusedMessage(false, { ...r, by: "organisation" }, 12)).toBe(refusalMessage(false, 30, 100, 12));
    expect(refusedMessage(true, { ...r, by: "organisation" }, 12)).toBe(refusalMessage(true, 30, 100, 12));
  });
  it("bands carry no figures", () => {
    expect(userBandMessage("ok")).toBeNull();
    expect(userBandMessage(null)).toBeNull();
    for (const b of ["near", "used"] as const) expect(userBandMessage(b)).not.toMatch(/\d/);
  });
});
