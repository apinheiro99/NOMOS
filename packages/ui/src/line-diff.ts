export type DiffLine = { change: "same" | "gone" | "new"; text: string };

/** What turns `before` into `after`, line by line and in order, so a line moved or repeated shows. Longest common subsequence: templates are short. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split("\n"), b = after.split("\n");
  // common[i][j]: how many lines the rest of a from i and the rest of b from j still share.
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1) common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push({ change: "same", text: a[i] }); i += 1; j += 1; }
    else if (i < a.length && (j === b.length || common[i + 1][j] >= common[i][j + 1])) { out.push({ change: "gone", text: a[i] }); i += 1; }
    else { out.push({ change: "new", text: b[j] }); j += 1; }
  }
  return out;
}
