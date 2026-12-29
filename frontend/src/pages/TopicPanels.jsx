import { useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  Layers3,
  TrendingUp,
  Grid3X3,
  Network,
} from "lucide-react";
import { distinctiveTopics, landscape, yearlyShares } from "../lib/termAtlas";

const num = (n) => n.toLocaleString("en-US");
const percent = (n) => (n > 0 && n < 0.1 ? "<0.1%" : n.toFixed(1) + "%");
const colors = ["#f0f5f7", "#d9f0ea", "#afe1d6", "#78ccbc", "#41ad9e", "#197c74", "#075853"];
const range = (a, b) => (a === b ? String(a) : a + "–" + String(b).slice(-2));
function Sparkline({ values, falling }) {
  const max = Math.max(...values, 0.01);
  const line = values.map((v, i) => [(i * 94) / (values.length - 1) + 3, 32 - (v * 28) / max]);
  return (
    <svg
      className="tl-spark"
      viewBox="0 0 100 36"
      aria-hidden="true"
      style={{ color: falling ? "#a74d24" : "#08796b" }}
    >
      <path d={"M3 35 L" + line.join(" L") + " L97 35 Z"} fill="currentColor" opacity=".09" />
      <polyline
        points={line.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {line.map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r={i === line.length - 1 ? 3 : 1.8} fill="currentColor" />
      ))}
    </svg>
  );
}
export function Movers({ scope, trend, openTopic, clinical }) {
  const [fall, setFall] = useState(false);
  const series = useMemo(() => yearlyShares(scope, trend), [scope, trend]);
  const rows = series.filter((r) => r.delta < 0 === fall);
  return (
    <section className="tm-card tl-movers" aria-label="Topic trends">
      <div className="tm-heading">
        <h2>
          <TrendingUp size={18} />
          Topic shifts
        </h2>
        <div className="tl-switch">
          <button aria-pressed={!fall} onClick={() => setFall(false)}>
            Rising
          </button>
          <button aria-pressed={fall} onClick={() => setFall(true)}>
            Falling
          </button>
        </div>
      </div>
      {!trend ? (
        <p className="tl-empty">
          Choose a range with papers in each of the last two to six completed years to compare topic shares.
        </p>
      ) : (
        <>
          <p>
            {trend.earlier} → {trend.later} · {num(trend.n[0])} → {num(trend.n[1])} papers
          </p>
          <div className="tl-lines">
            {rows.map(({ t, prev, now, delta, values }) => {
              const detail = values.map((value, i) => trend.start + i + " · " + percent(value)).join(" / ");
              return (
                <button key={t.id} onClick={() => openTopic(t)} title={detail}>
                  <span>
                    <strong>{t.name}</strong>
                    <small>
                      {percent((100 * prev) / trend.n[0])} → {percent((100 * now) / trend.n[1])} · {num(prev)}{" "}
                      → {num(now)}
                    </small>
                  </span>
                  <Sparkline values={values} falling={fall} />
                  <b className={fall ? "tl-down" : ""}>
                    {fall ? <ArrowDownRight size={15} /> : <ArrowUpRight size={15} />}
                    {Math.abs(delta).toFixed(Math.abs(delta) < 1 ? 2 : 1)} pp
                  </b>
                </button>
              );
            })}
            {!rows.length && (
              <p className="tl-empty">
                No {clinical ? "highlighted " : ""}topics meet the threshold in this direction.
              </p>
            )}
          </div>
          <small>
            Change in share of selected papers, in percentage points. Each line shows its own annual range. At
            least 3 papers in the {fall ? "earlier" : "later"} period.
          </small>
        </>
      )}
    </section>
  );
}

function PeriodBars({ rows, trend, scope, openTopic }) {
  const denominator = trend?.n || [scope.matched.length];
  const data = rows.map(({ n, t, other }) => {
    const counts = other !== undefined ? [other, n] : trend ? trend.counts.map((bucket) => bucket[t.i]) : [n];
    const shares = counts.map((v, i) => (100 * v) / denominator[i]);
    return { n, t, counts, shares, delta: shares[1] - shares[0] };
  });
  const max = Math.max(1, ...data.flatMap((r) => r.shares));
  return (
    <div className="tl-bars">
      <div className="tl-periods">
        {(trend ? [trend.earlier, trend.later] : ["Selected years"]).map((period, i) => (
          <span key={period}>
            <i className={i === 0 && trend ? "tl-past" : ""} />
            {period} · {num(denominator[i])} papers
          </span>
        ))}
      </div>
      {data.map(({ t, counts, shares, delta }) => (
        <button key={t.id} className="tl-name tl-bar-row" onClick={() => openTopic(t)}>
          <span className="tl-bar-label">{t.name}</span>
          <span className="tl-tracks">
            {shares.map((value, i) => (
              <span className="tl-track" key={i}>
                <span className="tl-rail">
                  <i
                    className={i === 0 && trend ? "tl-past" : ""}
                    style={{ width: (100 * value) / max + "%" }}
                  />
                </span>
                <span className="tl-percent">{percent(value)}</span>
                <span className="tl-count">{num(counts[i])}</span>
              </span>
            ))}
          </span>
          {trend && (
            <span className={"tl-delta " + (delta < 0 ? "tl-down" : "")}>
              {Math.abs(delta) < 0.005
                ? "0"
                : (delta > 0 ? "+" : "−") + Math.abs(delta).toFixed(Math.abs(delta) < 1 ? 2 : 1)}{" "}
              pp
            </span>
          )}
        </button>
      ))}
      <small>
        {trend && !trend.counts
          ? "Share · paper count · difference in percentage points"
          : trend
            ? "Share of papers · paper count · change in percentage points"
            : "Share of selected papers · paper count"}
      </small>
    </div>
  );
}
export function TopicPanel({
  trend,
  scope,
  filters,
  peer,
  focus,
  clinical,
  setClinical,
  openTopic,
  change,
  network,
  onNetwork,
}) {
  const [page, setPage] = useState(0);
  const [chart, setChart] = useState("periods");
  const heat = chart === "heat";
  const compare = chart === "specific";
  function switchChart(name) {
    setChart(name);
    setPage(0);
    setHover(null);
  }
  const [hover, setHover] = useState(null);
  const { rows, periods, current, pages, total, comparison } = useMemo(
    () =>
      compare
        ? distinctiveTopics(scope, peer, clinical, page)
        : landscape(scope, filters, peer, clinical, page),
    [scope, filters, peer, clinical, page, compare],
  );
  const max = heat && Math.max(0, ...rows.flatMap((r) => r.counts.map((v, i) => v / (periods[i].n || 1))));
  const desc = peer
    ? "Select a row to see papers with all three terms."
    : focus
      ? "Select a row to explore a pair."
      : "Select a row to explore a topic.";
  return (
    <section className="tm-card tl-landscape" aria-label="Topic landscape">
      <div className="tm-heading">
        <h2>
          <Grid3X3 size={18} />
          {focus ? "Related topics" : "Most studied topics"}
        </h2>
        <div className="tl-switch" aria-label="Topic scope" role="group">
          <button
            aria-pressed={clinical}
            onClick={() => {
              setPage(0);
              setHover(null);
              setClinical(true);
            }}
          >
            Clinical
          </button>
          <button
            aria-pressed={!clinical}
            onClick={() => {
              setPage(0);
              setHover(null);
              setClinical(false);
            }}
          >
            All terms
          </button>
        </div>
      </div>
      <div className="tl-chart-tabs">
        <button aria-pressed={chart === "periods"} onClick={() => switchChart("periods")}>
          {trend ? "Compare periods" : "Paper share"}
        </button>
        {focus && (
          <button aria-pressed={compare} onClick={() => switchChart("specific")}>
            More common here
          </button>
        )}
        <button aria-pressed={heat} onClick={() => switchChart("heat")}>
          Heatmap
        </button>
      </div>
      {heat && <p>Share of papers in each period · {num(scope.matched.length)} papers in selection</p>}
      {compare && <p>Terms with the largest share differences · at least 3 matching papers</p>}
      {rows.length && !heat ? (
        <PeriodBars {...{ rows, scope, openTopic }} trend={comparison || trend} />
      ) : rows.length ? (
        <div className="tl-matrix" style={{ "--cols": periods.length }}>
          <span className="tl-col">Topic · papers</span>
          {periods.map((b) => (
            <span key={b.from} className="tl-col" title={num(b.n) + " indexed papers"}>
              {range(b.from, b.to)}
            </span>
          ))}
          {rows.map(({ t, counts, n }) => (
            <div className="tl-row" key={t.id}>
              <button className="tl-name" onClick={() => openTopic(t)} title={t.name}>
                <span>{t.name}</span>
                <b>{num(n)}</b>
              </button>
              {counts.map((v, i) => {
                const b = periods[i],
                  pct = v / (b.n || 1);
                const color = v === 0 ? 0 : Math.min(6, Math.ceil((6 * pct) / max));
                const detail =
                  range(b.from, b.to) +
                  " · " +
                  t.name +
                  " · " +
                  num(v) +
                  " of " +
                  num(b.n) +
                  " papers" +
                  (b.n ? " (" + percent(100 * pct) + ")" : "");
                return (
                  <button
                    key={b.from}
                    className="tl-cell"
                    disabled={!b.n}
                    title={detail}
                    aria-label={detail + " · Filter to this period"}
                    onMouseEnter={() => setHover(detail)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => setHover(detail)}
                    onBlur={() => setHover(null)}
                    onClick={() => change({ since: b.from, until: b.to })}
                    style={{ background: colors[color], color: color >= 5 ? "white" : "#143748" }}
                  >
                    {b.n ? percent(100 * pct) : "–"}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <p className="tl-empty">
          {compare
            ? !comparison.n.every(Boolean)
              ? "Two nonempty groups are needed. Widen the filters."
              : "No topic meets the three-paper and higher-share criteria."
            : clinical
              ? "No additional clinical topics. Switch to All terms to include other concepts."
              : "No other topics in these papers."}
        </p>
      )}
      <div className="tl-under">
        {heat && (
          <span className="tl-legend">
            0%{" "}
            {colors.map((color) => (
              <i style={{ background: color }} key={color} />
            ))}{" "}
            {rows.length ? percent(max * 100) : "—"}
          </span>
        )}
        <span>{num(total)} topics</span>
        {pages > 1 && (
          <div className="tm-pages">
            <button aria-label="Previous topics" disabled={!current} onClick={() => setPage(current - 1)}>
              <ChevronLeft size={15} />
            </button>
            {current + 1} / {num(pages)}
            <button
              aria-label="Next topics"
              disabled={current + 1 === pages}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
      <small>{hover || desc + (heat ? " Select a cell to filter the period." : "")}</small>
      <div className="tl-action">
        <button className="tm-link" onClick={onNetwork} aria-expanded={network}>
          <Network size={15} />
          {network ? "Hide network" : "Explore full network"}
        </button>
        <details>
          <summary>About these topics</summary>
          <p>
            More common here compares the selection with other papers under the same year and design filters.
            For pairs, the reference group has the first term without the second. Differences in mentions
            cannot establish treatment effects. Other views rank by distinct papers across the selection.
            Compare periods uses up to six completed calendar years. Clinical highlights MeSH diseases, drugs,
            biomarkers and procedures, excluding common methods and broad descriptors. All terms includes
            unmatched AI labels. Shares use all papers in each labeled group. Topics overlap. A dash means no
            papers. Colors scale to the highest share on this page. Recent years may be incomplete.
          </p>
        </details>
      </div>
    </section>
  );
}

export function Coverage({ scope, type, change, hasAI, designName, showResults }) {
  const [expanded, setExpanded] = useState(false);
  const results = new Map(),
    details = new Map();
  for (const p of scope.detailed) details.set(p.design, 1 + (details.get(p.design) || 0));
  for (const p of scope.results) results.set(p.design, 1 + (results.get(p.design) || 0));
  const designs = scope.designs;
  return (
    <section className="tm-card tl-coverage" aria-label="Study mix">
      <div className="tm-heading">
        <h2>
          <Layers3 size={18} />
          Evidence coverage
        </h2>
        {type ? (
          <button className="tm-link" onClick={() => change({ study: null })}>
            All designs
          </button>
        ) : (
          <span>{num(scope.matched.length)} papers</span>
        )}
      </div>
      <p>
        {hasAI
          ? "Extraction coverage by study label. A missing result does not imply a lack of evidence."
          : "Study labels only. AI coverage is unavailable."}
      </p>
      <div className="tl-cols">
        <span>Study label</span>
        <span>Papers</span>
        <span>Details</span>
        <span>Results</span>
      </div>
      <div className="tm-mix">
        {designs.slice(0, expanded ? undefined : 6).map(([k, n]) => (
          <button key={k} aria-pressed={type === k} onClick={() => change({ study: type === k ? null : k })}>
            <span>{designName(k)}</span>
            <b>{num(n)}</b>
            <b>{hasAI ? num(details.get(k) || 0) : "—"}</b>
            <b>{hasAI ? num(results.get(k) || 0) : "—"}</b>
            <i>
              <span style={{ width: (100 * n) / scope.matched.length + "%" }} />
            </i>
          </button>
        ))}
      </div>
      {!designs.length && <p>No studies in this selection.</p>}
      <div className="tl-action">
        {designs.length > 6 && (
          <button className="tm-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show fewer" : "All " + designs.length + " labels"}
          </button>
        )}
        {hasAI && scope.results.length > 0 && (
          <button className="tm-link" onClick={showResults}>
            Inspect {num(scope.results.length)} papers with results →
          </button>
        )}
      </div>
    </section>
  );
}
