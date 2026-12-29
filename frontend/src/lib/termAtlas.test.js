import { expect, it } from "vitest";
import {
  makeAtlas,
  analyze,
  searchTerms,
  provenance,
  sourceGroups,
  distinctiveTopics,
  risingTerms,
} from "./termAtlas";
const atlas = makeAtlas({
  terms: [
    ["Prostate Cancer", "M0017834", "C"],
    ["Prostate-Specific Antigen", "M0026444", "D"],
    ...Array.from({ length: 110 }, (_, i) => ["Term " + i, "T" + i, "E"]),
  ],
  docs: [
    ["1", "2026", "rct", [0, 1, 1, 111]],
    ["2", "2027", "review", [1]],
    ["3", "2026", "rct", [0]],
    ["4", "2025", "rct", []],
    ["5", "2026", "rct", Array.from({ length: 111 }, (_, i) => i)],
  ],
});
const f = { from: 2000, to: 2027, type: "" };
const [a, b] = atlas.vocabulary;
it("keeps the full denominator, rare terms, future dates and unique document counts", () => {
  const s = analyze(atlas, f);
  expect(s.matched).toHaveLength(5);
  expect(atlas.tagged).toBe(4);
  expect(s.ranked).toHaveLength(112);
  expect(searchTerms(s.ranked, "PSA")[0].n).toBe(3);
  expect(searchTerms(s.ranked, "전립선암")[0].id).toBe(a.id);
  expect(searchTerms(s.ranked, "Term 109")[0].n).toBe(1);
});
it("keeps all neighbors when selecting a pair without changing the focus list", () => {
  const sel = { ...f, from: 2026, type: "rct" };
  const s = analyze(atlas, sel, a, b);
  expect(s.ranked).toEqual(analyze(atlas, sel, a).ranked);
  expect(s.matched.map((p) => p.pmid)).toEqual(["1", "5"]);
});
it("joins before projection by stable identifiers and preserves exact hit provenance", () => {
  const data = makeAtlas(
    {
      terms: [
        ["Cancer", "M0017834", "C"],
        ["PSA", "M0026444", "D"],
      ],
      docs: [
        ["1", 2024, "review", [0]],
        ["2", 2025, "rct", [0, 1]],
        ["4", 2024, "rct", []],
      ],
    },
    {
      docs: [
        ["1", 2025, "rct", true, 2],
        ["2", 2025, "rct", false, 1],
        ["3", 2025, "review", true],
      ],
      entities: [
        ["a", "M0017834", "Prostatic Neoplasms", ["2", "3"]],
        ["b", "M0026444", "PSA", ["1", "2", "3"]],
        ["c", null, "PSA", ["1", "1"]],
      ],
    },
  );
  const [x, y, z] = data.vocabulary;
  expect(z.id).toBe("ai-c");
  expect(searchTerms(data.vocabulary, "Prostatic Neoplasms")).toEqual([x]);
  expect(data.papers).toHaveLength(4);
  const scope = analyze(data, f, x, y);
  expect(scope.matched.map((p) => provenance(p, data, x, y))).toEqual(["Combined", "Both indexes", "AI"]);
  expect(scope.detailed.map((p) => p.pmid)).toEqual(["1", "3"]);
  expect(scope.results.map((p) => p.pmid)).toEqual(["1"]);
  const contributions = sourceGroups(scope.matched, data, x, y);
  expect(Object.entries(contributions).map(([k, docs]) => [k, docs.map((p) => p.pmid)])).toEqual([
    ["MeSH", []],
    ["Both indexes", ["2"]],
    ["AI", ["3"]],
    ["Combined", ["1"]],
  ]);
  expect(sourceGroups(data.papers, data)["Both indexes"]).toHaveLength(2);
  expect(sourceGroups(data.papers, data).MeSH.map((p) => p.pmid)).toEqual(["4"]);
  const community = new Set(["M0017834"]);
  const hits = analyze(data, f, null, null, community);
  expect(sourceGroups(hits.matched, data, null, null, community).MeSH.map((p) => p.pmid)).toEqual(["1"]);
  expect(scope.designs).toEqual([
    ["rct", 2],
    ["review", 1],
  ]);
  expect(analyze(data, { ...f, type: "rct" }, x, y).matched.map((p) => p.pmid)).toEqual(["1", "2"]);
  expect(analyze(data, f, z).matched.length).toBe(1);
});
it("compares shares over observed complete years only", () => {
  const data = makeAtlas({
    terms: [["Cancer", "M0017834", "C"]],
    docs: Array.from({ length: 10 }, (_, i) => [
      String(i),
      2023 + Math.floor(i / 4),
      "rct",
      i >= 4 ? [0] : [],
    ]),
  });
  const scope = analyze(data, f);
  const compare = (year) => risingTerms(data, scope, { ...f, from: 2023 }, null, null, null, year);
  expect(compare(2024)).toBeNull();
  expect(compare(2025).n).toEqual([4, 4]);
  expect(compare(2025).terms[0].delta).toBe(100);
  expect(compare(2027)).toBeNull();
});
it("does not invent edges or re-open an empty selection", () => {
  const s = analyze(atlas, { ...f, from: 2027 }, a, b);
  expect(s.matched).toEqual([]);
});

import { termHierarchy } from "./termProjection";
import { termCommunityTree } from "./conceptCommunities";
it("represents all groups, rare members and isolates once and rolls up distinct papers", () => {
  const rows = Array.from({ length: 100 }, (_, i) => [2 * i, 2 * i + 1]);
  rows.push([4, 7], [4, 7], [200]);
  const tree = termHierarchy(rows, 201);
  expect(tree.flat(Infinity).sort((a, b) => a - b)).toEqual(Array.from({ length: 201 }, (_, i) => i));
  const nodes = Array.from({ length: 201 }, (_, i) => ({
    id: String(i),
    label: "term " + i,
    paper_ids: rows.flatMap((row, j) => (row.includes(i) ? [j] : [])),
  }));
  const map = termCommunityTree({ nodes }, tree);
  const view = map.view("", { selected: "4", peer: "7" });
  expect(view.map.represented_concepts).toBe(201);
  expect(view.edges.find((e) => [e.source, e.target].sort().join() === "4,7").weight).toBe(2);
  expect(view.nodes.some((n) => n.id === "200")).toBe(true);
});
it("uses the union of a community's papers and retains its visible terms", () => {
  const s = analyze(atlas, f, null, null, new Set([a.id, b.id]));
  expect(s.matched).toHaveLength(4);
  expect(s.ranked).toHaveLength(2);
});

import { landscape, reviewOverrides, yearlyShares } from "./termAtlas";
it("uses the joint selection for every time cell and keeps low-frequency and generic terms searchable", () => {
  const data = makeAtlas({
    terms: [
      ["Prostate Cancer", "M0017834", "C"],
      ["PSA", "M0026444", "D"],
      ["Sample Size", "M0000003", "EN"],
      ["Gleason Score", "M0000004", "E"],
    ],
    docs: [
      ["1", 2022, "rct", [0, 1, 2, 3, 3]],
      ["2", 2022, "rct", [0, 1, 2]],
      ["3", 2022, "rct", [0, 3]],
      ["4", 2024, "rct", [0, 1, 2]],
    ],
  });
  const [first, second] = data.vocabulary;
  const s = analyze(data, f, first, second);
  const grid = landscape(s, { from: 2022, to: 2024 }, second, true);
  expect(grid.periods.map((b) => b.n)).toEqual([2, 0, 1]);
  expect(grid.rows.map((r) => r.n)).toEqual([1]);
  expect(grid.rows[0].counts).toEqual([1, 0, 0]);
  expect(landscape(s, f, second, false).total).toBe(2);
  expect(searchTerms(s.ranked, "Sample size")[0].n).toBe(3);
});
it("separates a decline in share from paper volume and excludes incomplete calendar years", () => {
  const data = makeAtlas({
    terms: [
      ["PSA", "M0026444", "D"],
      ["Techniques", "M1111111", "E"],
    ],
    docs: Array.from({ length: 15 }, (_, i) => [
      String(i),
      i < 4 ? 2024 : i < 12 ? 2025 : 2026,
      "rct",
      i < 4 ? [0] : i < 8 ? [0, 1] : [1],
    ]),
  });
  const s = analyze(data, f);
  const trend = risingTerms(data, s, { ...f, from: 2024 }, null, null, null, 2026);
  expect(trend.terms).toHaveLength(0);
  expect(trend.falling[0].delta).toBe(-50);
  expect(yearlyShares(s, trend)[0].values).toEqual([100, 50]);
});
it("reconciles review metadata before counting and filtering, retaining explicit trial labels", () => {
  const fixes = reviewOverrides([
    { pmid: "1", publication_types: ["Journal Article", "Review"] },
    { pmid: "2", publication_types: ["Randomized Controlled Trial", "Review"] },
    { pmid: "3", publication_types: ["Meta-Analysis"] },
    { pmid: "4", publication_types: ["Meta-Analysis"], mesh_terms: ["Randomized Controlled Trial"] },
  ]);
  const data = makeAtlas(
    {
      terms: [],
      docs: [
        ["1", 2026, "rct", []],
        ["2", 2026, "rct", []],
        ["3", 2026, "rct", []],
        ["4", 2026, "rct", []],
      ],
    },
    { docs: [["1", 2026, "rct", true, 1]] },
    fixes,
  );
  expect(analyze(data, { ...f, type: "rct" }).matched.map((p) => p.pmid)).toEqual(["2", "4"]);
  expect(analyze(data, { ...f, type: "review" }).results.map((p) => p.pmid)).toEqual(["1"]);
  expect(analyze(data, { ...f, type: "meta_analysis" }).matched.map((p) => p.pmid)).toEqual(["3"]);
});

it("compares disjoint reference sets and keeps the first term as the base for a pair", () => {
  const data = makeAtlas({
    terms: [
      ["First", "x", "C"],
      ["Second", "y", "C"],
      ["Feature", "z", "C"],
      ["Rare", "r", "C"],
    ],
    docs: [[0, 1, 2, 3], [0, 1, 2], [0, 1, 2], [0, 1, 3], [0, 2], [0], [2], [], []].map((ids, i) => [
      String(i),
      i === 8 ? 2020 : 2025,
      "rct",
      ids,
    ]),
  });
  const [x, y, z] = data.vocabulary;
  const filters = { ...f, from: 2025 };
  const single = distinctiveTopics(analyze(data, filters, x), null, true);
  expect(single.comparison.n).toEqual([2, 6]);
  expect(single.rows.find((r) => r.t.i === z.i)).toMatchObject({ n: 4, other: 1 });
  const pair = distinctiveTopics(analyze(data, filters, x, y), y, true);
  expect(pair.comparison.n).toEqual([2, 4]);
  expect(pair.rows).toHaveLength(1);
  expect(pair.rows[0]).toMatchObject({ n: 3, other: 1, delta: 25 });
  expect(distinctiveTopics(analyze(data, { ...filters, type: "review" }, x), null, true).rows).toEqual([]);
});
