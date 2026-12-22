import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import "./atlasEvidence.css";

const count = (n) => Number(n).toLocaleString("en-US");
const share = (n, total) => ((100 * n) / total).toFixed(1) + "%";

export function IndexCoverage({ data }) {
  const { indexed_originals: indexed, available_originals: total, updated_at: last } = data;
  const hasCounts = total > 0 && indexed != null && indexed >= 0 && indexed <= total;
  const date = last && new Date(last);
  const fresh = date && Number.isFinite(date.getTime());
  if (!fresh && !hasCounts) return null;
  return (
    <section className="atlas-index" aria-label="Full-text indexing progress">
      {hasCounts && (
        <div>
          <strong>{share(indexed, total)}</strong>
          <div>
            <b>
              {count(indexed)} of {count(total)} available full texts indexed
            </b>
            <progress max={total} value={indexed} aria-label="Corpus indexed" />
            <small>
              Current papers since 2000 · Before filters · {count(total - indexed)} awaiting indexing
            </small>
          </div>
        </div>
      )}
      {fresh && (
        <div>
          <div>
            <small>Latest concept indexing · Korea time</small>
            <time dateTime={date.toISOString()}>
              {new Intl.DateTimeFormat("en-GB", {
                timeZone: "Asia/Seoul",
                day: "2-digit",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              }).format(date)}
            </time>
          </div>
        </div>
      )}
    </section>
  );
}

// Work only with the uncollapsed, paper-deduplicated concept graph.
// Community edges count unions and cannot answer pair-level questions.
export function directPairs(data, members, focus) {
  const nodes = new Map(data.nodes.map((node) => [node.id, node]));
  const scope = members.length ? new Set(members) : null;
  const pairs = [];
  let singles = 0;
  for (const { source, target, weight } of data.edges) {
    if (source === target || !(weight > 0)) continue;
    if (focus && source !== focus && target !== focus) continue;
    if (!focus && scope && (!scope.has(source) || !scope.has(target))) continue;
    const a = nodes.get(target === focus ? target : source);
    const b = nodes.get(target === focus ? source : target);
    if (!a || !b) continue;
    const n = Number(weight);
    if (n === 1) singles++;
    pairs.push({ a, b, n, overlap: n / (Number(a.document_count) + Number(b.document_count) - n) });
  }
  pairs.sort((a, b) => b.n - a.n || b.overlap - a.overlap || a.b.label.localeCompare(b.b.label));
  return { pairs, singles, label: nodes.get(focus)?.label };
}

export function PairEvidence({ graph, members, focus, peer, onPair }) {
  const { pairs, singles, label } = useMemo(
    () => directPairs(graph, members, focus),
    [graph, members, focus],
  );
  const [all, setAll] = useState(false);
  const [page, setPage] = useState(0);
  const repeated = pairs.length - singles;
  const total = all || !repeated ? pairs.length : repeated;
  const perPage = 5;
  const last = Math.max(0, Math.ceil(total / perPage) - 1);
  const current = Math.min(last, page);
  const offset = current * perPage;
  if (!pairs.length) return <p className="atlas-footnote">No direct concept pairs in this selection.</p>;
  return (
    <section className="atlas-pairs" aria-label="Direct concept pairs">
      <header>
        <div>
          <span className="atlas-eyebrow">SHARED FULL TEXTS</span>
          <h2>
            {label
              ? "Concepts linked to " + label
              : members.length
                ? "Pairs in this community"
                : "Concepts studied together"}
          </h2>
        </div>
        <div className="atlas-pair-toggle" aria-label="Pair frequency" role="group">
          <button
            type="button"
            disabled={!repeated}
            aria-pressed={!all && repeated > 0}
            onClick={() => {
              setAll(false);
              setPage(0);
            }}
          >
            2+ papers · {count(repeated)}
          </button>
          <button
            type="button"
            aria-pressed={all || !repeated}
            onClick={() => {
              setAll(true);
              setPage(0);
            }}
          >
            All · {count(pairs.length)}
          </button>
        </div>
      </header>
      <p>
        {count(singles)} of {count(pairs.length)} pairs occur in a single paper.{" "}
        {label ? "Includes links across communities. " : ""}Select a row to read the shared papers.
        Co-occurrence alone cannot establish an effect.
      </p>
      <div className="atlas-pair-head" aria-hidden="true">
        <span>{label ? "Related concept" : "Concept pair"}</span>
        <span>Shared papers</span>
        <span>{label ? "Of selected" : "Overlap"}</span>
      </div>
      {pairs.slice(offset, Math.min(total, offset + perPage)).map(({ a, b, n, overlap }) => (
        <button
          type="button"
          className="atlas-pair"
          key={a.id + "-" + b.id}
          onClick={() => onPair(a.id, b.id)}
          aria-pressed={peer === b.id}
        >
          <span>
            {!label && (
              <>
                {a.label} <i>×</i>{" "}
              </>
            )}
            {b.label}
          </span>
          <span>
            <span className="atlas-pair-bar">
              <i style={{ width: share(n, pairs[0].n) }} />
            </span>
            {count(n)}
          </span>
          <span>
            {label ? share(n, a.document_count) : share(overlap, 1)}
            <ChevronRight size={14} />
          </span>
        </button>
      ))}
      <footer>
        <span>
          {label
            ? "Share of the " +
              count(pairs[0].a.document_count) +
              " papers on " +
              label +
              " that also contain each concept."
            : "Overlap is the share of papers on either concept that mention both."}
        </span>
        {last > 0 && (
          <div>
            <button type="button" disabled={!current} onClick={() => setPage(current - 1)}>
              Previous
            </button>
            <span aria-live="polite">
              {count(offset + 1)}–{count(Math.min(total, offset + perPage))} of {count(total)}
            </span>
            <button type="button" disabled={current === last} onClick={() => setPage(current + 1)}>
              Next
            </button>
          </div>
        )}
      </footer>
    </section>
  );
}
