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
export function makeAtlas({ terms, docs }, ai = null) {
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

export function inScope({ year, design }, { from, to, type }) {
  return year >= from && year <= to && (!type || design === type);
}
export function analyze(atlas, filters, focus, peer, members) {
  const counts = new Uint32Array(atlas.vocabulary.length);
  const paired = new Uint32Array(counts.length);
  const years = new Map(),
    designs = new Map(),
    rows = [],
    matched = [];
  for (const p of atlas.papers) {
    if (!inScope(p, filters)) continue;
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

// Share of the selected papers, over two equal, completed calendar windows.
// Require an observed denominator in every year and leave missing periods blank.
export function risingTerms(atlas, scope, filters, focus, peer, members, currentYear) {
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
  const terms = [];
  for (const t of atlas.vocabulary) {
    if (t === focus || t === peer || (!focus && members && !members.has(t.id))) continue;
    const prev = counts[0][t.i],
      now = counts[1][t.i],
      delta = 100 * (now / n[1] - prev / n[0]);
    if (now >= 3 && delta >= 0.01) terms.push({ t, prev, now, delta });
  }
  terms.sort((a, b) => b.delta - a.delta || b.now - a.now || a.t.name.localeCompare(b.t.name));
  const range = (y) => (span === 1 ? String(y) : y + "–" + (y + span - 1));
  return { terms: terms.slice(0, 4), n, earlier: range(start), later: range(start + span) };
}
