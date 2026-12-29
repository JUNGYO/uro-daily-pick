import { expect, it } from "vitest";
import { ratioAxis } from "./ResultComparison";
const r = {
  measure: "HR",
  unit: null,
  comparison: "A vs B",
  population: "Group 1",
  outcome: "Outcome",
  timepoint: "12 months",
  ci_level: "95",
  adjustment: "adjusted",
  estimate: "0.8",
  ci_low: "0.5",
  ci_high: "1.1",
};
it("uses a log scale centered at one for matching estimates", () => {
  const axis = ratioAxis([r, { ...r, estimate: "1.4", ci_low: "1.1", ci_high: "2" }]);
  expect(axis(1)).toBe(50);
  expect(axis(0.5)).toBeCloseTo(5);
  expect(axis(2)).toBeCloseTo(95);
});
it("never plots a shared axis for missing, invalid or differently labelled estimates", () => {
  for (const change of [
    { measure: "OR" },
    { outcome: "Other" },
    { population: null },
    { comparison: "B vs A" },
    { ci_low: 0 },
    { ci_high: "0.1" },
    { timepoint: "Later" },
    { adjustment: "unknown" },
    { ci_level: "90" },
  ])
    expect(ratioAxis([r, { ...r, ...change }])).toBeNull();
  expect(ratioAxis([null, r])).toBeNull();
  expect(ratioAxis([r])).toBeNull();
});
