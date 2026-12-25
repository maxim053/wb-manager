'use client';
import { Table, StatusBadge } from './ui';
import { useAuth } from './auth';
export const statusLabels: Record<string, string> = {
  prepare_a: 'Подготовка A',
  changes_planned: 'Изменения запланированы',
  changes_made: 'Изменения внесены',
  observing: 'Наблюдение',
  ready_for_b: 'Готов к точке B',
  completed: 'Завершён',
  insufficient: 'Недостаточно данных',
};
export const metricLabels: Record<string, string> = {
  nm_id: 'Артикул WB',
  position: 'Позиция',
  price: 'Цена',
  rating: 'Рейтинг',
  reviews: 'Отзывы',
  orders: 'Заказы',
  shows: 'Показы',
  clicks: 'Клики',
  ctr: 'CTR',
  add_to_cart: 'Корзины',
  cart_conversion: 'Конверсия в корзину',
  buyout: 'Выкупы',
  delivery_days: 'Доставка, дней',
  name: 'Название',
  description: 'Описание',
  characteristics: 'Характеристики',
  period_from: 'Период с',
  period_to: 'Период по',
};
export function useCompare() {
  const auth = useAuth();
  return {
    ...auth,
    view:
      auth.user?.role === 'admin' ||
      auth.modules.some((m) => m.code === 'card_compare'),
    edit:
      auth.user?.role === 'admin' ||
      auth.modules.some((m) => m.code === 'card_compare' && m.level === 'edit'),
  };
}
export function ComparisonReport({ report }: { report: any }) {
  return (
    <section className="panel">
      <h2>Отчёт A → B</h2>
      <StatusBadge status={report.status} />
      <p>
        Период A: {report.days_a ?? '—'} дней · B: {report.days_b ?? '—'} дней
      </p>
      {report.warnings.map((w: string) => (
        <p className="error" key={w}>
          {w}
        </p>
      ))}
      {report.rows.map((r: any) => (
        <section key={r.nm_id}>
          <h3>
            {r.own ? 'Наш товар' : 'Конкурент'} · {r.nm_id}
          </h3>
          <div className="table-wrap">
            <Table>
              <thead>
                <tr>
                  <th>Метрика</th>
                  <th>A</th>
                  <th>B</th>
                  <th>Динамика</th>
                </tr>
              </thead>
              <tbody>
                {r.metrics.map((m: any) => (
                  <tr key={m.metric}>
                    <td>{metricLabels[m.metric]}</td>
                    <td>
                      {m.a === null
                        ? '—'
                        : Number(m.a).toLocaleString('ru-RU', {
                            maximumFractionDigits: 2,
                          })}
                    </td>
                    <td>
                      {m.b === null
                        ? '—'
                        : Number(m.b).toLocaleString('ru-RU', {
                            maximumFractionDigits: 2,
                          })}
                    </td>
                    <td>
                      {m.delta === null
                        ? '—'
                        : `${m.delta > 0 ? '+' : ''}${m.delta.toFixed(2)} ${m.unit}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          {r.tests &&
            Object.entries(r.tests).map(([k, t]: [string, any]) => (
              <p key={k}>
                {k === 'ctr' ? 'CTR' : 'Конверсия в корзину'}:{' '}
                {t.status === 'insufficient'
                  ? 'данных недостаточно'
                  : t.status === 'difference_detected'
                    ? 'различие обнаружено'
                    : 'значимое различие не обнаружено'}
                {t.p_value !== undefined
                  ? ` · p${t.p_value < 0.0001 ? '<0.0001' : '=' + t.p_value.toFixed(4)}`
                  : ''}
                {t.a?.ci_low !== undefined
                  ? ` · 95% Wilson: A ${t.a.ci_low.toFixed(2)}–${t.a.ci_high.toFixed(2)}%; B ${t.b.ci_low.toFixed(2)}–${t.b.ci_high.toFixed(2)}%`
                  : ''}
              </p>
            ))}
          <details>
            <summary>SEO: название, описание, характеристики</summary>
            {r.seo.map((s: any) => (
              <p key={s.field}>
                {metricLabels[s.field]}:{' '}
                {s.changed === null
                  ? 'Нет данных'
                  : s.changed
                    ? 'Изменено'
                    : 'Без изменений'}
                <br />
                A: {s.a ?? '—'}
                <br />
                B: {s.b ?? '—'}
              </p>
            ))}
          </details>
        </section>
      ))}
      <p>
        Наблюдательное сравнение не доказывает причинность. Коэффициент склейки
        не применяется.
      </p>
      {report.conclusion && (
        <p style={{ whiteSpace: 'pre-wrap' }}>{report.conclusion}</p>
      )}
      <p>Следующий шаг: {report.next_step || 'Не задан'}</p>
    </section>
  );
}

export function draftText(draft: any) {
  const metrics = (items: any[]) =>
    items
      .filter((m) => m.delta !== null)
      .map(
        (m) =>
          `${metricLabels[m.metric] || 'Показатель'}: ${m.delta > 0 ? '+' : ''}${Number(m.delta).toFixed(2)} ${m.unit}`,
      )
      .join('; ') || 'Нет сопоставимых данных';
  return [
    `Наш товар: ${metrics(draft.our_changes || [])}`,
    ...(draft.competitor_changes || []).map(
      (c: any) => `Конкурент ${c.nm_id}: ${metrics(c.metrics)}`,
    ),
    `Изменения: ${draft.actions}`,
    `Возможные причины: ${draft.explanations}`,
    `Ограничения: ${(draft.limitations || []).join(' ')}`,
    `Следующий шаг: ${draft.next_step}`,
  ].join('\n\n');
}
