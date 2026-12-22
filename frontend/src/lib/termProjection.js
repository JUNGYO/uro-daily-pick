// Sparse weighted projection of the paper-term incidence matrix.
// Build one adjacency row at a time, avoiding millions of JS edge objects.
export function termPartitions(rows, size, resolution = 1.5) {
  const papers = Array.from({ length: size }, () => []);
  rows.forEach((row, p) => {
    for (const id of row) papers[id].push(p);
  });
  let degree = new Float64Array(size);
  const sums = new Uint32Array(size);
  function pack(write) {
    const keys = [];
    write((key, n) => {
      if (!sums[key]) keys.push(key);
      sums[key] += n;
    });
    const buf = new Uint32Array(2 * keys.length);
    keys.forEach((id, i) => {
      buf[2 * i] = id;
      buf[2 * i + 1] = sums[id];
      sums[id] = 0;
    });
    return buf;
  }
  let graph = papers.map((docs, i) =>
    pack((add) => {
      for (const p of docs) {
        const row = rows[p];
        degree[i] += row.length - 1;
        for (const id of row) if (id !== i) add(id, 1);
      }
    }),
  );
  const mass = degree.reduce((acc, n) => acc + n, 0),
    levels = [];
  for (let step = 0; mass && step < 30; step++) {
    const n = graph.length;
    const labels = Int32Array.from({ length: n }, (_, i) => i);
    const total = degree.slice(),
      targets = new Int32Array(n);
    for (let pass = 0; pass < 100; pass++) {
      let changed = false;
      for (let i = 0; i < n; i++) {
        const current = labels[i],
          row = graph[i],
          k = degree[i];
        let count = 0;
        for (let j = 0; j < row.length; j += 2) {
          const id = labels[row[j]];
          if (!sums[id]) targets[count++] = id;
          sums[id] += row[j + 1];
        }
        total[current] -= k;
        const removal = -sums[current] + (resolution * total[current] * k) / mass;
        let best = current,
          gain = 2e-10;
        for (let j = 0; j < count; j++) {
          const id = targets[j];
          const trial = removal + sums[id] - (resolution * total[id] * k) / mass;
          if (trial > gain + 1e-10 || (best !== current && Math.abs(trial - gain) <= 1e-10 && id < best)) {
            best = id;
            gain = trial;
          }
          sums[id] = 0;
        }
        labels[i] = best;
        total[best] += k;
        if (current !== best) changed = true;
      }
      if (!changed) break;
    }
    // Split disconnected components and retain zero-degree terms.
    const level = [],
      parent = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      if (parent[i] !== -1) continue;
      const group = [i];
      parent[i] = level.length;
      for (let a = 0; a < group.length; a++) {
        const row = graph[group[a]];
        for (let j = 0; j < row.length; j += 2) {
          const v = row[j];
          if (parent[v] === -1 && labels[v] === labels[i]) {
            parent[v] = level.length;
            group.push(v);
          }
        }
      }
      level.push(group.sort((a, b) => a - b));
    }
    if (level.length === n) break;
    levels.push(level);
    // Degrees include internal edges at every level. Self loops do not
    // contribute to the gain of moving a community as a unit.
    graph = level.map((g, i) =>
      pack((add) => {
        for (const id of g) {
          const row = graph[id];
          for (let j = 0; j < row.length; j += 2) {
            const other = parent[row[j]];
            if (other !== i) add(other, row[j + 1]);
          }
        }
      }),
    );
    degree = Float64Array.from(level, (g) => g.reduce((v, id) => v + degree[id], 0));
  }
  return levels;
}
// Re-project within large terminal communities. Recompute on their own paper
// memberships so each level can expose its internal structure.
export function termHierarchy(rows, size) {
  function split(papers, original, depth) {
    if (!depth && !original.length) return [];
    if (original.length <= 80 || depth >= 10) return original;
    const levels = termPartitions(papers, original.length);
    let groups = original.map((_, i) => [i]);
    for (const level of levels) {
      const previous = groups;
      groups = level.map((g) => g.flatMap((i) => previous[i]));
    }
    if (groups.length === 1 && levels.length > 1) groups = levels[0];
    if (groups.length <= 1) return original;
    const groupIndex = new Uint32Array(original.length),
      position = new Uint32Array(original.length);
    const nested = groups.map(() => []);
    groups.forEach((g, i) =>
      g.forEach((k, j) => {
        groupIndex[k] = i;
        position[k] = j;
      }),
    );
    const buckets = groups.map(() => []);
    for (const paper of papers) {
      const touched = [];
      for (const k of paper) {
        const i = groupIndex[k];
        if (groups[i].length <= 80) continue;
        if (!buckets[i].length) touched.push(i);
        buckets[i].push(position[k]);
      }
      for (const i of touched) {
        if (buckets[i].length > 1) nested[i].push(buckets[i]);
        buckets[i] = [];
      }
    }
    return groups.map((g, i) =>
      g.length === 1
        ? original[g[0]]
        : split(
            nested[i],
            g.map((k) => original[k]),
            depth + 1,
          ),
    );
  }
  return split(
    rows,
    Array.from({ length: size }, (_, i) => i),
    0,
  );
}
