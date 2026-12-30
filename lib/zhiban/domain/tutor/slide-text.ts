// Only visible data fields from published slides. Never traverse notes, HTML render caches or actions.
export function structuredSlideText(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const e = value as { type?: string; latex?: unknown; data?: unknown };
  const safe = (x: unknown): x is string =>
    typeof x === 'string' && x.length <= 2048 && !/[<>\u0000]/u.test(x);
  if (e.type === 'latex' && safe(e.latex)) return '公式原文 ' + e.latex;
  if (e.type === 'table' && Array.isArray(e.data) && e.data.length <= 100) {
    const rows: string[] = [];
    for (const row of e.data) {
      if (!Array.isArray(row) || row.length > 32 || !row.every((c) => safe(c?.text))) return '';
      rows.push(row.map((c) => c.text).join(' | '));
    }
    return rows.join('\n');
  }
  if (e.type === 'chart' && e.data && typeof e.data === 'object') {
    const { labels, legends, series } = e.data as Record<string, unknown>;
    if (
      !Array.isArray(labels) ||
      !labels.length ||
      labels.length > 100 ||
      !labels.every(safe) ||
      !Array.isArray(legends) ||
      !legends.every(safe) ||
      !Array.isArray(series) ||
      series.length > 16 ||
      series.length !== legends.length ||
      !series.every(
        (row) => Array.isArray(row) && row.length === labels.length && row.every(Number.isFinite),
      )
    )
      return '';
    return series
      .map(
        (row: number[], i: number) =>
          legends[i] + '：' + row.map((n, j) => labels[j] + ' ' + n).join('，'),
      )
      .join('\n');
  }
  return '';
}
