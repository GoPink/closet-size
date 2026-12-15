export function compareSizes(table, measurements) {
  const keys = table.keys.filter((key) => Number.isFinite(measurements[key]));
  let best = null;
  const rows = table.rows.map((row) => {
    const diffs = Object.fromEntries(keys.map((key) => [key, Number.isFinite(row.values[key])
      ? Math.round((row.values[key] - measurements[key]) * 10) / 10 : null]));
    const compared = Object.values(diffs).filter(Number.isFinite);
    const count = compared.length;
    const score = count ? compared.reduce((sum, diff) => sum + Math.abs(diff), 0) / count : null;
    const result = { ...row, diffs, count, score };
    // 비교할 수 있는 항목 수가 같을 때 평균 차이로 결정한다. 동점은 원본 순서다.
    if (count && (!best || count > best.count || (count === best.count && score < best.score))) best = result;
    return result;
  });
  return { keys, rows, best };
}
