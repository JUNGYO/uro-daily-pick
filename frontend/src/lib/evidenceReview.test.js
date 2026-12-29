import { reviewLeads } from "./evidenceReview";
import { it, expect } from "vitest";
import { reviewSelection, reviewIndex, gapTopics, classify, outcomeProfiles } from "./evidenceReview";
const r = {
  id: "estimate",
  estimate: "0.8",
  ci_low: "0.6",
  ci_high: "0.9",
  ci_level: "95",
  population: "A",
  comparison: "A vs B",
  timepoint: "12 months",
  adjustment: "unadjusted",
  outcome: "Outcome",
  measure: "HR",
};
const up = { ...r, estimate: "1.4", ci_low: "1.1", ci_high: "1.7" };
const build = (...values) => {
  const docs = values.map((v, i) => [String(i), "trial", ["sample_size"], Array.isArray(v) ? v : [v]]);
  const indexed = docs.map(([pmid, , , arr]) => ({ pmid, structured: true, resultCount: arr.length }));
  return reviewSelection({ indexed }, reviewIndex({ docs }));
};
it("distinguishes opposite intervals, uncertainty and matching directions", () => {
  expect(build(r, up).comparisons[0].level).toBe(2);
  expect(build({ ...r, ci_high: 1 }, up).comparisons[0].level).toBe(1);
  expect(build(r, r).comparisons[0].level).toBe(0);
  expect(build(r, up).counts.size).toBe(2);
});
it("never compares one paper with itself or selects ambiguous duplicate estimates", () => {
  expect(build([r, up]).comparisons).toEqual([]);
  expect(build([r, up], r).comparisons).toEqual([]);
  expect(build([r, r], r, up).comparisons[0].examples.map((v) => v.pmid)).toEqual(["1", "2"]);
});
it("keeps missing, reversed and incompatible comparisons separate", () => {
  for (const delta of [
    { unit: "days" },
    { measure: "RR" },
    { adjustment: "not_reported" },
    { timepoint: "unknown" },
    { comparison: "B vs A" },
    { outcome: "Other" },
    { population: null },
    { ci_low: "0" },
    { ci_level: "90" },
    { estimate: "NaN" },
    { ci_high: "1.2" },
  ])
    expect(build(r, { ...up, ...delta }).comparisons).toEqual([]);
  expect(classify({ ...r, measure: "rate" })).toBe("Other measure");
});
it("uses zero for mean differences and requires matching units", () => {
  const a = { ...r, measure: "MD", estimate: "-2", ci_low: "-3", ci_high: "-1", unit: "mm" };
  const b = { ...up, measure: "MD", unit: "mm" };
  expect(build(a, b).comparisons[0].ref).toBe(0);
  expect(build(a, b).comparisons[0].level).toBe(2);
  expect(build(a, { ...b, unit: "cm" }).comparisons).toEqual([]);
});
it("excludes flagged or changing papers from estimates", () => {
  const scope = { indexed: ["1", "2"].map((pmid) => ({ pmid, structured: true, resultCount: 1 })) };
  const res = reviewSelection(
    scope,
    reviewIndex({
      docs: [
        ["1", "flagged", [], [r]],
        ["2", "other", [], []],
      ],
    }),
  );
  expect(res.missing).toHaveLength(1);
  expect(res.samples.get("flagged")).toHaveLength(1);
  expect(res.allResults).toEqual([]);
});
it("keeps design gaps separate from missing AI extraction", () => {
  const rows = gapTopics({
    ranked: [{ i: 0, id: "id", name: "Topic", roots: "C" }],
    selected: [3],
    matched: [
      { ids: [0], design: "rct" },
      { ids: [0], ai: [], resultCount: 2 },
      { ids: [0], ai: [] },
    ],
  });
  expect(rows[0]).toMatchObject({ trial: 1, n: 3, indexed: 2, reported: 1 });
});

it("shows separate reading lists without upgrading partial matches or double counting papers", () => {
  const profiles = outcomeProfiles(
    build(
      [r, r],
      { ...up, population: null },
      { ...up, measure: "RR", ci_low: null },
      { ...up, outcome: "not reported" },
    ),
  );
  expect(profiles).toHaveLength(2);
  expect(profiles[0].papers.size).toBe(2);
  expect(profiles[0]).toMatchObject({ measure: "HR", intervals: 3, matched: 0, signals: 0 });
  expect(profiles[1].intervals).toBe(0);
  expect(outcomeProfiles(build(r, up))[0]).toMatchObject({ matched: 1, signals: 1 });
});

it("suggests source checks by exact label only and counts missing context by paper", () => {
  const a = { ...r, comparison: null, timepoint: null };
  const b = { ...up, adjustment: "not_reported" };
  const res = build([a, { ...a, id: "more", comparison: "A vs B" }], b);
  const leads = reviewLeads(res);
  expect(res.comparisons).toHaveLength(0);
  expect(leads).toHaveLength(1);
  expect(leads[0].coverage.map((c) => c.count)).toEqual([2, 2, 1, 1]);
  expect(leads[0].examples.map((e) => e.id)).toContain("more");
  expect(leads[0].examples).toHaveLength(2);
  expect(reviewLeads(build(r, up))).toEqual([]);
  expect(reviewLeads(build(a, { ...b, measure: "OR" }))).toEqual([]);
  expect(reviewLeads(build(a, { ...b, outcome: "Other" }))).toEqual([]);
  expect(reviewLeads(build([a, a]))).toEqual([]);
});
