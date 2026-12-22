import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  ArrowUpRight,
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
import { analyze, comparePapers, makeAtlas, searchTerms } from "../lib/termAtlas";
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
const aiHome = "/insights?view=knowledge";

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
function ReaderMap() {
  const cache = useRef(null);
  const r = useData(
    async () => {
      try {
        const res = await rpc("reader_term_atlas", { p_known: cache.current?.revision || null });
        if (!res) throw new Error("Index unavailable");
        if (res.index) cache.current = { revision: res.revision, atlas: makeAtlas(res.index) };
        if (cache.current?.revision !== res.revision) throw new Error("Index changed");
        return { ...cache.current, date: res.generated_at };
      } catch (err) {
        cache.current = null;
        throw err;
      }
    },
    [],
    300000,
  );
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
              All texts
            </Link>
            <Link to={aiHome}>AI analysis</Link>
            <Link to="/insights?view=activity">My activity</Link>
          </nav>
        </header>
        <Notice resource={r} label="All texts" />
        {r.data && (
          <Workspace key={r.data.revision} data={r.data} refresh={r.reload} refreshing={r.refreshing} />
        )}
      </div>
    </div>
  );
}

function Workspace({ data: { atlas, date }, refresh, refreshing }) {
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
  const aiKey = [focus?.id, peer?.id].join("/");
  const analysis = useData(
    async () => ({
      ...(await rpc("reader_term_analysis", { p_focus: focus?.id || null, p_peer: peer?.id || null })),
      key: aiKey,
    }),
    [aiKey],
    60000,
  );
  const ai = analysis.data?.key === aiKey ? analysis.data : null;
  const compare = useMemo(
    () => (ai ? comparePapers(scope.matched, ai, filters) : null),
    [scope, ai, filters],
  );

  const openAnalysis =
    aiHome +
    "&from=" +
    from +
    "&to=" +
    to +
    (type ? "&design=" + encodeURIComponent(type) : "") +
    (ai?.focus ? "&concept=" + ai.focus : "") +
    (ai?.peer ? "&with=" + ai.peer : "");
  const [source, setSource] = useState({});
  const evidence = useRef(null);
  const tab = source.key === key ? source.tab : "text";
  const setTab = (tab) => setSource({ key, tab });
  const jump = (tab) => {
    setTab(tab);
    evidence.current?.scrollIntoView({ block: "start" });
  };
  const maximum = Math.max(1, ...scope.years.values());
  return (
    <>
      <section className="tm-strip" aria-label="Full-text coverage">
        <div>
          <span>Full texts</span>
          <strong>{num(atlas.papers.length)}</strong>
          <small>{num(atlas.tagged)} with terms</small>
        </div>
        <div>
          <span>MeSH terms</span>
          <strong>{num(atlas.vocabulary.length)}</strong>
          <small>2+ paragraphs</small>
        </div>
        <div>
          <span>AI study records</span>
          <strong>{ai ? num(ai.structured) : "…"}</strong>
          <small>{ai ? num(ai.indexed) + " indexed" : "Updating…"}</small>
        </div>
        <div className="tm-trend">
          <span>
            By year <b>{num(scope.matched.length)}</b>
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
                  aria-label={y + "" + num(n) + " papers"}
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
                      {t.name}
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
            <span className="atlas-eyebrow">{focus ? "SELECTION" : path ? "COMMUNITY" : "ALL PAPERS"}</span>
            <h2>
              {focus
                ? focus.name + (peer ? " × " + peer.name : "")
                : path
                  ? map.tree.breadcrumbs(path).at(-1).label
                  : "Research papers"}
            </h2>
            <div className="tm-matches">
              <button onClick={() => jump("text")}>
                <strong>{num(scope.matched.length)}</strong>
                <small>{focus ? "Text hits" : "Papers"}</small>
              </button>
              {(!path || focus) && (
                <>
                  <button onClick={() => jump("ai")} disabled={!compare}>
                    <strong>{compare ? num(compare.ai.length) : "…"}</strong>
                    <small>AI index</small>
                  </button>
                  <button onClick={() => jump("common")} disabled={!compare}>
                    <strong>{compare ? num(compare.common.length) : "…"}</strong>
                    <small>In both</small>
                  </button>
                </>
              )}
            </div>
            {(!path || focus) && !!compare?.ai.length && (
              <Link to={openAnalysis}>
                Open AI analysis <ArrowUpRight size={15} />
              </Link>
            )}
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
      <Notice resource={analysis} label="AI analysis" />
      <Evidence key={key} {...{ scope, focus, peer, compare, openAnalysis, path, tab, setTab, evidence }} />
      <footer className="tm-footer">
        <div>
          Term index {stamp(date)} · AI index {ai?.updated_at ? stamp(ai.updated_at) : "Updating…"}
        </div>
        <button
          disabled={refreshing || analysis.refreshing}
          onClick={() => {
            refresh();
            analysis.reload();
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
        {list.slice(page * 6, page * 6 + 6).map((t) => (
          <button className="tm-rank" key={t.id} aria-pressed={t.id === peer?.id} onClick={() => choose(t)}>
            <strong>{t.name}</strong>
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
        <PageButtons page={page} change={setPage} total={Math.ceil(list.length / 6)} />
      </div>
    </section>
  );
}
function Evidence({ scope, focus, peer, compare, openAnalysis, path, tab, setTab, evidence }) {
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [tab]);
  const tabs = [
    ["text", focus ? "Text matches" : path ? "Group papers" : "All papers", scope.matched],
    ["ai", "AI index", compare?.ai],
    ["common", "In both", compare?.common],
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
          {focus ? focus.name + (peer ? " × " + peer.name : "") : "Papers"}
        </h2>
        {(!path || focus) && !!compare?.ai.length && (
          <Link to={openAnalysis}>
            Explore AI map <ArrowUpRight size={16} />
          </Link>
        )}
      </div>
      <div className="tm-compare">
        {(path && !focus ? tabs.slice(0, 1) : tabs).map(([k, label, docs]) => (
          <button
            key={k}
            disabled={!docs}
            aria-pressed={k === tab}
            onClick={() => {
              setTab(k);
              setPage(0);
            }}
          >
            {label} <b>{docs ? num(docs.length) : "…"}</b>
          </button>
        ))}
      </div>
      <details>
        <summary>How it works</summary>
        <p>
          Text matches require a MeSH term in at least two paragraphs. AI concepts are extracted independently
          and can include abbreviations defined in the paper. Overlap is counted by PMID.
        </p>
        <p>
          Circle area shows paper count. Lines show papers shared by two terms or communities. Co-occurrence
          does not establish a treatment effect.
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
            deep={compare?.aiById.get(p.pmid)?.structured}
          />
        ))}
      <PageButtons page={current} change={setPage} total={Math.ceil((rows?.length || 0) / 5)} />
    </section>
  );
}

function Paper({ p, paper, deep }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const returnTo = location.pathname + location.search;
  return (
    <article className="tm-paper">
      <div>
        <small>
          {p.year} · {paper?.journal || designName(p.design)} · PMID {p.pmid}
        </small>
        <h3>
          <Link to={"/papers/" + p.pmid + "?" + new URLSearchParams({ returnTo })} state={{ returnTo }}>
            {paper?.title || "PMID " + p.pmid}
          </Link>
        </h3>
      </div>
      {deep && (
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          Study details <ChevronDown size={15} />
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
