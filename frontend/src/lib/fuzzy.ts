export type FuzzyMatch = {
  score: number;
  indices: number[];
};

/**
 * Scores `query` against `text` using subsequence matching.
 * Rewards prefix matches, word/path-separator boundaries, and contiguous runs.
 */
export function fuzzyScore(query: string, text: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase();
  if (!q) {
    return { score: 0, indices: [] };
  }
  const t = text.toLowerCase();
  const indices: number[] = [];
  let qi = 0;
  let score = 0;
  let run = 0;

  for (let ti = 0; ti < t.length && qi < q.length; ti += 1) {
    if (t[ti] === q[qi]) {
      indices.push(ti);
      let bonus = 10;
      if (ti === 0) {
        bonus += 25;
      } else {
        const prev = text[ti - 1];
        if (prev === "\\" || prev === "/" || prev === " " || prev === "-" || prev === "_" || prev === ".") {
          bonus += 18;
        } else if (prev >= "a" && prev <= "z" && text[ti] >= "A" && text[ti] <= "Z") {
          bonus += 14;
        }
      }
      run += 1;
      bonus += run * 6;
      score += bonus;
      qi += 1;
    } else {
      run = 0;
      score -= 1;
    }
  }

  if (qi < q.length) {
    return null;
  }
  score -= Math.floor((text.length - q.length) * 0.25);
  return { score, indices };
}
