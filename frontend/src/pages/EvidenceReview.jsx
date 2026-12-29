import { reviewLeads } from "../lib/evidenceReview";
import { useMemo, useState } from "react";
import { Scale, ArrowRight, Search } from "lucide-react";
import { outcomeProfiles, gapTopics, levels, reviewSelection } from "../lib/evidenceReview";
import "./evidenceReview.css";

const fmt = (n) => n.toLocaleString("en-US");
const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "—");
const tabs = [
  ["conflicts", "Conflicts"],
  ["levels", "Evidence level"],
  ["gaps", "Research gaps"],
];

function Conflicts({ review, inspect }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(4);
  const { comparisons, counts, issues, allResults } = review;
  const leads = useMemo(() => reviewLeads(review), [review]);
  const [showAll, more] = useState(false);
  const hard = comparisons.filter((c) => c.level === 2).length;
  const mixed = comparisons.filter((c) => c.level === 1).length;
  const show = (examples) =>
    inspect(
      examples.map((r) => r.pmid),
      Object.fromEntries(examples.map((r) => [r.pmid, r.id])),
    );
  const labels = ["No opposite directions", "Mixed estimates", "Opposing intervals"];
  const candidates = allResults.filter((r) =>
    [r.outcome, r.comparison, r.measure, r.pmid].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div className="er-grid">
        <div>
          <h3>
            {!comparisons.length
              ? "No comparable study groups"
              : hard
                ? fmt(hard) + " groups with opposing intervals"
                : mixed
                  ? fmt(mixed) + " groups with mixed estimates"
                  : "No opposing directions in matched groups"}
          </h3>
          <p>
            Match outcome, population, comparison, time point, measure, units, adjustment and confidence level
            across different papers. Check for shared participants.
          </p>
          <div className="er-scale">
            {[
              [allResults.length, "Estimates"],
              [counts.complete, "Complete context & CI"],
              [comparisons.length, "Matched groups"],
            ].map(([n, l]) => (
              <div key={l}>
                <b>{fmt(n)}</b>
                {l}
              </div>
            ))}
          </div>
        </div>
        <div className="er-inset">
          <h4>Why estimates stay separate</h4>
          {["Incomplete context", "No usable interval", "Other measure"].map((k) => (
            <div className="er-metric" key={k}>
              <span>{k}</span>
              <b>{fmt(issues.get(k) || 0)}</b>
            </div>
          ))}
          <p>Each estimate counts once. A lack of matches leaves consistency unknown.</p>
        </div>
      </div>
      {comparisons.length > 0 && (
        <div className="er-matches">
          {comparisons.map(({ level, examples, rows, ref }, i) => (
            <div className="er-pair" key={i}>
              <div>
                <strong>
                  {examples[0].outcome} · {examples[0].measure}
                </strong>
                <p>
                  {examples[0].population} · {examples[0].comparison} · {examples[0].timepoint} ·{" "}
                  {examples[0].adjustment}
                </p>
                <b data-alert={level === 2}>
                  {labels[level]} · {rows.length} papers
                </b>
                <p>
                  {level === 2
                    ? "Intervals lie on opposite sides of " +
                      ref +
                      ". Check reference groups and methods before drawing conclusions."
                    : level === 1
                      ? "At least one interval includes " + ref + ". The direction is uncertain."
                      : "Matching direction alone cannot establish agreement."}
                </p>
              </div>
              <div>
                {examples.map((r) => (
                  <div className="er-metric" key={r.pmid}>
                    <span>PMID {r.pmid}</span>
                    <b>
                      {r.estimate} ({r.ci_low}–{r.ci_high})
                    </b>
                  </div>
                ))}
                <button className="tm-link" onClick={() => show(examples)}>
                  Inspect {examples.length} reports <ArrowRight size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {leads.length > 0 && (
        <div className="er-leads">
          <h3>Check the source reports · {fmt(leads.length)} topics</h3>
          <p>
            These papers share an outcome label and measure. Read the original comparisons before interpreting
            differences. Bars show the share of papers with each detail extracted.
          </p>
          <div className="er-lead-heading">
            <span>Outcome · measure</span>
            <span>Comparison</span>
            <span>Population</span>
            <span>Timing</span>
            <span>Adjustment</span>
            <span>Open reports</span>
          </div>
          {leads.slice(0, showAll ? leads.length : 4).map((g) => (
            <button key={g.key} className="er-lead" onClick={() => show(g.examples)}>
              <span>
                <strong>
                  {g.outcome} · {g.measure}
                </strong>
                <small>{fmt(g.papers.size)} papers</small>
              </span>
              {g.coverage.map((c) => (
                <span
                  key={c.label}
                  aria-label={c.label + " recorded in " + c.count + " of " + g.papers.size + " papers"}
                >
                  <small>{c.label}</small>
                  <i>
                    <i style={{ width: pct(c.count, g.papers.size) }} />
                  </i>
                  {c.count} / {g.papers.size}
                </span>
              ))}
              <span>
                Inspect {g.examples.length}
                <ArrowRight size={14} />
              </span>
            </button>
          ))}
          {leads.length > 4 && (
            <button className="tm-link" onClick={() => more(!showAll)}>
              {showAll ? "Show fewer" : "All " + leads.length + " topics"}
            </button>
          )}
          <p>
            Opens up to four reports with the most context. These groups are excluded from conflict counts.
          </p>
        </div>
      )}
      {allResults.length > 0 && (
        <details className="er-details">
          <summary>Review individual estimates · {fmt(allResults.length)}</summary>
          <label>
            <Search size={15} />
            <input
              type="search"
              aria-label="Find an estimate"
              placeholder="Outcome, measure, comparison or PMID"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(4);
              }}
            />
          </label>
          {candidates.slice(0, limit).map((r, i) => (
            <button className="er-item" key={i} onClick={() => show([r])}>
              <span>
                <strong>
                  {r.outcome || "Outcome unavailable"} · {r.measure} {r.estimate}
                </strong>
                <small>
                  PMID {r.pmid} · {r.year} · {r.reason}
                </small>
              </span>
              <ArrowRight size={15} />
            </button>
          ))}
          {!candidates.length && <p>No results match this search.</p>}
          {limit < candidates.length && (
            <button className="tm-link" onClick={() => setLimit(limit + 10)}>
              Show more
            </button>
          )}
        </details>
      )}
    </>
  );
}

function Profile({ review, inspect }) {
  const profiles = useMemo(() => outcomeProfiles(review), [review]);
  const [choice, choose] = useState("");
  const p = profiles.find((g) => g.key === choice) || profiles[0];
  if (!p) return null;
  const designs = [...p.papers.values()];
  const examples = [...new Map(p.rows.map((r) => [r.pmid, r])).values()].slice(0, 4);
  const trial = designs.filter((d) => d === "trial").length,
    synthesis = designs.filter((d) => d === "synthesis").length;
  return (
    <div className="er-profile">
      <h3>Outcome assessment</h3>
      <p>
        Choose a reading list by outcome and measure. Only exact context matches enter the consistency check.
      </p>
      <select aria-label="Outcome and measure" value={p.key} onChange={(e) => choose(e.target.value)}>
        {profiles.map((g) => (
          <option key={g.key} value={g.key}>
            {g.outcome} · {g.measure} ({fmt(g.papers.size)})
          </option>
        ))}
      </select>
      <div className="er-grid">
        <div>
          <h4>
            {p.outcome} · {p.measure}
          </h4>
          <div className="er-metric">
            <span>Distinct papers</span>
            <b>{fmt(p.papers.size)}</b>
          </div>
          <div className="er-metric">
            <span>Randomized trials / syntheses</span>
            <b>
              {trial} / {synthesis}
            </b>
          </div>
          <div className="er-metric">
            <span>Estimates with intervals</span>
            <b>
              {p.intervals} / {p.rows.length}
            </b>
          </div>
          <div className="er-metric">
            <span>Matched groups</span>
            <b>{fmt(p.matched)}</b>
          </div>
        </div>
        <div className="er-inset">
          <h4>What needs review</h4>
          <p>
            {!p.matched
              ? "Consistency is unknown. Check the populations, comparators and timing in the reports."
              : p.signals
                ? "Directions differ. Check shared cohorts, reference groups and bias."
                : "No opposing directions found. Assess heterogeneity and risk of bias."}{" "}
            {!p.intervals
              ? "Precision is unknown."
              : p.intervals < p.rows.length
                ? "Some estimates lack usable intervals."
                : "Compare intervals with the clinically important threshold."}
          </p>
          <button
            className="tm-link"
            onClick={() =>
              inspect(
                examples.map((r) => r.pmid),
                Object.fromEntries(examples.map((r) => [r.pmid, r.id])),
              )
            }
          >
            {p.papers.size > 4
              ? "Inspect first 4 papers"
              : p.papers.size === 1
                ? "Inspect paper"
                : "Inspect papers"}{" "}
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
function Levels({ review, open, inspect }) {
  const { samples, counts, comparisons } = review;
  const n = [...samples.values()].reduce((total, list) => total + list.length, 0);
  const rct = samples.get("trial").length;
  const synth = samples.get("synthesis").length;
  const ambiguous = comparisons.filter((c) => c.level > 0).length;
  return (
    <>
      <div className="er-grid">
        <div>
          <h3>
            {rct
              ? "Randomized evidence available"
              : synth
                ? "Evidence synthesis available"
                : "Trial evidence unconfirmed"}
          </h3>
          <p>
            Publication types for {fmt(n)} AI-indexed papers. Reviews take precedence over trial tags. Select
            a row to check the reports.
          </p>
          <div className="er-designs">
            {levels.map(([key, label]) => {
              const rows = samples.get(key);
              if (!rows.length && !["trial", "synthesis"].includes(key)) return null;
              return (
                <button key={key} disabled={!rows.length} onClick={() => open(label, rows)}>
                  <span>{label}</span>
                  <i>
                    <i style={{ width: pct(rows.length, n) }} />
                  </i>
                  <b>{fmt(rows.length)}</b>
                  <ArrowRight size={13} />
                </button>
              );
            })}
          </div>
        </div>
        <div className="er-inset">
          <h4>Certainty by outcome</h4>
          <strong>
            {ambiguous
              ? "Review inconsistent directions"
              : comparisons.length
                ? "Matched estimates available"
                : "Insufficient comparable evidence"}
          </strong>
          <p>
            Study design alone cannot establish certainty. Assess bias, consistency, relevance, precision and
            publication bias for each outcome.
          </p>
          {[
            ["Sample size recorded", counts.size],
            ["Follow-up recorded", counts.follow],
            ["Limitations recorded", counts.limitations],
          ].map(([l, c]) => (
            <div className="er-metric" key={l}>
              <span>{l}</span>
              <b>{fmt(c)}</b>
            </div>
          ))}
          <a
            className="tm-link"
            href="https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-14"
            target="_blank"
            rel="noreferrer"
          >
            GRADE guidance ↗
          </a>
        </div>
      </div>
      <Profile {...{ review, inspect }} />
    </>
  );
}

function Gaps({ scope, peer, type, open, hasAI }) {
  const [mode, setMode] = useState(type ? "ai" : "trial");
  const [count, setCount] = useState(5);
  const top = useMemo(() => gapTopics(scope, peer), [scope, peer]);
  const field = mode === "ai" ? "indexed" : "trial";
  const rows = top.filter((r) => r[field] < r.n).sort((a, b) => a[field] / a.n - b[field] / b.n || b.n - a.n);
  return (
    <>
      <div className="er-title">
        <h3>{mode === "trial" ? "Where are trials or syntheses sparse?" : "Which topics need AI review?"}</h3>
        <div className="tl-switch">
          <button
            disabled={!!type}
            aria-pressed={mode === "trial"}
            onClick={() => {
              setMode("trial");
              setCount(5);
            }}
          >
            Study design
          </button>
          <button
            disabled={!hasAI}
            aria-pressed={mode === "ai"}
            onClick={() => {
              setMode("ai");
              setCount(5);
            }}
          >
            AI coverage
          </button>
        </div>
      </div>
      <p>
        {type ? "Clear the design filter to review study gaps. " : ""}Lowest coverage among the 50 most
        frequent clinical topics with at least 3 papers.{" "}
        {mode === "trial"
          ? "Counts use RCT and meta-analysis labels. Gaps reflect this collection only."
          : "Unprocessed papers need indexing. They may contain relevant findings."}
      </p>
      {rows.length > 0 ? (
        <div className="er-gap">
          <div>
            <span>Topic</span>
            <span>{mode === "trial" ? "RCT / meta-analysis" : "AI indexed"}</span>
            <span>Share</span>
            <span>Review</span>
          </div>
          {rows.slice(0, count).map((r) => (
            <button
              key={r.t.id}
              onClick={() => {
                const selected = scope.matched.filter(
                  (p) => p.ids.includes(r.t.i) && (mode === "trial" || !p.ai),
                );
                open((mode === "trial" ? "All with " : "Outside AI · ") + r.t.name, selected);
              }}
            >
              <strong>{r.t.name}</strong>
              <span>
                <i>
                  <i style={{ width: pct(r[field], r.n) }} />
                </i>
                {fmt(r[field])} / {fmt(r.n)}
              </span>
              <b>{pct(r[field], r.n)}</b>
              <span>
                {mode === "trial" ? "Papers" : fmt(r.n - r.indexed)} <ArrowRight size={13} />
              </span>
            </button>
          ))}
          {rows.length > count && (
            <button className="tm-link" onClick={() => setCount(count + 5)}>
              Show more topics
            </button>
          )}
        </div>
      ) : (
        <p>No gaps found within these criteria. Try a wider selection.</p>
      )}
    </>
  );
}

export function EvidenceReview({ scope, peer, type, byId, resource, hasAI, open, inspect }) {
  const [tab, setTab] = useState("conflicts");
  const review = useMemo(() => (byId ? reviewSelection(scope, byId) : null), [scope, byId]);
  const available = hasAI && review && !resource.refreshError;
  return (
    <section className="tm-card er" aria-label="Evidence review">
      <div className="er-title">
        <h2>
          <Scale size={19} />
          Evidence review
        </h2>
        <div className="tl-switch">
          {tabs.map(([v, l]) => (
            <button key={v} aria-pressed={tab === v} onClick={() => setTab(v)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {tab === "gaps" && (!type || hasAI) ? (
        <Gaps {...{ scope, peer, type, open, hasAI }} />
      ) : !hasAI ? (
        <p>AI index unavailable. Retry the index to assess this selection.</p>
      ) : resource.error || resource.refreshError ? (
        <p role="alert">
          Review unavailable.{" "}
          <button className="tm-link" onClick={resource.reload}>
            Retry
          </button>
        </p>
      ) : !available ? (
        <p role="status">Checking study records…</p>
      ) : !scope.indexed.length ? (
        <p>No AI-indexed studies in this selection. Review the original papers or widen the filters.</p>
      ) : (
        <>
          {review.missing.length > 0 && (
            <p role="status">{fmt(review.missing.length)} updated records excluded until the next refresh.</p>
          )}
          {review.samples.get("flagged").length > 0 && (
            <p>Records with integrity alerts are excluded from result comparisons.</p>
          )}
          {tab === "levels" ? (
            <Levels {...{ review, open, inspect }} />
          ) : (
            <Conflicts {...{ review, inspect }} />
          )}
        </>
      )}
    </section>
  );
}
