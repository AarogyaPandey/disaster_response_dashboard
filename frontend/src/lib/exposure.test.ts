import { describe, expect, it } from "vitest";
import { coverageSensitivity, wilsonInterval } from "./exposure";

describe("exposure transforms", () => {
  it("calculates Wilson 95% intervals and reflects denominator size", () => {
    const small = wilsonInterval(8, 245);
    const large = wilsonInterval(499, 4556);

    expect(small?.lower).toBeCloseTo(1.66369, 4);
    expect(small?.upper).toBeCloseTo(6.30984, 4);
    expect(large?.upper! - large?.lower!).toBeLessThan(small!.upper - small!.lower);
    expect(wilsonInterval(0, 0)).toBeNull();
    expect(() => wilsonInterval(5, 4)).toThrow(RangeError);
  });

  it("compares rankings at the requested coverage cutoffs", () => {
    const rows = [
      { reach_id: "R001", coverage_pct: 100, building_exposure_pct: 10, buildings_exposed: 500 },
      { reach_id: "R002", coverage_pct: 60, building_exposure_pct: 20, buildings_exposed: 20 },
      { reach_id: "R003", coverage_pct: 80, building_exposure_pct: 30, buildings_exposed: 40 },
      { reach_id: "R004", coverage_pct: 40, building_exposure_pct: 50, buildings_exposed: 1000 },
    ];

    expect(coverageSensitivity(rows)).toEqual([
      {
        threshold: 50,
        reachCount: 3,
        topByShare: "R003",
        topByCount: "R001",
        shareAgreement: 1,
        countAgreement: 1,
        shareTopChanged: false,
        countTopChanged: false,
      },
      {
        threshold: 75,
        reachCount: 2,
        topByShare: "R003",
        topByCount: "R001",
        shareAgreement: 1,
        countAgreement: 1,
        shareTopChanged: false,
        countTopChanged: false,
      },
      {
        threshold: 90,
        reachCount: 1,
        topByShare: "R001",
        topByCount: "R001",
        shareAgreement: null,
        countAgreement: null,
        shareTopChanged: true,
        countTopChanged: false,
      },
    ]);
  });
});
