// One document contributes at most once per term, including when several
// surface forms resolve to the same MeSH concept. Never infer AI hits from text.
const synonyms = {
  M0017834: "전립선암 prostate cancer",
  M0026444: "psa 전립선특이항원 전립선 특이 항원",
  M0332202: "방광암 bladder cancer",
  M0003442: "신세포암 신장암 rcc renal cell carcinoma kidney cancer",
  M0489822: "전립선비대증 bph",
  M0461241: "과민성방광 oab overactive bladder",
  M0022370: "요실금",
  M0011178: "발기부전",
  M0017824: "전립선절제술",
  M0024507: "신장이식",
  M0012008: "신장결석 kidney stones",
  M0022363: "요로결석",
  M0549887: "하부요로증상 luts",
};
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
// Join the two indexes before filtering or projecting. A local AI ID stays
// distinct even if its label happens to match a MeSH term.
export function makeAtlas({ terms, docs }, ai = null, corrections = new Map()) {
  const vocabulary = [],
    byId = new Map(),
    byPaper = new Map();
  function addTerm(name, id, roots) {
    if (!name || byId.has(id)) throw new Error("Invalid term");
    const t = {
      name,
      id,
      roots,
      i: vocabulary.length,
      key: norm(name),
      aliases: (synonyms[id] || "").split(" ").map(norm),
    };
    vocabulary.push(t);
    byId.set(id, t);
    return t;
  }
  for (const [name, id, roots] of terms) addTerm(name, id, roots);
  for (const [pmid, y, design, ids] of docs) {
    if (byPaper.has(pmid) || !Array.isArray(ids) || ids.some((i) => !Number.isInteger(i) || !vocabulary[i]))
      throw new Error("Invalid index");
    byPaper.set(pmid, { pmid, year: Number(y), design, ids: [...new Set(ids)], text: true });
  }
  for (const [pmid, year, design, structured, resultCount] of ai?.docs || []) {
    const p = byPaper.get(pmid) || { pmid, ids: [] };
    if (p.ai) throw new Error("Duplicate AI paper");
    // Live catalog metadata wins over an earlier text snapshot.
    Object.assign(p, {
      year: Number(year),
      design,
      structured,
      resultCount: structured && Number.isInteger(resultCount) ? resultCount : 0,
      ai: [],
      textSize: p.ids.length,
    });
    byPaper.set(pmid, p);
  }
  for (const [entity, mesh, name, pmids] of ai?.entities || []) {
    const id = mesh || "ai-" + entity;
    const term = byId.get(id) || addTerm(name, id, "");
    if (term.name !== name) term.aliases.push(norm(name));
    for (const pmid of pmids) {
      const p = byPaper.get(pmid);
      if (!p?.ai) throw new Error("Unknown AI paper");
      if (!p.ai.includes(term.i)) p.ai.push(term.i);
      if (!p.ids.includes(term.i)) p.ids.push(term.i);
    }
  }
  if (!byPaper.size) throw new Error("Empty index");
  const years = new Map(),
    designs = new Set();
  let tagged = 0;
  const papers = [...byPaper.values()].sort((a, b) => b.year - a.year);
  for (const p of papers) {
    if (p.design === "rct" && corrections.has(p.pmid)) p.design = corrections.get(p.pmid);
    years.set(p.year, 1 + (years.get(p.year) || 0));
    designs.add(p.design);
    if (p.ids.length) tagged++;
  }
  return {
    vocabulary,
    byId,
    papers,
    tagged,
    years: [...years].sort(([a], [b]) => a - b),
    designs: [...designs].sort(),
  };
}

export function provenance(p, atlas, focus, peer, members) {
  function matches(ids) {
    if (focus) return ids.includes(focus.i) && (!peer || ids.includes(peer.i));
    return !members || ids.some((i) => members.has(atlas.vocabulary[i].id));
  }
  const text = p.text && matches(p.ai ? p.ids.slice(0, p.textSize) : p.ids);
  const ai = p.ai && matches(p.ai);
  return text ? (ai ? "Both indexes" : "MeSH") : ai ? "AI" : "Combined";
}

// Without a term or community, membership describes document coverage.
// For a pair, each index must independently supply BOTH terms to count as both.
export function sourceGroups(papers, atlas, focus, peer, members) {
  const groups = { MeSH: [], "Both indexes": [], AI: [], Combined: [] };
  for (const p of papers) groups[provenance(p, atlas, focus, peer, members)].push(p);
  return groups;
}

// Compare disjoint sets within the same year and design filters. For a pair,
// subtract the pair from the first topic to avoid a change of reference cohort.
export function distinctiveTopics(scope, peer, clinical, page = 0, size = 7) {
  const selected = scope.matched.length;
  const rest = (peer ? scope.rows.length : scope.population) - selected;
  const topics = [];
  if (selected && rest) {
    for (const t of scope.ranked) {
      const n = scope.selected[t.i];
      if (t.id === peer?.id || n < 3 || (clinical && !isTopic(t))) continue;
      const other = (peer ? t.n : t.total) - n;
      const delta = 100 * (n / selected - other / rest);
      if (delta >= 0.01) topics.push({ t, n, other, delta });
    }
    topics.sort((a, b) => b.delta - a.delta || b.n - a.n || a.t.name.localeCompare(b.t.name));
  }
  const pages = Math.ceil(topics.length / size);
  const current = Math.max(0, Math.min(page, pages - 1));
  return {
    rows: topics.slice(current * size, (current + 1) * size),
    current,
    pages,
    total: topics.length,
    comparison: {
      n: [rest, selected],
      earlier: peer ? "First term without second" : "Other papers",
      later: "Selection",
    },
  };
}

export function inScope({ year, design }, { from, to, type }) {
  return year >= from && year <= to && (!type || design === type);
}
export function analyze(atlas, filters, focus, peer, members) {
  const counts = new Uint32Array(atlas.vocabulary.length);
  const paired = new Uint32Array(counts.length);
  const selected = peer ? new Uint32Array(counts.length) : paired;
  let population = 0;
  const years = new Map(),
    designs = new Map(),
    rows = [],
    matched = [];
  for (const p of atlas.papers) {
    if (!inScope(p, filters)) continue;
    population++;
    const inside = focus
      ? p.ids.includes(focus.i)
      : !members || p.ids.some((i) => members.has(atlas.vocabulary[i].id));
    for (const i of p.ids) {
      counts[i]++;
      if (inside) paired[i]++;
    }
    if (!inside) continue;
    rows.push(p);
    if (peer && !p.ids.includes(peer.i)) continue;
    matched.push(p);
    if (peer) for (const i of p.ids) selected[i]++;
    designs.set(p.design, 1 + (designs.get(p.design) || 0));
    years.set(p.year, 1 + (years.get(p.year) || 0));
  }
  const ranked = atlas.vocabulary
    .filter((t) => t !== focus && paired[t.i] > 0 && (focus || !members || members.has(t.id)))
    .map((t) => ({
      ...t,
      n: paired[t.i],
      total: counts[t.i],
      score: paired[t.i] / (rows.length + counts[t.i] - paired[t.i]),
    }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  return {
    ranked,
    population,
    selected,
    counts,
    rows,
    matched,
    years,
    designs: [...designs].sort((a, b) => b[1] - a[1]),
    detailed: matched.filter((p) => p.structured),
    results: matched.filter((p) => p.resultCount > 0),
    indexed: matched.filter((p) => p.ai),
  };
}

export function searchTerms(terms, query) {
  const q = norm(query);
  if (!q) return terms;
  const buckets = [[], [], []];
  for (const t of terms) {
    if (t.key === q || t.aliases.includes(q)) buckets[0].push(t);
    else if (t.key.startsWith(q)) buckets[1].push(t);
    else if (t.key.includes(q) || t.aliases.some((s) => s.includes(q))) buckets[2].push(t);
  }
  return buckets.flat();
}

// Review metadata can correct an RCT inferred from descriptions of cited trials.
// Preserve an explicit randomized publication type in ambiguous dual records.
export function reviewOverrides(papers) {
  const overrides = new Map();
  for (const { pmid, publication_types: types, mesh_terms: mesh } of papers) {
    if (!Array.isArray(types) || types.includes("Randomized Controlled Trial")) continue;
    if (Array.isArray(mesh) && mesh.some((s) => String(s).toLowerCase() === "randomized controlled trial"))
      continue;
    if (types.includes("Meta-Analysis")) overrides.set(pmid, "meta_analysis");
    else if (types.includes("Systematic Review") || types.includes("Review")) overrides.set(pmid, "review");
  }
  return overrides;
}

// Limit the highlighted rows, never the searchable graph or the paper denominator.
// C, D and E include diseases, drugs, biomarkers, diagnostics and procedures.
// Statistics and broad descriptors are still accessible under "All terms".
const methods = new Set([
  "techniques",
  "sample size",
  "sensitivity",
  "specificity",
  "body mass index",
  "measures",
  "risk factors",
  "treatment outcome",
  "incidence",
  "prevalence",
  "in vitro",
  "staining",
  "control groups",
  "logistic regression",
  "prospective studies",
  "medical records",
  "questionnaires",
  "retrospective studies",
  "survival analysis",
  "follow-up studies",
  "statistical significance",
  "confidence intervals",
  "case-control studies",
  "cohort studies",
  "research design",
  "proteins",
  "diagnostic techniques and procedures",
  "diagnosis",
  "therapy",
  "therapeutics",
  "surgery",
  "biomarkers",
  "methods",
  "data collection",
  "prognosis",
  "survival rate",
  "disease progression",
  "neoplasms",
  "complications",
  "patient selection",
  "recurrence",
  "risk assessment",
  "risk",
  "mortality",
  "time factors",
]);
export const isTopic = (t) => /[CDE]/.test(t.roots || "") && !methods.has(t.name.toLowerCase());

// Compare the same number of completed years on both sides, always with the
// current topic selection and design filters applied to denominators.
export function risingTerms(atlas, scope, filters, focus, peer, members, currentYear, clinical = true) {
  const end = Math.min(currentYear - 1, filters.to);
  const span = Math.min(3, Math.floor((end - filters.from + 1) / 2));
  if (span < 1) return null;
  const start = end - 2 * span + 1;
  const counts = [new Uint32Array(atlas.vocabulary.length), new Uint32Array(atlas.vocabulary.length)];
  const n = [0, 0];
  for (let y = start; y <= end; y++) if (!scope.years.get(y)) return null;
  for (const p of scope.matched) {
    if (p.year < start || p.year > end) continue;
    const period = Number(p.year >= start + span);
    n[period]++;
    for (const i of p.ids) counts[period][i]++;
  }
  const terms = [],
    falling = [];
  for (const t of atlas.vocabulary) {
    if (t === focus || t === peer || (!focus && members && !members.has(t.id)) || (clinical && !isTopic(t)))
      continue;
    const prev = counts[0][t.i],
      now = counts[1][t.i],
      delta = 100 * (now / n[1] - prev / n[0]);
    if (now >= 3 && delta >= 0.01) terms.push({ t, prev, now, delta });
    if (prev >= 3 && delta <= -0.01) falling.push({ t, prev, now, delta });
  }
  terms.sort((a, b) => b.delta - a.delta || b.now - a.now || a.t.name.localeCompare(b.t.name));
  falling.sort((a, b) => a.delta - b.delta || b.prev - a.prev || a.t.name.localeCompare(b.t.name));
  const range = (y) => (span === 1 ? String(y) : y + "–" + (y + span - 1));
  return {
    terms: terms.slice(0, 5),
    falling: falling.slice(0, 5),
    counts,
    n,
    earlier: range(start),
    later: range(start + span),
    start,
    end,
  };
}

// Split a range into contiguous periods. Every cell counts distinct papers.
// Periods with no indexed papers have no estimable share, including gaps.
export function landscape(scope, filters, peer, clinical, page = 0, size = 7) {
  const { from, to } = filters;
  const width = Math.ceil((to - from + 1) / 6);
  const periods = [];
  for (let year = from; year <= to; year += width)
    periods.push({ from: year, to: Math.min(year + width - 1, to), n: 0 });
  const topics = scope.ranked.filter(
    (t) => t.id !== peer?.id && scope.selected[t.i] && (!clinical || isTopic(t)),
  );
  if (peer) topics.sort((a, b) => scope.selected[b.i] - scope.selected[a.i] || a.name.localeCompare(b.name));
  const pages = Math.ceil(topics.length / size);
  const current = Math.max(0, Math.min(page, pages - 1));
  const rows = topics
    .slice(current * size, (current + 1) * size)
    .map((t) => ({ t, n: scope.selected[t.i], counts: periods.map(() => 0) }));
  const index = new Map(rows.map((r) => [r.t.i, r]));
  for (const p of scope.matched) {
    const period = Math.floor((p.year - from) / width);
    periods[period].n++;
    for (const i of p.ids) {
      const row = index.get(i);
      if (row) row.counts[period]++;
    }
  }
  return { periods, rows, pages, current, total: topics.length };
}

export function yearlyShares(scope, trend) {
  if (!trend) return [];
  const series = [...trend.terms, ...trend.falling].map((row) => ({
    ...row,
    values: Array(trend.end - trend.start + 1).fill(0),
  }));
  const byId = new Map(series.map((row) => [row.t.i, row]));
  for (const p of scope.matched) {
    if (p.year < trend.start || p.year > trend.end) continue;
    for (const i of p.ids) {
      const row = byId.get(i);
      if (row) row.values[p.year - trend.start]++;
    }
  }
  return series.map((row) => ({
    ...row,
    values: row.values.map((n, i) => (100 * n) / scope.years.get(trend.start + i)),
  }));
}
