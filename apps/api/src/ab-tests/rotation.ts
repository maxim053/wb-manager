export const moscowDate = (date: Date) =>
  new Date(date.getTime() + 3 * 3600000).toISOString().slice(0, 10);
export function dayIndex(start: string, date: Date) {
  return Math.max(
    0,
    Math.floor(
      (Date.parse(moscowDate(date)) - Date.parse(start.slice(0, 10))) /
        86400000,
    ),
  );
}
export function quotas(
  start: string,
  date: Date,
  ids: string[],
  daily: number,
  received: Record<string, number> = {},
) {
  const day = dayIndex(start, date);
  return ids
    .map((id, i) => ({
      id,
      target: (daily * (day + 1)) / ids.length,
      remaining: (daily * (day + 1)) / ids.length - (received[id] ?? 0),
      order: (i - (day % ids.length) + ids.length) % ids.length,
    }))
    .sort((a, b) => a.order - b.order);
}
export function activeVariant(
  test: {
    start_date: string;
    strategy: string;
    daily_impressions?: number | null;
  },
  date: Date,
  variants: { id: string; sort_order: number }[],
  received: Record<string, number> = {},
) {
  const ordered = [...variants].sort(
    (a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id),
  );
  if (!ordered.length) throw new Error('No variants');
  if (test.strategy === 'daily')
    return ordered[dayIndex(test.start_date, date) % ordered.length];
  const q = quotas(
    test.start_date,
    date,
    ordered.map((v) => v.id),
    test.daily_impressions || 1000,
    received,
  );
  return ordered.find(
    (v) => v.id === (q.find((v) => v.remaining > 0) || q[0]).id,
  )!;
}
