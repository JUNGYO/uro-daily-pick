import { useEffect, useMemo, useState } from "react";
import ConceptAtlas from "../components/ConceptAtlas";
import { termCommunityTree } from "../lib/conceptCommunities";
import { inScope, isTopic } from "../lib/termAtlas";

// Share a single projection across searches and selections. Only changes in
// the paper universe require a new partition.
export function useTermMap(atlas, filters, date) {
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(null);
  useEffect(() => {
    let worker,
      active = true;
    setFailed(null);
    setResult(null);
    const prepare = async () => {
      const papers = atlas.papers.filter((p) => inScope(p, filters));
      const index = atlas.vocabulary.map((t) => ({
        id: t.id,
        label: t.name,
        paper_ids: [],
        kind: "term",
        clinical: isTopic(t),
      }));
      for (const { pmid, ids } of papers) for (const i of ids) index[i].paper_ids.push(pmid);
      const nodes = index.filter((t) => t.paper_ids.length).sort((a, b) => a.id.localeCompare(b.id));
      const positions = new Map(nodes.map((n, i) => [n.id, i]));
      const lookup = index.map((n) => positions.get(n.id));
      for (const n of nodes) n.document_count = n.paper_ids.length;
      const rows = papers.map((p) => p.ids.map((i) => lookup[i]));
      const complete = (hierarchy) => {
        if (!active) return;
        worker?.terminate();
        const tree = termCommunityTree(
          {
            termIndex: true,
            nodes,
            filters,
            updated_at: date,
            matched_documents: papers.filter((p) => p.ids.length).length,
            indexed_documents: atlas.papers.length,
          },
          hierarchy,
        );
        setResult({
          filters,
          atlas,
          tree,
          withResults: new Set(papers.filter((p) => p.resultCount > 0).map((p) => p.pmid)),
        });
      };
      if (nodes.length <= 80) return complete(nodes.map((_, i) => i));
      if (typeof Worker !== "undefined" && import.meta.url) {
        worker = new Worker(new URL("../lib/termProjection.worker.js", import.meta.url), { type: "module" });
        worker.onmessage = (e) => complete(e.data);
        worker.onerror = () => {
          if (active) setFailed(filters);
        };
        worker.postMessage({ rows, size: nodes.length });
      } else {
        const { termHierarchy } = await import("../lib/termProjection");
        if (active) complete(termHierarchy(rows, nodes.length));
      }
    };
    prepare().catch(() => {
      if (active) setFailed(filters);
    });
    return () => {
      active = false;
      worker?.terminate();
    };
  }, [atlas, filters, date, retry]);
  return {
    tree: result?.filters === filters && result.atlas === atlas ? result.tree : null,
    withResults: result?.withResults,
    failed: failed === filters,
    retry: () => setRetry((n) => n + 1),
  };
}

export function MapPanel({ map, path, focus, peer, choose, select, atlas, change, scope }) {
  const [minimum, setMinimum] = useState(1);
  const { tree } = map;
  const data = useMemo(() => {
    if (!tree) return null;
    const view = tree.view(path, { selected: focus?.id, peer: peer?.id, minimum });
    // Never include membership arrays in a downloaded map.
    return {
      ...view,
      nodes: view.nodes.map(({ paper_ids, ...node }) => ({
        ...node,
        withResults: paper_ids.reduce((n, id) => n + Number(map.withResults.has(id)), 0),
      })),
      selected_documents: scope.matched.length,
    };
  }, [tree, path, focus, peer, minimum, scope, map.withResults]);
  const drill = (group) => change({ group, term: null, pair: null });
  if (!tree)
    return (
      <section className="tm-graph tm-graph-load">
        {map.failed ? (
          <button onClick={map.retry}>Map unavailable · Retry</button>
        ) : (
          <span role="status">Mapping shared papers…</span>
        )}
      </section>
    );
  const trail = tree.breadcrumbs(path);
  const crumbs = [
    { label: "All terms", onClick: () => drill(null) },
    ...trail.map((b) => ({ label: b.label, onClick: () => drill(b.cluster) })),
  ];
  return (
    <section className="tm-graph" aria-label="Term communities">
      {data.nodes.length ? (
        <ConceptAtlas
          data={data}
          selected={focus?.id}
          peer={peer?.id}
          onSelectConcept={(id) => choose(atlas.byId.get(id))}
          onSelectEdge={(a, b) => select(atlas.byId.get(a), atlas.byId.get(b))}
          onDrill={(node) => drill(node.drill.cluster)}
          breadcrumbs={path || focus ? crumbs : []}
          onReset={() => drill(null)}
          minimum={minimum}
          setMinimum={setMinimum}
        />
      ) : (
        <div className="tm-none">No terms in this selection.</div>
      )}
    </section>
  );
}
