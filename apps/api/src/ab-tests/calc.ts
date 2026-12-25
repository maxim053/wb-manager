export interface Totals {
  id: string;
  label: string;
  impressions: number;
  clicks: number;
  spend?: number;
  orders?: number;
}
export function wilson(clicks: number, n: number, z = 1.96) {
  if (!n) return { ctr: null, ci_low: null, ci_high: null };
  const p = clicks / n,
    d = 1 + (z * z) / n,
    center = (p + (z * z) / (2 * n)) / d,
    half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return {
    ctr: p * 100,
    ci_low: Math.max(0, center - half) * 100,
    ci_high: Math.min(1, center + half) * 100,
  };
}
export function calculate(
  rows: Totals[],
  min = 1000,
  z = 1.96,
  threshold = 0.5,
) {
  const variants = rows.map((v) => ({
    ...v,
    ...wilson(v.clicks, v.impressions, z),
  }));
  const ranked = [...variants].sort((a, b) => (b.ctr ?? -1) - (a.ctr ?? -1));
  const best = ranked[0];
  const comparisons = ranked.slice(1).map((v) => ({
    a: best.id,
    b: v.id,
    difference_pp:
      best.ctr === null || v.ctr === null ? null : best.ctr - v.ctr,
    overlap:
      best.ci_low === null || v.ci_high === null || best.ci_low <= v.ci_high,
  }));
  let status = 'insufficient';
  let reason =
    'Нужно минимум два варианта и минимальное число показов для каждого.';
  if (variants.length >= 2 && variants.every((v) => v.impressions >= min)) {
    if (
      comparisons.some(
        (c) =>
          c.overlap || c.difference_pp === null || c.difference_pp < threshold,
      )
    ) {
      status = 'preliminary';
      reason = 'Интервалы пересекаются или отрыв ниже порога.';
    } else if (variants.some((v) => v.impressions < min * 2)) {
      status = 'limited';
      reason =
        'Для подтверждения нужно не менее 2 × min_impressions на вариант.';
    } else {
      status = 'confirmed';
      reason = 'Интервалы не пересекаются, отрыв и объём выборки достигнуты.';
    }
  }
  return {
    variants,
    comparisons,
    status,
    reason,
    winner_variant_id: status === 'confirmed' ? best.id : null,
  };
}
