import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarRange } from "lucide-react";
import { checked } from "../lib/data";
import { supabase } from "../lib/supabase";
import { useRefreshingResource as useData } from "../lib/useRefreshingResource";

const num = (n) => n.toLocaleString("en-US");
const categories = [
  ["papers", "All papers"],
  ["trials", "RCTs & meta-analyses"],
  ["results", "With results"],
];

export function studyHistory(papers, from, to) {
  const years = Array.from({ length: to - from + 1 }, (_, i) => ({
    year: from + i,
    papers: 0,
    trials: 0,
    results: 0,
  }));
  const featured = [];
  for (const p of papers) {
    const row = years[p.year - from];
    if (!row) continue;
    row.papers++;
    if (p.resultCount > 0) row.results++;
    if (["rct", "meta_analysis"].includes(p.design)) {
      row.trials++;
      if (p.resultCount > 0) featured.push(p);
    }
  }
  // Give a reproducible reading order without assigning a clinical importance score.
  featured.sort((a, b) => a.year - b.year || a.pmid.localeCompare(b.pmid));
  const anchors = [...new Set([featured[0], featured.at(-1)])].filter(Boolean);
  return { years, anchors };
}

function ReadingList({ anchors, designName, inspect }) {
  const ids = anchors.map((p) => p.pmid);
  const key = ids.join(",");
  const papers = useData(
    async () => {
      const rows = await checked(supabase.from("papers").select("pmid,title").in("pmid", ids));
      return { key, titles: new Map(rows.map((p) => [p.pmid, p.title])) };
    },
    [key],
    300000,
  );
  return (
    <div className="th-reading">
      <div className="tm-heading">
        <h3>Trials &amp; meta-analyses</h3>
        <button className="tm-link" onClick={() => inspect(ids)}>
          Inspect {ids.length === 1 ? "study" : "both"} →
        </button>
      </div>
      <p>
        {ids.length === 1
          ? "One paper with extracted results"
          : "Earliest and latest with extracted results, by year and PMID"}
      </p>
      {anchors.map((p) => (
        <Link key={p.pmid} to={"/papers/" + p.pmid}>
          <span>
            {p.year} · {designName(p.design)} · PMID {p.pmid}
          </span>
          <strong>{(papers.data?.key === key && papers.data.titles.get(p.pmid)) || "Open paper"}</strong>
        </Link>
      ))}
    </div>
  );
}

export function StudyHistory({ scope, filters, hasAI, designName, change, jump, inspect }) {
  const [view, setView] = useState("papers");
  const [hover, setHover] = useState(null);
  const { years, anchors } = useMemo(
    () => studyHistory(scope.matched, filters.from, filters.to),
    [scope, filters],
  );
  const field = hasAI || view !== "results" ? view : "papers";
  const count = years.reduce((s, y) => s + y[field], 0);
  const max = Math.max(1, ...years.map((y) => y[field]));
  const current = years.find((y) => y.year === hover) || years.filter((y) => y[field] > 0).at(-1);
  const empty = scope.detailed.length - scope.results.length;
  if (!scope.matched.length) return null;
  return (
    <section className="tm-card th-history" aria-label="Study timeline">
      <div className="th-chart">
        <div className="tm-heading">
          <h2>
            <CalendarRange size={17} />
            Study timeline
          </h2>
          <span>{num(count)} papers</span>
        </div>
        <div className="th-mode">
          {categories
            .filter(([id]) => hasAI || id !== "results")
            .map(([id, label]) => (
              <button
                key={id}
                aria-pressed={field === id}
                onClick={() => {
                  setView(id);
                  setHover(null);
                }}
              >
                {label}
              </button>
            ))}
        </div>
        {count ? (
          <>
            <div className="th-value">
              <strong>
                {current.year} · {num(current[field])}
              </strong>
              <span>
                {field === "papers" ? "papers" : "of " + num(current.papers) + " papers"} · Select a year to
                filter
              </span>
            </div>
            <div className="th-bars" onMouseLeave={() => setHover(null)}>
              {years.map((y) => (
                <button
                  key={y.year}
                  disabled={!y[field]}
                  aria-label={y.year + " · " + num(y[field]) + " " + categories.find(([k]) => k === field)[1]}
                  data-current={current.year === y.year}
                  onFocus={() => setHover(y.year)}
                  onBlur={() => setHover(null)}
                  onMouseEnter={() => setHover(y.year)}
                  onClick={() =>
                    change({
                      since: y.year,
                      until: y.year,
                      evidence: field === "results" ? "results" : field === "trials" ? "trials" : null,
                    })
                  }
                >
                  <i style={{ height: y[field] ? Math.max(3, (100 * y[field]) / max) + "%" : 0 }} />
                </button>
              ))}
            </div>
            <div className="th-years">
              <span>{filters.from}</span>
              {years.length > 1 && <span>{filters.to}</span>}
            </div>
          </>
        ) : (
          <p className="th-empty">No matching papers in this selection.</p>
        )}
        {hasAI && (
          <div className="th-gaps">
            <button disabled={!empty} onClick={() => jump("missing")}>
              {num(empty)} structured without results
            </button>
            <button
              disabled={scope.matched.length === scope.indexed.length}
              onClick={() => jump("unindexed")}
            >
              {num(scope.matched.length - scope.indexed.length)} outside AI index
            </button>
          </div>
        )}
      </div>
      {hasAI && anchors.length ? (
        <ReadingList {...{ anchors, designName, inspect }} />
      ) : (
        <div className="th-reading">
          <h3>Trials &amp; meta-analyses</h3>
          <p>
            {hasAI
              ? "No numerical results extracted for these study labels in this selection."
              : "AI coverage unavailable."}{" "}
            Check the papers directly.
          </p>
          <button className="tm-link" onClick={() => jump("trials")}>
            Browse trials &amp; meta-analyses →
          </button>
        </div>
      )}
    </section>
  );
}
