'use client';
import { StatusBadge } from './ui';
import { useEffect, useState } from 'react';
import { useAuth } from './auth';
export const statusNames: Record<string, string> = {
  draft: 'Черновик',
  running: 'Запущен',
  paused: 'Пауза',
  completed: 'Завершён',
  insufficient: 'Недостаточно данных',
  preliminary: 'Предварительно',
  limited: 'Ограниченный результат',
  confirmed: 'Подтверждён статистически',
  pending: 'Ожидает загрузки',
  uploaded: 'Загружено',
  failed: 'Ошибка загрузки',
  skipped: 'Пропущено — наблюдение',
};
export const strategyName = (s: string) =>
  s === 'daily'
    ? 'Последовательное сравнение по дням'
    : 'Ротация по квотам показов';
export function useAbAccess() {
  const { user, modules, ...rest } = useAuth();
  return {
    ...rest,
    user,
    modules,
    view: user?.role === 'admin' || modules.some((m) => m.code === 'ab_tests'),
    edit:
      user?.role === 'admin' ||
      modules.some((m) => m.code === 'ab_tests' && m.level === 'edit'),
  };
}
export function VariantImage({
  testId,
  variant,
}: {
  testId: string;
  variant: any;
}) {
  const [src, setSrc] = useState(variant.image_url || '');
  useEffect(() => {
    if (!variant.image_path) return;
    const controller = new AbortController();
    let url = '';
    fetch(
      (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3100/api') +
        `/ab-tests/${testId}/variants/${variant.id}/image`,
      {
        headers: {
          Authorization: `Bearer ${sessionStorage.getItem('accessToken')}`,
        },
        signal: controller.signal,
      },
    )
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.blob();
      })
      .then((b) => {
        url = URL.createObjectURL(b);
        setSrc(url);
      })
      .catch(() => {});
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [testId, variant.id, variant.image_path]);
  return src ? (
    <img
      src={src}
      alt={variant.label}
      style={{ width: '100%', height: 180, objectFit: 'contain' }}
    />
  ) : (
    <p>Изображение не загружено</p>
  );
}
export function Calculation({ calc }: { calc: any }) {
  if (!calc) return null;
  return (
    <section className="panel">
      <h2>CTR и интервалы Уилсона</h2>
      <StatusBadge status={calc.status} />
      <p>{calc.reason}</p>
      {calc.variants.map((v: any) => (
        <div key={v.id} style={{ margin: '18px 0' }}>
          <b>
            {v.label}: {v.ctr === null ? '—' : v.ctr.toFixed(2) + '%'}
          </b>
          <small>
            {v.impressions} показов · {v.clicks} кликов ·{' '}
            {v.ci_low === null
              ? 'Нет интервала'
              : `${v.ci_low.toFixed(2)}–${v.ci_high.toFixed(2)}%`}
          </small>
          {v.ci_low !== null && (
            <div
              aria-label={`Интервал ${v.label}`}
              style={{
                height: 12,
                background: '#ece7f7',
                position: 'relative',
                marginTop: 8,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  height: 12,
                  background: 'var(--accent-2)',
                  left: v.ci_low + '%',
                  width: Math.max(0.3, v.ci_high - v.ci_low) + '%',
                }}
              />
            </div>
          )}
        </div>
      ))}
      {calc.winner_variant_id && (
        <p>
          <b>
            Победитель:{' '}
            {
              calc.variants.find((v: any) => v.id === calc.winner_variant_id)
                ?.label
            }
          </b>
        </p>
      )}
      {calc.comparisons.map((c: any) => (
        <p key={c.b}>
          Разница CTR: {c.difference_pp?.toFixed(2) ?? '—'} п.п. ·{' '}
          {c.overlap ? 'Интервалы пересекаются' : 'Без пересечения'}
        </p>
      ))}
    </section>
  );
}
