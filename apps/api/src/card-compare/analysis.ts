import { wilson } from '../ab-tests/calc';
import { numericFields, dateValue } from './parser';
const n = (v: any) => (v === null || v === undefined ? null : Number(v));
function period(from: any, to: any) {
  const a = dateValue(from),
    b = dateValue(to);
  return a && b ? (Date.parse(b) - Date.parse(a)) / 86400000 + 1 : null;
}
export function delta(a: number | null, b: number | null, percentage = false) {
  if (a === null || b === null) return null;
  return percentage ? b - a : a === 0 ? null : ((b - a) / a) * 100;
}
function erf(x: number) {
  const sign = x < 0 ? -1 : 1;
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  return (
    sign *
    (1 -
      ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
        t +
        0.254829592) *
        t *
        Math.exp(-x * x))
  );
}
export function proportion(
  a: number | null,
  na: number | null,
  b: number | null,
  nb: number | null,
  min = 1000,
) {
  if (
    a === null ||
    b === null ||
    na === null ||
    nb === null ||
    na <= 0 ||
    nb <= 0 ||
    a > na ||
    b > nb ||
    a < 0 ||
    b < 0
  )
    return {
      status: 'insufficient',
      reason: 'Нет корректных числителя и знаменателя',
    };
  const ca = wilson(a, na),
    cb = wilson(b, nb);
  if (na < min || nb < min || Math.min(a, b, na - a, nb - b) < 5)
    return {
      status: 'insufficient',
      a: ca,
      b: cb,
      reason:
        'Малая выборка: нужны достаточные объёмы и минимум 5 успехов/неуспехов',
    };
  const p = (a + b) / (na + nb),
    se = Math.sqrt(p * (1 - p) * (1 / na + 1 / nb));
  const z = se ? (b / nb - a / na) / se : 0;
  const p_value = 1 - erf(Math.abs(z) / Math.sqrt(2));
  return {
    status: p_value < 0.05 ? 'difference_detected' : 'not_significant',
    a: ca,
    b: cb,
    z,
    p_value,
    reason: 'Наблюдательное сравнение, не доказательство причинности',
  };
}
export function analyze(
  c: any,
  items: any[],
  competitors: any[] = [],
  files: any[] = [],
) {
  const warnings: string[] = [];
  const daysA = period(c.period_a_from, c.period_a_to),
    daysB = period(c.period_b_from, c.period_b_to);
  const comparable =
    daysA !== null && daysB !== null && daysA > 0 && daysA === daysB;
  if (!comparable)
    warnings.push(
      daysA && daysB
        ? 'Длины периодов A и B различаются: динамика не рассчитана'
        : 'Задайте полные периоды A и B для сравнения',
    );
  const excluded = new Set(
    competitors.filter((x) => x.is_excluded).map((x) => x.nm_id),
  );
  const ids = [...new Set([c.nm_id, ...items.map((x) => x.nm_id)])]
    .filter(Boolean)
    .filter((id) => !excluded.has(id));
  const fileMap = new Map(files.map((f) => [f.id, f]));
  const rows = ids.map((nm_id) => {
    const pick = (side: string) => {
      let candidates = items.filter(
        (x) => x.nm_id === nm_id && x.side === side,
      );
      const from = c[`period_${side}_from`],
        to = c[`period_${side}_to`];
      if (from && to)
        candidates = candidates.filter((x) => {
          const f = fileMap.get(x.file_id);
          return (
            !f ||
            (dateValue(f.period_from) === dateValue(from) &&
              dateValue(f.period_to) === dateValue(to))
          );
        });
      if (candidates.length > 1)
        warnings.push(
          `${nm_id}, ${side.toUpperCase()}: несколько замеров за период; выбран последний, объёмы не суммируются`,
        );
      return candidates.sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime() ||
          String(b.id).localeCompare(String(a.id)),
      )[0];
    };
    const a = pick('a'),
      b = pick('b');
    const val = (r: any, k: string) => {
      if (!r) return null;
      if (k === 'ctr' && (n(r.shows) ?? 0) > 0 && n(r.clicks) !== null)
        return (n(r.clicks)! / n(r.shows)!) * 100;
      if (
        k === 'cart_conversion' &&
        (n(r.clicks) ?? 0) > 0 &&
        n(r.add_to_cart) !== null
      )
        return (n(r.add_to_cart)! / n(r.clicks)!) * 100;
      return n(r[k]);
    };
    const metrics = numericFields.map((metric) => ({
      metric,
      a: val(a, metric),
      b: val(b, metric),
      delta: comparable
        ? delta(
            val(a, metric),
            val(b, metric),
            ['ctr', 'cart_conversion'].includes(metric),
          )
        : null,
      unit: ['ctr', 'cart_conversion'].includes(metric) ? 'п.п.' : '%',
    }));
    const tests = comparable
      ? {
          ctr: proportion(n(a?.clicks), n(a?.shows), n(b?.clicks), n(b?.shows)),
          cart: proportion(
            n(a?.add_to_cart),
            n(a?.clicks),
            n(b?.add_to_cart),
            n(b?.clicks),
            100,
          ),
        }
      : null;
    const seo = ['name', 'description', 'characteristics'].map((field) => ({
      field,
      a: a?.raw?.[field] ?? null,
      b: b?.raw?.[field] ?? null,
      changed:
        a?.raw?.[field] !== undefined && b?.raw?.[field] !== undefined
          ? a.raw[field] !== b.raw[field]
          : null,
    }));
    return {
      nm_id,
      own: nm_id === c.nm_id,
      a_file_id: a?.file_id,
      b_file_id: b?.file_id,
      metrics,
      tests,
      seo,
      has_a: !!a,
      has_b: !!b,
    };
  });
  const own = rows.find((x) => x.own);
  const status =
    !own?.has_a ||
    !own?.has_b ||
    !comparable ||
    own.tests?.ctr.status === 'insufficient'
      ? 'insufficient'
      : 'ready';
  if (!own?.has_a)
    warnings.push('Нет точки A: новинка или отсутствует исходный замер');
  if (!own?.has_b) warnings.push('Нет точки B за выбранный период');
  const draft = {
    our_changes: own?.metrics.filter((x) => x.delta !== null) ?? [],
    competitor_changes: rows
      .filter((x) => !x.own)
      .map((x) => ({ nm_id: x.nm_id, metrics: x.metrics })),
    actions: c.changes || 'Изменения не описаны',
    explanations:
      'Сезонность, реклама, цена и изменения конкурентов могут влиять на результат.',
    limitations: [
      ...new Set(warnings),
      'Наблюдательные данные не доказывают причинность. Коэффициент склейки не применяется.',
    ],
    next_step:
      c.next_step || 'Проверить сопоставимость и собрать следующий замер.',
  };
  return {
    status,
    days_a: daysA,
    days_b: daysB,
    comparable,
    warnings: [...new Set(warnings)],
    rows,
    draft,
    conclusion: c.conclusion,
    next_step: c.next_step,
  };
}
