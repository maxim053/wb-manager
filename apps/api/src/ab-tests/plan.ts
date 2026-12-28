import { z } from 'zod';
import { wilson, Totals } from './calc';
import { moscowDate } from './rotation';
export const planSchema = z
  .object({
    first_day: z.iso.date(),
    start_hour: z.number().int().min(0).max(21).default(10),
    end_hour: z.number().int().min(3).max(24).default(22),
    budget: z.number().positive().max(100000000),
    max_days: z.number().int().min(2).max(20).default(5),
    min_impressions: z.number().int().min(1).max(100000000).default(400),
    min_lift_percent: z.number().min(0).max(1000).default(10),
    daily_impressions: z.number().int().min(1).max(100000000).default(2000),
    equal_conditions: z.literal(true),
  })
  .strict()
  .refine(
    (p) => p.end_hour - p.start_hour >= 3,
    'Окно должно длиться не менее трёх часов',
  );
export type PlanConfig = z.infer<typeof planSchema>;
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
export function windowAt(
  config: PlanConfig,
  strategy: string,
  count: number,
  now: Date,
) {
  const day = moscowDate(now),
    index = Math.floor(
      (Date.parse(day) - Date.parse(config.first_day)) / 86400000,
    );
  const days = strategy === 'daily' ? count : config.max_days;
  const hour = new Date(now.getTime() + 3 * 3600000).getUTCHours();
  return {
    day,
    index,
    days,
    inside:
      index >= 0 &&
      index < days &&
      hour >= config.start_hour &&
      hour < config.end_hour,
    ended: index >= days || (index === days - 1 && hour >= config.end_hour),
  };
}
export function nextPhoto(
  config: PlanConfig,
  strategy: string,
  ids: string[],
  now: Date,
  received: Record<string, number> = {},
  measuredDays?: Record<string, number>,
  todayReceived: Record<string, number> = {},
) {
  const w = windowAt(config, strategy, ids.length, now);
  if (!w.inside) return null;
  if (strategy === 'daily') return ids[w.index];
  const target = Math.max(config.daily_impressions, config.min_impressions);
  const dailyTarget = Math.min(
    target,
    (config.daily_impressions * (w.index + 1)) / ids.length,
  );
  const ordered = ids.map((_, i) => ids[(i + w.index) % ids.length]);
  return (
    ordered.find(
      (id) =>
        (received[id] || 0) < dailyTarget ||
        (measuredDays !== undefined &&
          (measuredDays[id] || 0) < 2 &&
          (todayReceived[id] || 0) < config.min_impressions),
    ) ?? null
  );
}
export function planResult(
  rows: Totals[],
  config: PlanConfig,
  strategy: string,
  days: Record<string, number>,
  finished: boolean,
  stopped = false,
) {
  const variants = rows.map((v) => ({
    ...v,
    ...wilson(v.clicks, v.impressions),
    measured_days: days[v.id] || 0,
  }));
  const ranked = [...variants].sort((a, b) => (b.ctr ?? -1) - (a.ctr ?? -1));
  const best = ranked[0],
    second = ranked[1];
  const enough =
    variants.length >= 2 &&
    variants.every(
      (v) =>
        v.impressions >= config.min_impressions &&
        (strategy !== 'impressions' ||
          (v.impressions >=
            Math.max(config.daily_impressions, config.min_impressions) &&
            v.measured_days >= 2)),
    );
  const separated =
    best &&
    ranked
      .slice(1)
      .every(
        (v) =>
          best.ci_low !== null && v.ci_high !== null && best.ci_low > v.ci_high,
      );
  const lift =
    second?.ctr === 0
      ? best?.ctr
        ? Infinity
        : 0
      : best?.ctr != null && second?.ctr != null
        ? ((best.ctr - second.ctr) / second.ctr) * 100
        : null;
  const winner =
    finished &&
    !stopped &&
    enough &&
    separated &&
    lift !== null &&
    lift >= config.min_lift_percent
      ? best.id
      : null;
  const status = stopped
    ? 'stopped'
    : !finished
      ? 'collecting'
      : !enough
        ? 'insufficient'
        : winner
          ? 'confirmed'
          : 'inconclusive';
  const reason = stopped
    ? 'Остановлен вручную. Победитель не выбирается.'
    : !finished
      ? 'Итог появится после завершения и возврата обложки.'
      : !enough
        ? 'Для части фотографий недостаточно показов или дней наблюдения.'
        : winner
          ? 'Достаточно данных, интервалы не пересекаются и нужный отрыв достигнут.'
          : 'Убедительного преимущества нет. Кандидатов стоит сравнить повторно.';
  return {
    variants,
    status,
    reason,
    winner_variant_id: winner,
    candidate_ids:
      !winner && finished && !stopped
        ? ranked
            .filter(
              (v) =>
                v.ci_high !== null &&
                (best.ci_low === null || v.ci_high >= best.ci_low),
            )
            .map((v) => v.id)
        : [],
    lift_percent: Number.isFinite(lift) ? lift : null,
    comparisons: [],
  };
}
