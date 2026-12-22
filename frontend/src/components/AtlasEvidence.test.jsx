import { fireEvent, render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { IndexCoverage, PairEvidence, directPairs } from "./AtlasEvidence";

const graph = {
  nodes: [
    { id: "a", label: "Prostate cancer", document_count: 20 },
    { id: "b", label: "Antigen", document_count: 10 },
    { id: "c", label: "Radiation", document_count: 3 },
  ],
  edges: [
    { source: "a", target: "c", weight: 1 },
    { source: "b", target: "a", weight: 5 },
    { source: "b", target: "c", weight: 2 },
  ],
};
describe("Atlas evidence", () => {
  it("uses the corpus denominator and separates the index timestamp from polling", () => {
    const { rerender } = render(
      <IndexCoverage
        data={{
          updated_at: "2026-12-20T17:19:00Z",
          indexed_originals: 12,
          available_originals: 80,
          matched_documents: 2,
        }}
      />,
    );
    expect(screen.getByText("15.0%")).toBeVisible();
    expect(screen.getByText(/21 Dec 2026/)).toBeVisible();
    expect(screen.getByText(/68 awaiting indexing/)).toBeVisible();
    rerender(<IndexCoverage data={{}} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
  it("uses direct edges and only limits community pairs before selecting a concept", () => {
    const members = ["a", "b"];
    const current = directPairs(graph, members, null);
    expect(current.pairs).toHaveLength(1);
    expect(current.pairs[0].overlap).toBe(0.2);
    const onPair = vi.fn();
    render(<PairEvidence graph={graph} focus="a" members={members} onPair={onPair} />);
    expect(screen.getByText("25.0%")).toBeVisible();
    expect(screen.queryByText("Radiation")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /All/ }));
    fireEvent.click(screen.getByText("Radiation"));
    expect(onPair).toHaveBeenCalledWith("a", "c");
    fireEvent.click(screen.getByText("Antigen"));
    expect(onPair).toHaveBeenLastCalledWith("a", "b");
  });
  it("does not hide sparse evidence or truncate the list", () => {
    const data = {
      nodes: graph.nodes.concat(
        Array.from({ length: 6 }, (_, i) => ({ id: String(i), label: "Neighbor " + i, document_count: 1 })),
      ),
      edges: Array.from({ length: 6 }, (_, i) => ({ source: "a", target: String(i), weight: 1 })),
    };
    render(<PairEvidence graph={data} focus="a" members={[]} />);
    fireEvent.click(screen.getByText("Next"));
    expect(screen.getByText("Neighbor 5")).toBeVisible();
  });
});
