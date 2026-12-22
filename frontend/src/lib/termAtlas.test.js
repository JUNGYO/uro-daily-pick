import { expect, it } from "vitest";
import { makeAtlas, analyze, searchTerms, comparePapers } from "./termAtlas";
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
it("keeps all neighbors when selecting a pair and compares independent sets by PMID", () => {
  const sel = { ...f, from: 2026, type: "rct" };
  const s = analyze(atlas, sel, a, b);
  expect(s.ranked).toEqual(analyze(atlas, sel, a).ranked);
  expect(s.matched.map((p) => p.pmid)).toEqual(["1", "5"]);
  const diff = comparePapers(
    s.matched,
    {
      docs: [
        ["1", 2026, "rct", true],
        ["9", 2026, "rct", true],
        ["4", 2025, "rct", true],
      ],
    },
    sel,
  );
  expect(diff.ai).toHaveLength(2);
  expect(diff.common.map((p) => p.pmid)).toEqual(["1"]);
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
