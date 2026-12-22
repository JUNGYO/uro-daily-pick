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
export function makeAtlas({ terms, docs }) {
  const vocabulary = terms.map(([name, id, roots], i) => ({
    name,
    id,
    i,
    roots,
    key: norm(name),
    aliases: (synonyms[id] || "").split(" ").map(norm),
  }));
  const byId = new Map(vocabulary.map((t) => [t.id, t]));
  if (byId.size !== terms.length || !docs.length) throw new Error("Invalid index");
  const years = new Map(),
    designs = new Set(),
    seen = new Set();
  let tagged = 0;
  const papers = docs.map(([pmid, y, design, ids]) => {
    if (seen.has(pmid) || !Array.isArray(ids) || ids.some((i) => !Number.isInteger(i) || !vocabulary[i]))
      throw new Error("Invalid index");
    seen.add(pmid);
    const year = Number(y);
    years.set(year, 1 + (years.get(year) || 0));
    designs.add(design);
    if (ids.length) tagged++;
    return { pmid, year, design, ids: [...new Set(ids)] };
  });
  return {
    vocabulary,
    byId,
    papers,
    tagged,
    years: [...years].sort(([a], [b]) => a - b),
    designs: [...designs].sort(),
  };
}
export function inScope({ year, design }, { from, to, type }) {
  return year >= from && year <= to && (!type || design === type);
}
export function analyze(atlas, filters, focus, peer, members) {
  const counts = new Uint32Array(atlas.vocabulary.length);
  const paired = new Uint32Array(counts.length);
  const years = new Map(),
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
  return { ranked, counts, rows, matched, years };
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

export function comparePapers(matched, analysis, filters) {
  const textIds = new Set(matched.map((p) => p.pmid));
  const ai = analysis.docs
    .map(([pmid, year, design, structured]) => ({ pmid, year, design, structured }))
    .filter((p) => inScope(p, filters));
  const common = ai.filter((p) => textIds.has(p.pmid));
  return { ai, common, aiById: new Map(ai.map((p) => [p.pmid, p])) };
}
