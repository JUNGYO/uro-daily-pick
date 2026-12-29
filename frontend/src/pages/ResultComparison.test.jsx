import { expect, it } from "vitest";
import { studyHistory } from "./StudyHistory";
import { directionNote, ratioAxis } from "./ResultComparison";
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

it("never equates unreported adjustment or time points", () => {
  for (const incomplete of [
    { adjustment: "not_reported" },
    { timepoint: "not_reported" },
    { ci_level: 100 },
  ]) {
    const a = { ...r, ...incomplete };
    expect(ratioAxis([a, a])).toBeNull();
  }
});
it("flags opposite directions only for matching labels and intervals", () => {
  const b = { ...r, estimate: "1.4", ci_low: "1.1", ci_high: "2" };
  expect(directionNote([r, b])).toContain("includes 1");
  expect(directionNote([{ ...r, ci_high: "0.95" }, b])).toContain("opposite sides");
  expect(directionNote([r, { ...b, comparison: "B vs A" }])).toBeNull();
});
it("counts distinct papers, fills empty years and selects dated trial records", () => {
  const data = [
    { year: 2025, design: "rct", pmid: "12", resultCount: 5 },
    { year: 2023, design: "meta_analysis", pmid: "11", resultCount: 1 },
    { year: 2022, design: "rct", pmid: "10", resultCount: 0 },
    { year: 2022, design: "review", pmid: "9", resultCount: 3 },
  ];
  const { years, anchors } = studyHistory(data, 2022, 2025);
  expect(years.map((y) => [y.papers, y.trials, y.results])).toEqual([
    [2, 1, 1],
    [1, 1, 1],
    [0, 0, 0],
    [1, 1, 1],
  ]);
  expect(anchors.map((p) => p.pmid)).toEqual(["11", "12"]);
  expect(studyHistory(data, 2025, 2025).anchors).toHaveLength(1);
});
