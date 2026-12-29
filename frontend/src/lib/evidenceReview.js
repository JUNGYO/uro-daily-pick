import { isTopic } from "./termAtlas";

const text = (v) =>
  String(v ?? "")
    .trim()
    .replace(/\s+/g, " ");
const unknown =
  /^(unknown|unspecified|not[ _](reported|extracted|available|specified|applicable)|n\/?a|none|[-–—])$/i;
const known = (v) => text(v) !== "" && !unknown.test(text(v));
const ratios = new Set(["HR", "OR", "RR"]);
const differences = new Set(["MD", "SMD"]);
const numeric = (v) =>
  /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text(v)) && Number.isFinite(Number(v));

export const levels = [
  ["synthesis", "Systematic review / meta-analysis"],
  ["trial", "Randomized trial"],
  ["controlled", "Other controlled trial"],
  ["observational", "Observational study"],
  ["case", "Case report"],
  ["other", "Other or unclassified"],
  ["flagged", "Integrity flag"],
];

export function methodGroup(p) {
  if (["rct", "meta_analysis"].includes(p.design)) return "trial";
  if (["prospective", "retrospective", "epidemiology"].includes(p.design)) return "cohort";
  return "other";
}

export function gapTopics(scope, peer) {
  const top = scope.ranked
    .filter((t) => t.id !== peer?.id && isTopic(t) && scope.selected[t.i] >= 3)
    .sort((a, b) => scope.selected[b.i] - scope.selected[a.i] || a.name.localeCompare(b.name))
    .slice(0, 50)
    .map((t) => ({ t, n: scope.selected[t.i], trial: 0, indexed: 0, reported: 0 }));
  const byId = new Map(top.map((row) => [row.t.i, row]));
  for (const p of scope.matched)
    for (const i of p.ids) {
      const row = byId.get(i);
      if (!row) continue;
      row.trial += Number(methodGroup(p) === "trial");
      row.indexed += Number(!!p.ai);
      row.reported += Number(p.resultCount > 0);
    }
  return top;
}

export function reviewIndex(index) {
  const byId = new Map();
  for (const [pmid, design, fields, results] of index.docs) {
    if (
      byId.has(pmid) ||
      !levels.some(([key]) => key === design) ||
      !Array.isArray(fields) ||
      (results !== null && !Array.isArray(results))
    )
      throw Error("Invalid review index");
    byId.set(pmid, { design, fields, results });
  }
  return byId;
}

const context = ["outcome", "comparison", "population", "timepoint", "adjustment"];
function hasInterval(r) {
  return !(
    ![r.estimate, r.ci_low, r.ci_high, r.ci_level].every(numeric) ||
    +r.ci_level <= 0 ||
    +r.ci_level >= 100 ||
    +r.ci_low > +r.estimate ||
    +r.ci_high < +r.estimate ||
    (ratios.has(r.measure) && +r.ci_low <= 0)
  );
}
export function classify(r) {
  const ratio = ratios.has(r.measure);
  if (!ratio && !differences.has(r.measure)) return "Other measure";
  if (!hasInterval(r)) return "No usable interval";
  if (
    !context.every((k) => known(r[k])) ||
    !["adjusted", "unadjusted"].includes(r.adjustment) ||
    (r.measure === "MD" && !known(r.unit))
  )
    return "Incomplete context";
  return "Complete";
}

export function reviewSelection(scope, byId) {
  const samples = new Map(levels.map(([key]) => [key, []]));
  const missing = [],
    values = [],
    allResults = [],
    issues = new Map();
  const counts = { size: 0, limitations: 0, follow: 0, complete: 0 };
  for (const p of scope.indexed) {
    const record = byId.get(p.pmid);
    if (!record || !!record.results !== !!p.structured || (record.results?.length || 0) !== p.resultCount) {
      missing.push(p);
      continue;
    }
    samples.get(record.design).push(p);
    if (record.design === "flagged") continue;
    const { fields, results } = record;
    counts.size += Number(fields.includes("sample_size"));
    counts.limitations += Number(fields.includes("limitation"));
    counts.follow += Number(fields.includes("follow_up"));
    for (const r of results || []) {
      const reason = classify(r);
      const item = { ...r, pmid: p.pmid, year: p.year, design: record.design, reason };
      allResults.push(item);
      if (reason === "Complete") values.push(item);
      else issues.set(reason, (issues.get(reason) || 0) + 1);
    }
  }
  const groups = new Map();
  for (const r of values) {
    // Keep labels, reference direction, units and follow-up intact. No fuzzy matches.
    const key = JSON.stringify([r.measure, ...context.map((k) => text(r[k])), text(r.unit), +r.ci_level]);
    if (!groups.has(key)) groups.set(key, new Map());
    const studies = groups.get(key);
    // Repeated estimates with identical labels in one report are ambiguous.
    studies.set(r.pmid, studies.has(r.pmid) ? null : r);
  }
  const comparisons = [];
  for (const studies of groups.values()) {
    const rows = [...studies.values()].filter(Boolean);
    if (rows.length < 2) continue;
    const ref = ratios.has(rows[0].measure) ? 1 : 0;
    const below = rows.find((r) => +r.ci_high < ref);
    const above = rows.find((r) => +r.ci_low > ref);
    const down = below || rows.find((r) => +r.estimate < ref);
    const up = above || rows.find((r) => +r.estimate > ref);
    const level = below && above ? 2 : down && up ? 1 : 0;
    const examples = [...new Set([down, up, ...rows].filter(Boolean))].slice(0, 4);
    comparisons.push({ level, rows, ref, examples });
  }
  comparisons.sort((a, b) => b.level - a.level || b.rows.length - a.rows.length);
  counts.complete = values.length;
  return { samples, missing, counts, allResults, issues, comparisons };
}

// These bundles are a reading list only. Matching a label does not imply comparability.
export function outcomeProfiles(review) {
  const groups = new Map();
  for (const r of review.allResults) {
    if (!known(r.outcome) || !known(r.measure)) continue;
    const key = JSON.stringify([text(r.outcome), r.measure]);
    if (!groups.has(key))
      groups.set(key, {
        key,
        outcome: text(r.outcome),
        measure: r.measure,
        papers: new Map(),
        rows: [],
        intervals: 0,
        matched: 0,
        signals: 0,
      });
    const group = groups.get(key);
    group.rows.push(r);
    group.papers.set(r.pmid, r.design);
    if (hasInterval(r)) group.intervals++;
  }
  for (const { rows, level } of review.comparisons) {
    const group = groups.get(JSON.stringify([text(rows[0].outcome), rows[0].measure]));
    group.matched++;
    if (level) group.signals++;
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.signals - a.signals ||
      b.matched - a.matched ||
      b.papers.size - a.papers.size ||
      a.outcome.localeCompare(b.outcome),
  );
}

// Reading lists only. Never infer effect direction from non-equivalent contrasts.
export function reviewLeads(review) {
  return outcomeProfiles(review)
    .filter(
      (p) => (ratios.has(p.measure) || differences.has(p.measure)) && p.papers.size >= 2 && p.matched === 0,
    )
    .map((p) => {
      const coverage = [
        ["comparison", "Comparison"],
        ["population", "Population"],
        ["timepoint", "Timing"],
        ["adjustment", "Adjustment"],
      ].map(([k, label]) => {
        const count = new Set(p.rows.filter((r) => known(r[k])).map((r) => r.pmid)).size;
        return { label, count };
      });
      const examples = new Map();
      const score = (r) => context.filter((k) => known(r[k])).length + Number(hasInterval(r));
      for (const r of p.rows) {
        const previous = examples.get(r.pmid);
        if (!previous || score(previous) < score(r)) examples.set(r.pmid, r);
      }
      return {
        ...p,
        coverage,
        examples: [...examples.values()].sort((a, b) => score(b) - score(a) || b.year - a.year).slice(0, 4),
      };
    });
}
