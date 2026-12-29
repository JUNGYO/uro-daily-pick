import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  ArrowDown,
  Scale,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Search,
  RotateCcw,
  Network,
  TrendingUp,
  Layers3,
  CalendarRange,
  BookOpen,
  RefreshCw,
  X,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { rpc } from "../lib/workspace";
import { allRows, checked } from "../lib/data";
import { supabase } from "../lib/supabase";
import { useRefreshingResource as useData } from "../lib/useRefreshingResource";
import { ScientificRecord } from "../components/KnowledgeEvidence";
import {
  analyze,
  makeAtlas,
  searchTerms,
  provenance,
  sourceGroups,
  risingTerms,
  reviewOverrides,
} from "../lib/termAtlas";
import { TopicPanel, Movers, Coverage } from "./TopicPanels";
import { EvidenceReview } from "./EvidenceReview";
import { reviewIndex } from "../lib/evidenceReview";
import { StudyHistory } from "./StudyHistory";
import { Comparison } from "./ResultComparison";
import { useTermMap, MapPanel } from "./TermMap";
import "../knowledge.css";
import "./termAtlas.css";
import "./topicPanels.css";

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
  const review = useIndex("reader_evidence_review", 180000);
  const textIndex = r.data?.index,
    aiIndex = ai.data?.index;
  // Fetch only conflicting review tags, in parallel with both indexes.
  const reviews = useData(
    async () => {
      const fetchReviews = () =>
        allRows(() =>
          supabase
            .from("papers")
            .select("pmid,publication_types,mesh_terms")
            .eq("study_type", "rct")
            .or(
              'publication_types.cs.["Review"],publication_types.cs.["Systematic Review"],publication_types.cs.["Meta-Analysis"]',
            )
            .order("pmid"),
        );
      try {
        return reviewOverrides(await fetchReviews());
      } catch (err) {
        if (
          !/timeout|timed out|500|failed to fetch|networkerror|load failed/i.test(String(err?.message || err))
        )
          throw err;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return reviewOverrides(await fetchReviews());
      }
    },
    [],
    900000,
  );
  const atlas = useMemo(() => {
    if (!textIndex && !aiIndex?.docs.length) return null;
    if ((!textIndex && !r.error) || (!aiIndex && !ai.error)) return null;
    return makeAtlas(textIndex || { terms: [], docs: [] }, aiIndex, reviews.data || undefined);
  }, [textIndex, aiIndex, r.error, ai.error, reviews.data]);
  return (
    <div className="atlas-page tm h-full overflow-y-auto" lang="en">
      <div className="atlas-container">
        <header className="atlas-header">
          <div>
            <h1>Research atlas</h1>
            {atlas && (
              <div className="tm-updated" aria-label="Index updates">
                <span>MeSH {r.data?.date ? stamp(r.data.date) : "unavailable"}</span>
                <span>AI {ai.data?.date ? stamp(ai.data.date) : "unavailable"}</span>
              </div>
            )}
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
        {(reviews.error || reviews.refreshError) && <Notice resource={reviews} label="Review cross-check" />}
        {atlas && <Workspace atlas={atlas} text={r} ai={ai} reviews={reviews} review={review} />}
      </div>
    </div>
  );
}

const sourceKinds = [
  ["mesh", "MeSH", "MeSH only"],
  ["both", "Both indexes", "Both"],
  ["ai", "AI", "AI only"],
  ["split", "Combined", "Split pair"],
];

function SourceMix({ groups, peer, scoped, jump, tab }) {
  const entries = sourceKinds.slice(0, peer ? 4 : 3);
  return (
    <div className="tm-origin" role="group" aria-label="Index overlap">
      <span>{scoped ? "Matched by" : "Papers by index"}</span>
      <div className="tm-stack" aria-hidden="true">
        {entries.map(
          ([key, name]) =>
            groups[name].length > 0 && (
              <i key={key} data-kind={key} style={{ flexGrow: groups[name].length }} />
            ),
        )}
      </div>
      <div className="tm-breakdown">
        {entries.map(([key, name, label]) => (
          <button
            key={key}
            disabled={!groups[name].length}
            aria-pressed={tab === key}
            onClick={() => jump(key)}
            title={key === "split" ? "One term from each index" : "View matching papers"}
          >
            <i data-kind={key} />
            {label}
            <b>{num(groups[name].length)}</b>
          </button>
        ))}
      </div>
    </div>
  );
}

function Workspace({ atlas, text, ai, reviews, review }) {
  const assessment = useRef(null);
  const reviewData = useMemo(
    () => (review.data ? reviewIndex(review.data.index) : null),
    [review.data?.index],
  );
  const [subset, setSubset] = useState(null);
  const [clinical, setClinical] = useState(true);
  const [showNetwork, setShowNetwork] = useState(null);
  const networkPanel = useRef(null);
  const toolbar = useRef(null);
  const topics = useRef(null);
  const studies = useRef(null);
  const timeline = useRef(null);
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
    if (
      !("evidence" in fields) &&
      (/^also-/.test(params.get("evidence")) || sourceKinds.some(([key]) => key === params.get("evidence")))
    )
      next.delete("evidence");
    if (["since", "until", "study"].some((k) => k in fields)) next.delete("group");
    for (const [k, v] of Object.entries(fields))
      if (v) next.set(k, v);
      else next.delete(k);
    setSearch("");
    setParams(next);
  };
  const select = (term, pair = null, fromMap = false) => {
    setShowNetwork(fromMap ? true : null);
    if (fromMap) requestAnimationFrame(() => networkPanel.current?.scrollIntoView({ block: "start" }));
    else if (toolbar.current?.getBoundingClientRect().top < 0)
      toolbar.current.scrollIntoView({ block: "start" });
    change({
      term: term?.id,
      pair: pair?.id,
      group: members && term && members.has(term.id) && (!pair || members.has(pair.id)) ? path : null,
    });
  };
  const all = useMemo(
    () => atlas.vocabulary.map((t) => ({ ...t, n: scope.counts[t.i] })).sort((a, b) => b.n - a.n),
    [atlas, scope],
  );
  const options = useMemo(() => (search.trim() ? searchTerms(all, search) : []), [all, search]);
  const choose = (t, fromMap = false) => {
    if (focus && focus.id !== t.id) select(focus, t, fromMap);
    else select(t, null, fromMap);
  };
  const key = [path, focus?.id, peer?.id, from, to, type].join("/");
  const network = showNetwork ?? (!focus || !!path);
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
        clinical,
      ),
    [atlas, scope, filters, focus, peer, members, clinical],
  );
  const evidence = useRef(null);
  const requested = params.get("evidence");
  const groups = useMemo(
    () => (hasAI && text.data ? sourceGroups(scope.matched, atlas, focus, peer, members) : null),
    [hasAI, text.data, scope, atlas, focus, peer, members],
  );
  const third = peer && requested?.startsWith("also-") && atlas.byId.get(requested.slice(5));
  const also = third && third !== focus && third !== peer ? third : null;
  const origin = groups && sourceKinds.find(([key]) => key === requested && (key !== "split" || peer));
  const subsetIds = useMemo(() => new Set(subset?.ids), [subset]);
  const extra = useMemo(() => {
    if (requested === "review" && subset?.key === key && subset.atlas === atlas && subset.byId === reviewData)
      return ["review", subset.label, scope.matched.filter((p) => subsetIds.has(p.pmid))];
    if (also) return [requested, "Also " + also.name, scope.matched.filter((p) => p.ids.includes(also.i))];
    if (origin) return [requested, origin[2], groups[origin[1]]];
    return null;
  }, [also, origin, requested, scope, groups, subset, key, atlas, reviewData, subsetIds]);
  const tab =
    extra ||
    requested === "trials" ||
    (hasAI && ["indexed", "detailed", "results", "missing", "unindexed"].includes(requested))
      ? requested
      : "all";
  const [selection, setSelection] = useState(null);
  const inspect = (ids, outcomes = {}) => {
    setSelection({ key, ids, outcomes });
    jump("results");
  };
  const setTab = (name) => change({ evidence: name === "all" ? null : name });
  const jump = (tab) => {
    setTab(tab);
    evidence.current?.scrollIntoView({ block: "start" });
  };
  const maximum = Math.max(1, ...scope.years.values());
  const groupName = path ? map.tree.breadcrumbs(path).at(-1).label : null;
  const label = focus
    ? focus.name + (peer ? " × " + peer.name : "")
    : groupName || (scope.matched.length === atlas.papers.length ? "All papers" : "Filtered papers");
  const showSubset = (label, papers) => {
    setSubset({ key, atlas, byId: reviewData, label, ids: papers.map((p) => p.pmid) });
    jump("review");
  };
  const openTopic = (t) => (peer ? jump("also-" + t.id) : choose(t));
  const go = (ref) => {
    if (ref === networkPanel) setShowNetwork(true);
    requestAnimationFrame(() => ref.current?.scrollIntoView({ block: "start" }));
  };
  return (
    <>
      <div className="tm-tools" ref={toolbar}>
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
              placeholder={
                peer
                  ? "Replace the second term"
                  : focus
                    ? "Add a second term"
                    : "Search terms, e.g. prostate cancer"
              }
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
            setShowNetwork(null);
            setClinical(true);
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
      {path && !focus && (
        <div className="tm-selection">
          <button onClick={() => change({ group: null })}>All terms</button>
          <ChevronRight size={15} />
          <button onClick={() => change({ group: null })}>
            {groupName}
            <X size={14} />
          </button>
        </div>
      )}
      <section className="tm-strip" aria-label="Index coverage">
        <div>
          <span>{label}</span>
          <strong>{num(scope.matched.length)}</strong>
          <small>
            {scope.matched.length === atlas.papers.length
              ? num(atlas.vocabulary.length) + " concepts"
              : "of " + num(atlas.papers.length) + " papers"}{" "}
            · {hasAI && text.data ? "MeSH + AI" : hasAI ? "AI only" : "MeSH only"}
          </small>
        </div>
        <div>
          <span>Study details</span>
          <strong>{hasAI ? num(scope.detailed.length) : "—"}</strong>
          <small>{hasAI ? num(scope.indexed.length) + " AI indexed" : "Unavailable"}</small>
        </div>
        <div>
          <span>With results</span>
          <strong>{hasAI ? num(scope.results.length) : "—"}</strong>
          <button className="tm-link" onClick={() => jump(scope.results.length ? "results" : "all")}>
            Review evidence <ArrowDown size={13} />
          </button>
        </div>
        {groups ? (
          <SourceMix {...{ groups, peer, jump, tab }} scoped={!!(focus || members)} />
        ) : (
          <div className="tm-trend">
            <span>
              Publication year{" "}
              <b>
                {from}–{to}
              </b>
            </span>
            <div className="tm-years">
              {atlas.years.map(([y]) => {
                const n = scope.years.get(y) || 0;
                return (
                  <button
                    key={y}
                    disabled={!n}
                    title={y + " · " + num(n) + " papers"}
                    aria-label={y + " · " + num(n) + " papers"}
                    onClick={() => change({ since: y, until: y })}
                  >
                    <i style={{ height: (n ? Math.max(6, (100 * n) / maximum) : 0) + "%" }} />
                  </button>
                );
              })}
            </div>
            <small>
              <span>{start}</span>
              <span>{end}</span>
            </small>
          </div>
        )}
      </section>
      <nav className="tm-shortcuts" aria-label="Explore selection">
        <button onClick={() => go(networkPanel)} aria-expanded={network}>
          <Network size={16} />
          Network
        </button>
        <button disabled={!scope.matched.length} onClick={() => go(timeline)}>
          <CalendarRange size={16} />
          Timeline
        </button>
        <button onClick={() => go(assessment)}>
          <Scale size={16} /> Review
        </button>
        <button onClick={() => go(topics)}>
          <TrendingUp size={16} />
          Topic trends
        </button>
        <button onClick={() => go(studies)}>
          <Layers3 size={16} />
          Study mix
        </button>
        <button onClick={() => jump("all")}>
          <BookOpen size={16} />
          Papers
        </button>
      </nav>
      {network && (
        <div ref={networkPanel} className="tl-net">
          <div className="tl-network-heading">
            <h2>{groups ? "MeSH + AI network" : "Concept network"}</h2>
            <span>Open a ring to explore a group. Lines show papers that mention terms on both sides.</span>
            <button className="tm-link" onClick={() => setShowNetwork(false)}>
              Collapse <X size={14} />
            </button>
          </div>
          <MapPanel
            {...{ map, path, focus, peer, atlas, change, scope }}
            choose={(t) => choose(t, true)}
            select={(t, u) => select(t, u, true)}
          />
        </div>
      )}
      <div ref={timeline} className="tm-timeline">
        <StudyHistory
          key={"history:" + key}
          {...{ scope, filters, hasAI, designName, change, jump, inspect }}
        />
      </div>
      <div ref={assessment} style={{ scrollMarginTop: 12 }}>
        <EvidenceReview
          key={key}
          {...{ scope, peer, type, hasAI, inspect }}
          resource={review}
          byId={reviewData}
          open={showSubset}
        />
      </div>
      <div className="tl-primary" ref={topics}>
        <TopicPanel
          key={key}
          {...{ scope, filters, peer, focus, clinical, setClinical, openTopic, change, network, trend }}
          onNetwork={() => {
            setShowNetwork(!network);
            if (!network)
              requestAnimationFrame(() => networkPanel.current?.scrollIntoView({ block: "start" }));
          }}
        />
        <Movers {...{ scope, trend, openTopic, clinical }} />
      </div>
      <div className="tl-secondary" ref={studies}>
        <Coverage {...{ scope, type, change, hasAI, designName }} showResults={() => jump("results")} />
        <Ranked key={[path, focus?.id, from, to, type].join("/")} {...{ scope, focus, peer, choose }} />
      </div>
      <Evidence
        key={key}
        extra={extra}
        requestedSelection={selection?.key === key ? selection : null}
        {...{ atlas, scope, focus, peer, members, tab, setTab, evidence, hasAI }}
      />
      <footer className="tm-footer">
        <div>
          {num(atlas.tagged)} mapped papers · {num(atlas.vocabulary.length)} concepts · MeSH{" "}
          {text.data?.date ? stamp(text.data.date) : "unavailable"} · AI{" "}
          {ai.data?.date ? stamp(ai.data.date) : "unavailable"}
        </div>
        <button
          disabled={text.refreshing || ai.refreshing}
          onClick={() => {
            text.reload();
            ai.reload();
            reviews.reload();
            review.reload();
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
function Evidence({
  extra,
  requestedSelection,
  atlas,
  scope,
  focus,
  peer,
  members,
  tab,
  setTab,
  evidence,
  hasAI,
}) {
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [tab]);
  const [pinned, setPinned] = useState([]);
  useEffect(() => {
    if (requestedSelection) {
      setPinned(requestedSelection.ids);
      setPage(0);
    }
  }, [requestedSelection]);
  const available = new Set(scope.results.map((p) => p.pmid));
  const selected = pinned.filter((id) => available.has(id));
  const toggle = (id) =>
    setPinned(selected.includes(id) ? selected.filter((p) => p !== id) : [...selected, id].slice(0, 4));
  const tabs = [
    ["all", "All papers", scope.matched],
    ["indexed", "AI indexed", hasAI ? scope.indexed : null],
    ["detailed", "Study details", hasAI ? scope.detailed : null],
    ["results", "Reported results", hasAI ? scope.results : null],
  ];
  if (extra) tabs.push(extra);
  if (tab === "missing")
    tabs.push(["missing", "Details without results", scope.detailed.filter((p) => !p.resultCount)]);
  if (tab === "unindexed") tabs.push(["unindexed", "Outside AI index", scope.matched.filter((p) => !p.ai)]);
  if (tab === "trials")
    tabs.push([
      "trials",
      "RCTs & meta-analyses",
      scope.matched.filter((p) => p.design === "rct" || p.design === "meta_analysis"),
    ]);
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
      <div className={"tm-compare" + (tabs.length > 4 ? " th-extra" : "")}>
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
      {extra && (
        <p className="tm-scope-note">
          {tab === "review"
            ? "Evidence review subset. Select All papers to clear this filter."
            : tab === "split"
              ? "Each index supplied one term. Neither matched this pair on its own."
              : tab.startsWith("also-")
                ? "These papers contain all three selected terms."
                : focus || members
                  ? "This filter shows which index matched the selection. AI indexed counts every paper processed by AI."
                  : "Index coverage counts documents, including those without a mapped term."}
        </p>
      )}
      <details>
        <summary>How papers are counted</summary>
        <p>
          Each PMID counts once. Study labels mix designs and subjects. Review publication types override
          inferred RCT labels unless the record also explicitly identifies a randomized trial. MeSH requires a
          term in at least two paragraphs. AI terms join MeSH by verified identifier. Unmatched terms keep a
          separate identity. A combined match can use a different source for each term.
        </p>
        <p>
          Reported results includes papers with at least one extracted numerical result from the current
          source. An empty extraction says nothing about the direction or significance of the findings. The
          badge on each paper shows how it matched. Trends reflect the indexed collection and can change with
          coverage. Shared papers alone cannot establish treatment effects.
        </p>
      </details>
      {hasAI && scope.results.length > 0 && (tab === "results" || selected.length > 0) && (
        <Comparison
          initialOutcomes={requestedSelection?.outcomes}
          chooseFirst={setPinned}
          ids={selected}
          toggle={toggle}
          clear={() => setPinned([])}
          first={scope.results.slice(0, 3).map((p) => p.pmid)}
        />
      )}
      <Notice resource={papers} label="Papers" />
      {rows?.length === 0 && <p className="tm-none">No papers in this selection.</p>}
      {papers.data?.key === key &&
        pageRows.map((p) => (
          <Paper
            key={p.pmid}
            p={p}
            paper={papers.data.byId.get(p.pmid)}
            deep={p.structured}
            pinned={selected.includes(p.pmid)}
            canPin={selected.length < 4}
            toggle={toggle}
            source={provenance(p, atlas, focus, peer, members)}
          />
        ))}
      <PageButtons page={current} change={setPage} total={Math.ceil((rows?.length || 0) / 5)} />
    </section>
  );
}

function Paper({ p, paper, deep, source, pinned, canPin, toggle }) {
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
      {p.resultCount > 0 && (
        <button
          className="tl-pin"
          aria-pressed={pinned}
          disabled={!canPin && !pinned}
          onClick={() => toggle(p.pmid)}
        >
          {pinned ? "✓ Selected" : "+ Compare"}
        </button>
      )}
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
