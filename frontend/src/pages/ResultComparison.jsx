import { useState } from "react";
import { Link } from "react-router-dom";
import { X, Columns2 } from "lucide-react";
import { SourceLink } from "../components/KnowledgeEvidence";
import { rpc } from "../lib/workspace";
import { useRefreshingResource } from "../lib/useRefreshingResource";

const norm = (s) =>
  String(s ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const ratioMeasures = ["hr", "rr", "or", "hazard ratio", "risk ratio", "odds ratio"];
// A shared axis is only offered for like-labelled ratio estimates. Keep
// missing, adjusted, differently timed or incomparable outcomes separate.
export function ratioAxis(results) {
  if (results.length < 2 || !results.every(Boolean)) return null;
  const keys = ["measure", "comparison", "population", "outcome", "timepoint", "ci_level", "adjustment"];
  const ref = results[0];
  if (
    !ratioMeasures.includes(norm(ref.measure)) ||
    !["adjusted", "unadjusted"].includes(norm(ref.adjustment)) ||
    !keys.every(
      (key) =>
        !["", "unknown", "unspecified", "not reported", "not extracted", "na", "n/a"].includes(
          norm(ref[key]).replaceAll("_", " "),
        ) && results.every((r) => norm(r[key]) === norm(ref[key])),
    )
  )
    return null;
  if (
    !results.every(
      (r) =>
        norm(r.unit) === norm(ref.unit) &&
        +r.ci_level > 0 &&
        +r.ci_level < 100 &&
        [+r.ci_low, +r.estimate, +r.ci_high].every((n) => Number.isFinite(n) && n > 0) &&
        +r.ci_low <= +r.estimate &&
        +r.estimate <= +r.ci_high,
    )
  )
    return null;
  const bound = Math.max(0.1, ...results.flatMap((r) => [-Math.log(+r.ci_low), Math.log(+r.ci_high)]));
  return (v) => 50 + (45 * Math.log(+v)) / bound;
}

export function directionNote(results) {
  if (!ratioAxis(results)) return null;
  const low = results.some((r) => +r.estimate < 1);
  const high = results.some((r) => +r.estimate > 1);
  if (!(low && high)) return null;
  return results.some((r) => +r.ci_high < 1) && results.some((r) => +r.ci_low > 1)
    ? "Intervals fall on opposite sides of 1. Check reference groups and populations before interpreting this difference."
    : "Estimates point in different directions. At least one interval includes 1. This alone does not show conflicting evidence.";
}
export function Comparison({ ids, toggle, clear, first, chooseFirst, initialOutcomes }) {
  return (
    <section className="tl-compare" aria-label="Compare results">
      <div className="tm-heading">
        <h3>
          <Columns2 size={17} />
          Compare results {ids.length ? " · " + ids.length + " / 4" : ""}
        </h3>
        {ids.length ? (
          <button className="tm-link" onClick={clear}>
            Clear selection
          </button>
        ) : (
          <button
            className="tm-link"
            onClick={() => {
              chooseFirst(first);
            }}
          >
            {first.length === 1 ? "Inspect result" : "Compare first " + first.length} →
          </button>
        )}
      </div>
      <p>
        Select up to four papers across pages. Results may concern different outcomes. Check the study context
        before interpreting differences.
      </p>
      {ids.length > 0 && (
        <Records
          key={JSON.stringify([ids, initialOutcomes])}
          ids={ids}
          toggle={toggle}
          initialOutcomes={initialOutcomes}
        />
      )}
    </section>
  );
}
function Records({ ids, toggle, initialOutcomes }) {
  const [choices, setChoices] = useState(initialOutcomes || {});
  const records = useRefreshingResource(
    async () =>
      Promise.all(
        ids.map(async (id) => {
          try {
            const data = await rpc("knowledge_paper", { p_pmid: id });
            if (String(data?.pmid) !== id || !data.science?.results?.length) return null;
            return data;
          } catch {
            return null;
          }
        }),
      ),
    [ids.join(",")],
    300000,
  );
  if (!records.data) return <p role="status">Loading study results…</p>;
  const results = records.data.map((d, i) =>
    choices[ids[i]] ? d?.science.results.find((r) => r.id === choices[ids[i]]) : d?.science.results[0],
  );
  const axis = ratioAxis(results);
  return (
    <>
      <div className="tl-studies" style={{ "--studies": ids.length }}>
        {records.data.map((d, i) => {
          const id = ids[i],
            result = results[i];
          return (
            <article key={id}>
              <header>
                <Link to={"/papers/" + id}>PMID {id}</Link>
                <button aria-label={"Remove " + id} onClick={() => toggle(id)}>
                  <X size={15} />
                </button>
              </header>
              {!d || !result ? (
                <p>
                  Result unavailable.{" "}
                  <button className="tm-link" onClick={records.reload}>
                    Retry
                  </button>
                </p>
              ) : (
                <>
                  <h4>{d.title}</h4>
                  {d.science.results.length > 1 && (
                    <select
                      aria-label={"Outcome for " + id}
                      value={result.id}
                      onChange={(e) => setChoices({ ...choices, [id]: e.target.value })}
                    >
                      {d.science.results.map((r, j) => (
                        <option key={r.id} value={r.id}>
                          {j + 1} · {r.outcome || r.measure} · {r.estimate}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="tl-estimate">
                    <strong>{result.outcome || "Outcome unavailable"}</strong>
                    <b>
                      {result.measure} {result.estimate} {result.unit}
                    </b>
                    {result.origin && (
                      <small>
                        {result.origin === "results_table" ? "Results table" : "Results passage"} · Machine
                        extracted
                      </small>
                    )}
                    {result.ci_low != null && result.ci_high != null && (
                      <span>
                        {result.ci_level != null ? result.ci_level + "% " : ""}CI {result.ci_low}–
                        {result.ci_high}
                      </span>
                    )}
                    {result.p_value && <span>p {result.p_value}</span>}
                  </div>
                  <dl>
                    {[
                      ["Population", result.population],
                      ["Comparison", result.comparison],
                      ["Time point", result.timepoint],
                      ["Adjustment", result.adjustment?.replaceAll("_", " ")],
                      ["Study size", d.science.facts?.find((f) => f.field === "sample_size")?.value],
                    ].map(([label, v]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{v || "Not extracted"}</dd>
                      </div>
                    ))}
                  </dl>
                  {d.content_hash && result.locations?.length > 0 && (
                    <SourceLink pmid={id} hash={d.content_hash} locations={result.locations} />
                  )}
                </>
              )}
            </article>
          );
        })}
      </div>
      {axis ? (
        <div className="tl-plot">
          <b>
            {results[0].measure} · {results[0].ci_level}% CI
          </b>
          {results.map((r, i) => (
            <div key={ids[i]}>
              <span>{ids[i]}</span>
              <i>
                <span style={{ left: axis(r.ci_low) + "%", width: axis(r.ci_high) - axis(r.ci_low) + "%" }} />
                <b style={{ left: axis(r.estimate) + "%" }} />
              </i>
              <span>
                {r.estimate} ({r.ci_low}–{r.ci_high})
              </span>
            </div>
          ))}
          {directionNote(results) && <p className="th-direction">{directionNote(results)}</p>}
          <p>
            Log scale · center line at 1. Matching labels only. Check methods and overlapping populations. No
            pooled estimate.
          </p>
        </div>
      ) : (
        ids.length > 1 && (
          <p>
            Separate estimates. A common axis requires matching outcome, comparison, population, time point,
            adjustment and ratio measure with confidence intervals.
          </p>
        )
      )}
    </>
  );
}
