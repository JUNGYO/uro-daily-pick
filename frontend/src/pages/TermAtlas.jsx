import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  ArrowDown,
  TrendingUp,
  Layers3,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Search,
  RotateCcw,
  Network,
  BookOpen,
  RefreshCw,
  X,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { rpc } from "../lib/workspace";
import { checked } from "../lib/data";
import { supabase } from "../lib/supabase";
import { useRefreshingResource as useData } from "../lib/useRefreshingResource";
import { ScientificRecord } from "../components/KnowledgeEvidence";
import { analyze, makeAtlas, searchTerms, provenance, risingTerms } from "../lib/termAtlas";
import { useTermMap, MapPanel } from "./TermMap";
import "../knowledge.css";
import "./termAtlas.css";

const num = (n) => n.toLocaleString("en-US");
const stamp = (value) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value)) + " KST";
const designName = (k) =>
  ({
    rct: "RCT",
    review: "Review",
    retrospective: "Retrospective",
    prospective: "Prospective",
    epidemiology: "Epidemiology",
    basic_research: "Basic research",
    surgical: "Surgical",
    biomarker: "Biomarker",
    meta_analysis: "Meta-analysis",
    case_report: "Case report",
    imaging: "Imaging",
    guideline: "Guideline",
    ai_ml: "AI / ML",
    other: "Other",
  })[k] || k;
const citations = "/insights?view=knowledge&relation=citations";

function Notice({ resource, label }) {
  if (resource.error || resource.refreshError)
    return (
      <div className="tm-notice" role="alert">
        {label} {resource.refreshError ? "· Showing last update" : "unavailable."}{" "}
        <button onClick={resource.reload}>Retry</button>
      </div>
    );
  if (!resource.data)
    return (
      <div className="tm-notice" role="status">
        {label} loading…
      </div>
    );
  return null;
}
export default function TermAtlas() {
  const { user } = useAuth();
  return <ReaderMap key={user.id} />;
}
function useIndex(name, interval) {
  const cache = useRef(null);
  const retried = useRef(false);
  const resource = useData(
    async () => {
      try {
        const res = await rpc(name, { p_known: cache.current?.revision || null });
        if (!res?.revision) throw new Error("Index unavailable");
        if (res.index) cache.current = { index: res.index, revision: res.revision };
        if (cache.current?.revision !== res.revision) throw new Error("Index changed");
        retried.current = false;
        return { ...cache.current, date: res.generated_at || cache.current.index.updated_at };
      } catch (err) {
        cache.current = null;
        throw err;
      }
    },
    [name],
    interval,
  );
  const { error, refreshError, reload } = resource;
  useEffect(() => {
    if (retried.current || !/timed out|failed to fetch|networkerror|load failed/i.test(error || refreshError))
      return;
    const id = setTimeout(() => {
      retried.current = true;
      reload();
    }, 1800);
    return () => clearTimeout(id);
  }, [error, refreshError, reload]);
  return resource;
}
function ReaderMap() {
  const r = useIndex("reader_term_atlas", 300000);
  const ai = useIndex("reader_atlas_memberships", 120000);
  const textIndex = r.data?.index,
    aiIndex = ai.data?.index;
  const atlas = useMemo(() => {
    if (!textIndex && !aiIndex?.docs.length) return null;
    if ((!textIndex && !r.error) || (!aiIndex && !ai.error)) return null;
    return makeAtlas(textIndex || { terms: [], docs: [] }, aiIndex);
  }, [textIndex, aiIndex, r.error, ai.error]);
  return (
    <div className="atlas-page tm h-full overflow-y-auto" lang="en">
      <div className="atlas-container">
        <header className="atlas-header">
          <div>
            <span className="atlas-eyebrow">INSIGHTS</span>
            <h1>Research atlas</h1>
          </div>
          <nav className="atlas-tabs" aria-label="Insights">
            <Link to="/insights" aria-current="page">
              <Network size={16} />
              Research map
            </Link>
            <Link to={citations}>Citations</Link>
            <Link to="/insights?view=activity">My activity</Link>
          </nav>
        </header>
        <Notice resource={r} label="MeSH index" />
        <Notice resource={ai} label="AI index" />
        {atlas && <Workspace atlas={atlas} text={r} ai={ai} />}
      </div>
    </div>
  );
}

function Workspace({ atlas, text, ai }) {
  const date = text.data?.date || ai.data?.date;
  const hasAI = !!ai.data;
  const [params, setParams] = useSearchParams();
  const focus = atlas.byId.get(params.get("term"));
  const peer = focus && params.get("pair") !== focus.id ? atlas.byId.get(params.get("pair")) : null;
  const start = atlas.years[0][0],
    end = atlas.years.at(-1)[0];
  const from = Math.max(start, Math.min(end, Number(params.get("since")) || start));
  const to = Math.max(from, Math.min(end, Number(params.get("until")) || end));
  const type = atlas.designs.includes(params.get("study")) ? params.get("study") : "";
  const filters = useMemo(() => ({ from, to, type }), [from, to, type]);
  const map = useTermMap(atlas, filters, date);
  const path = map.tree?.has(params.get("group")) ? params.get("group") || "" : "";
  const members = useMemo(() => (path ? new Set(map.tree.members(path)) : null), [map.tree, path]);
  const scope = useMemo(
    () => analyze(atlas, filters, focus, peer, members),
    [atlas, filters, focus, peer, members],
  );
  const [search, setSearch] = useState("");
  const change = (fields) => {
    const next = new URLSearchParams(params);
    if (["since", "until", "study"].some((k) => k in fields)) next.delete("group");
    for (const [k, v] of Object.entries(fields))
      if (v) next.set(k, v);
      else next.delete(k);
    setSearch("");
    setParams(next);
  };
  const select = (term, pair = null) =>
    change({
      term: term?.id,
      pair: pair?.id,
      group: members && term && members.has(term.id) && (!pair || members.has(pair.id)) ? path : null,
    });
  const all = useMemo(
    () => atlas.vocabulary.map((t) => ({ ...t, n: scope.counts[t.i] })).sort((a, b) => b.n - a.n),
    [atlas, scope],
  );
  const options = useMemo(() => (search.trim() ? searchTerms(all, search) : []), [all, search]);
  const choose = (t) => {
    if (focus && focus.id !== t.id) select(focus, t);
    else select(t);
  };
  const key = [path, focus?.id, peer?.id, from, to, type].join("/");
  const trend = useMemo(
    () =>
      risingTerms(
        atlas,
        scope,
        filters,
        focus,
        peer,
        members,
        Number(new Date().toLocaleDateString("en-US", { timeZone: "Asia/Seoul", year: "numeric" })),
      ),
    [atlas, scope, filters, focus, peer, members],
  );
  const evidence = useRef(null);
  const requested = params.get("evidence");
  const tab = hasAI && ["indexed", "detailed", "results"].includes(requested) ? requested : "all";
  const setTab = (name) => change({ evidence: name === "all" ? null : name });
  const jump = (tab) => {
    setTab(tab);
    evidence.current?.scrollIntoView({ block: "start" });
  };
  const maximum = Math.max(1, ...scope.years.values());
  const overview = !focus && !path && !type;
  const mix = new Map(scope.designs);
  return (
    <>
      <section className="tm-strip" aria-label="Index coverage">
        <div>
          <span>Unique papers</span>
          <strong>{num(atlas.papers.length)}</strong>
          <small>{num(atlas.tagged)} mapped</small>
        </div>
        <div>
          <span>Concepts</span>
          <strong>{num(atlas.vocabulary.length)}</strong>
          <small>{hasAI && text.data ? "MeSH + AI" : hasAI ? "AI only" : "MeSH only"}</small>
        </div>
        <div>
          <span>Study records</span>
          <strong>{hasAI ? num(ai.data.index.docs.filter((d) => d[3]).length) : "—"}</strong>
          <small>{hasAI ? num(ai.data.index.docs.length) + " AI indexed" : "Unavailable"}</small>
        </div>
        <div className="tm-trend">
          <span>
            Selection by year <b>{num(scope.matched.length)}</b>
          </span>
          <div className="tm-years">
            {atlas.years.map(([y]) => {
              const n = scope.years.get(y) || 0;
              return (
                <button
                  key={y}
                  type="button"
                  disabled={!n}
                  title={y + " · " + num(n) + " papers"}
                  aria-label={y + " · " + num(n) + " papers"}
                  onClick={() => change({ since: y, until: y })}
                >
                  <i style={{ height: (n ? Math.max(6, (n / maximum) * 100) : 0) + "%" }} />
                </button>
              );
            })}
          </div>
          <small>
            <span>{start}</span>
            <span>{end}</span>
          </small>
        </div>
      </section>
      <div className="tm-tools">
        <div
          className="tm-find"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setSearch("");
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (options.length) choose(options[0]);
            }}
          >
            <Search size={18} />
            <input
              type="search"
              aria-label="Search all terms"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setSearch("");
              }}
              placeholder={focus ? "Add a second term" : "Search terms, e.g. prostate cancer"}
            />
          </form>
          {search.trim() && (
            <div className="tm-results">
              {options.length === 0 ? (
                "No matching terms"
              ) : (
                <>
                  <small>
                    {focus ? "Second term" : "Focus"} · {num(options.length)} results
                  </small>
                  {options.slice(0, 12).map((t) => (
                    <button key={t.id} onClick={() => choose(t)}>
                      <span>
                        {t.name}
                        {t.id.startsWith("ai-") && <small className="tm-source">AI term</small>}
                      </span>
                      <b>{num(t.n)}</b>
                    </button>
                  ))}
                  {options.length > 12 && <small>Refine your search for more results.</small>}
                </>
              )}
            </div>
          )}
        </div>
        <div className="tm-dates">
          <select
            aria-label="From year"
            value={from}
            onChange={(e) => change({ since: e.target.value, until: Math.max(to, +e.target.value) })}
          >
            {atlas.years.map(([y]) => (
              <option key={y}>{y}</option>
            ))}
          </select>
          –
          <select
            aria-label="To year"
            value={to}
            onChange={(e) => change({ until: e.target.value, since: Math.min(from, +e.target.value) })}
          >
            {atlas.years.map(([y]) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </div>
        <select aria-label="Study design" value={type} onChange={(e) => change({ study: e.target.value })}>
          <option value="">All designs</option>
          {atlas.designs.map((k) => (
            <option key={k} value={k}>
              {designName(k)}
            </option>
          ))}
        </select>
        <button
          className="tm-reset"
          onClick={() => {
            setSearch("");
            setParams({});
          }}
        >
          <RotateCcw size={15} />
          Reset
        </button>
      </div>
      {params.has("term") && !focus && <p role="alert">Term unavailable. Showing the full map.</p>}
      {focus && params.has("pair") && !peer && (
        <p role="alert">Second term unavailable. Showing {focus.name} alone.</p>
      )}
      {focus && (
        <div className="tm-selection">
          <button onClick={() => select(null)}>All terms</button>
          <ChevronRight size={15} />
          <button onClick={() => select(null)}>
            {focus.name} <X size={14} />
          </button>
          {peer && (
            <>
              ×{" "}
              <button onClick={() => select(focus)}>
                {peer.name} <X size={14} />
              </button>
              <button className="tm-swap" onClick={() => select(peer)}>
                Focus on {peer.name} →
              </button>
            </>
          )}
        </div>
      )}
      <div className="tm-grid">
        <MapPanel {...{ map, path, focus, peer, choose, select, atlas, change, scope }} />
        <div className="tm-side">
          <div className="tm-card tm-selection-info">
            <span className="atlas-eyebrow">
              {focus ? "SELECTION" : path ? "COMMUNITY" : overview ? "QUICK FILTERS" : "SELECTION"}
            </span>
            <h2>
              {focus
                ? focus.name + (peer ? " × " + peer.name : "")
                : path
                  ? map.tree.breadcrumbs(path).at(-1).label
                  : overview
                    ? "Clinical evidence"
                    : designName(type)}
            </h2>
            {overview ? (
              <div className="tm-matches">
                {["rct", "meta_analysis", "guideline"].map((k) => (
                  <button key={k} disabled={!mix.get(k)} onClick={() => change({ study: k })}>
                    <strong>{num(mix.get(k) || 0)}</strong>
                    <small>{designName(k)}</small>
                  </button>
                ))}
              </div>
            ) : (
              <div className="tm-matches">
                <button onClick={() => jump("all")}>
                  <strong>{num(scope.matched.length)}</strong>
                  <small>Papers</small>
                </button>
                <button onClick={() => jump("detailed")} disabled={!hasAI}>
                  <strong>{hasAI ? num(scope.detailed.length) : "—"}</strong>
                  <small>Study details</small>
                </button>
                <button onClick={() => jump("results")} disabled={!hasAI}>
                  <strong>{hasAI ? num(scope.results.length) : "—"}</strong>
                  <small>With results</small>
                </button>
              </div>
            )}
            <button className="tm-jump" onClick={() => jump("all")}>
              Review evidence <ArrowDown size={15} />
            </button>
          </div>
          <Ranked
            key={[path, focus?.id, from, to, type].join("/")}
            scope={scope}
            focus={focus}
            peer={peer}
            choose={choose}
          />
        </div>
      </div>
      <Patterns {...{ scope, trend, type, change, choose, peer, select }} />
      <Evidence key={key} {...{ atlas, scope, focus, peer, members, tab, setTab, evidence, hasAI }} />
      <footer className="tm-footer">
        <div>
          MeSH {text.data?.date ? stamp(text.data.date) : "unavailable"} · AI{" "}
          {ai.data?.date ? stamp(ai.data.date) : "unavailable"}
        </div>
        <button
          disabled={text.refreshing || ai.refreshing}
          onClick={() => {
            text.reload();
            ai.reload();
          }}
        >
          <RefreshCw size={14} />
          Refresh
        </button>
      </footer>
    </>
  );
}
function PageButtons({ page, total, change }) {
  if (total < 2) return null;
  return (
    <div className="tm-pages">
      <button aria-label="Previous page" disabled={!page} onClick={() => change(page - 1)}>
        <ChevronLeft size={16} />
      </button>
      <span>
        {num(page + 1)} / {num(total)}
      </span>
      <button aria-label="Next page" disabled={page + 1 >= total} onClick={() => change(page + 1)}>
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
function Ranked({ scope, focus, peer, choose }) {
  const [page, setPage] = useState(0);
  const [q, setQ] = useState("");
  const list = useMemo(() => searchTerms(scope.ranked, q), [q, scope]);
  const current = Math.min(page, Math.max(0, Math.ceil(list.length / 6) - 1));
  return (
    <section className="tm-card tm-ranked" aria-label="Term list">
      <div className="tm-heading">
        <h2>{focus ? "Related terms" : "All terms"}</h2>
        <span>{num(list.length)}</span>
      </div>
      <label>
        <Search size={16} />
        <input
          type="search"
          aria-label="Filter terms"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
          placeholder={focus ? "Filter related terms" : "Filter list"}
        />
      </label>
      <div>
        {list.slice(current * 6, current * 6 + 6).map((t) => (
          <button className="tm-rank" key={t.id} aria-pressed={t.id === peer?.id} onClick={() => choose(t)}>
            <strong>
              {t.name}
              {t.id.startsWith("ai-") && <small className="tm-source">AI term</small>}
            </strong>
            <b>{num(t.n)}</b>
            <i>
              <span style={{ width: (100 * t.n) / (scope.rows.length || 1) + "%" }} />
            </i>
          </button>
        ))}
        {!list.length && <p className="tm-none">No matching terms</p>}
      </div>
      <div className="tm-rank-foot">
        <span>{focus ? "Shared papers" : "Papers"}</span>
        <PageButtons page={current} change={setPage} total={Math.ceil(list.length / 6)} />
      </div>
    </section>
  );
}
function Patterns({ scope, trend, type, change, choose, peer, select }) {
  const [expanded, setExpanded] = useState(false);
  const designs = scope.designs;
  return (
    <div className="tm-patterns">
      <section className="tm-card" aria-label="Study mix">
        <div className="tm-heading">
          <h2>
            <Layers3 size={18} />
            Study mix
          </h2>
          {type ? (
            <button className="tm-link" onClick={() => change({ study: null })}>
              All designs
            </button>
          ) : (
            <span>{num(scope.matched.length)} papers</span>
          )}
        </div>
        <p>Filter the map by study design</p>
        <div className="tm-mix">
          {designs.slice(0, expanded ? undefined : 4).map(([k, n]) => {
            const pct = (n * 100) / scope.matched.length;
            return (
              <button
                key={k}
                aria-pressed={k === type}
                onClick={() => change({ study: k === type ? null : k })}
              >
                <span>{designName(k)}</span>
                <i>
                  <span style={{ width: pct + "%" }} />
                </i>
                <b>{num(n)}</b>
                <small>{pct < 1 ? "<1" : Math.round(pct)}%</small>
              </button>
            );
          })}
        </div>
        {!designs.length && <p>No studies in this selection.</p>}
        {designs.length > 4 && (
          <button className="tm-link" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
            {expanded ? "Show fewer" : "View all " + designs.length + " designs"}
          </button>
        )}
      </section>
      <section className="tm-card" aria-label="Rising topics">
        <div className="tm-heading">
          <h2>
            <TrendingUp size={19} />
            Gaining share
          </h2>
          {trend && (
            <span>
              {trend.earlier} → {trend.later}
            </span>
          )}
        </div>
        {trend ? (
          <>
            <p>
              Share of selected papers · {num(trend.n[0])} → {num(trend.n[1])} papers
            </p>
            <div className="tm-gainers">
              {trend.terms.map(({ t, prev, now, delta }) => (
                <button
                  key={t.id}
                  onClick={() => (peer ? select(t) : choose(t))}
                  title={t.name + " · " + prev + " of " + trend.n[0] + " → " + now + " of " + trend.n[1]}
                >
                  <strong>{t.name}</strong>
                  <span>
                    {num(prev)} → {num(now)}
                  </span>
                  <b>+{delta.toFixed(delta < 1 ? 2 : 1)} pp</b>
                </button>
              ))}
            </div>
            {!trend.terms.length && <p>No increases meeting the display threshold.</p>}
            <small>Percentage point change · At least 3 papers in the later period</small>
          </>
        ) : (
          <p className="tm-empty-trend">
            Select a wider range with papers in each year. This comparison uses up to six past calendar years.
          </p>
        )}
      </section>
    </div>
  );
}

function Evidence({ atlas, scope, focus, peer, members, tab, setTab, evidence, hasAI }) {
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [tab]);
  const tabs = [
    ["all", "All papers", scope.matched],
    ["indexed", "AI indexed", hasAI ? scope.indexed : null],
    ["detailed", "Study details", hasAI ? scope.detailed : null],
    ["results", "Reported results", hasAI ? scope.results : null],
  ];
  const rows = tabs.find((t) => t[0] === tab)[2];
  const current = Math.min(page, Math.max(0, Math.ceil((rows?.length || 0) / 5) - 1));
  const pageRows = rows?.slice(current * 5, current * 5 + 5) || [];
  const ids = pageRows.map((p) => p.pmid);
  const key = ids.join(",");
  const papers = useData(
    async () => {
      const data = ids.length
        ? await checked(
            supabase
              .from("papers")
              .select("pmid,title,journal,pub_date,study_type,integrity_status")
              .in("pmid", ids),
          )
        : [];
      return { key, byId: new Map(data.map((p) => [p.pmid, p])) };
    },
    [key],
    300000,
  );
  return (
    <section className="tm-card tm-evidence" ref={evidence} id="papers">
      <div className="tm-heading">
        <h2>
          <BookOpen size={20} />
          {focus ? focus.name + (peer ? " × " + peer.name : "") : "Evidence"}
        </h2>
        <span>Newest publication year first</span>
      </div>
      <div className="tm-compare">
        {tabs.map(([k, label, docs]) => (
          <button
            key={k}
            disabled={!docs}
            aria-pressed={k === tab}
            onClick={() => {
              setTab(k);
              setPage(0);
            }}
          >
            {label} <b>{docs ? num(docs.length) : "—"}</b>
          </button>
        ))}
      </div>
      <details>
        <summary>How papers are counted</summary>
        <p>
          Each PMID counts once. MeSH requires a term in at least two paragraphs. AI terms join MeSH by
          verified identifier. Unmatched terms keep a separate identity. A combined match can use a different
          source for each term.
        </p>
        <p>
          Reported results includes papers with at least one extracted numerical result from the current
          source. An empty extraction says nothing about the direction or significance of the findings. The
          badge on each paper shows how it matched. Trends reflect the indexed collection and can change with
          coverage. Shared papers alone cannot establish treatment effects.
        </p>
      </details>
      <Notice resource={papers} label="Papers" />
      {rows?.length === 0 && <p className="tm-none">No papers in this selection.</p>}
      {papers.data?.key === key &&
        pageRows.map((p) => (
          <Paper
            key={p.pmid}
            p={p}
            paper={papers.data.byId.get(p.pmid)}
            deep={p.structured}
            source={provenance(p, atlas, focus, peer, members)}
          />
        ))}
      <PageButtons page={current} change={setPage} total={Math.ceil((rows?.length || 0) / 5)} />
    </section>
  );
}

function Paper({ p, paper, deep, source }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const returnTo = location.pathname + location.search;
  return (
    <article className="tm-paper">
      <div>
        <small>
          <span className="tm-source">{source}</span> {p.year} · {designName(p.design)}{" "}
          {paper?.journal && "· " + paper.journal} · PMID {p.pmid}
        </small>
        <h3>
          <Link to={"/papers/" + p.pmid + "?" + new URLSearchParams({ returnTo })} state={{ returnTo }}>
            {paper?.title || "PMID " + p.pmid}
          </Link>
        </h3>
      </div>
      {p.ai && (
        <Link
          className="tm-link"
          to={citations + "&concept=" + p.pmid + "&returnTo=" + encodeURIComponent(returnTo)}
        >
          Citations
        </Link>
      )}
      {deep && (
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          Study details{" "}
          {p.resultCount > 0 && (
            <span className="tm-quantity">
              {p.resultCount} {p.resultCount === 1 ? "result" : "results"}
            </span>
          )}{" "}
          <ChevronDown size={15} />
        </button>
      )}
      {open && deep && (
        <div className="tm-record">
          <ScientificRecord pmid={p.pmid} />
        </div>
      )}
    </article>
  );
}
