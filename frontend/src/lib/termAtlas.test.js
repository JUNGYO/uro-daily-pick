import { expect, it } from "vitest";
import { makeAtlas, analyze, searchTerms, provenance, risingTerms } from "./termAtlas";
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
