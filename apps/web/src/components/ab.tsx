'use client';
import { AssetImage } from './asset-image';
import { Badge, Icon, Table } from './ui';
import Link from 'next/link';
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
  compact = false,
}: {
  testId: string;
  variant: any;
  compact?: boolean;
}) {
  const [src, setSrc] = useState(variant.image_url || '');
  useEffect(() => {
    setSrc(variant.image_url || '');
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
  }, [testId, variant.id, variant.image_path, variant.image_url]);
  return src ? (
    <AssetImage
      src={src}
      alt={variant.label}
      style={{
        width: compact ? 48 : '100%',
        height: compact ? 60 : 180,
        objectFit: 'contain',
      }}
    />
  ) : (
    <span className="ab-no-photo">Нет фото</span>
  );
}

export const shortStrategy = (strategy: string) =>
  strategy === 'daily' ? 'По дням' : 'По показам';
export const formatCtr = (value: number | null | undefined) =>
  value == null
    ? '—'
    : value.toLocaleString('ru-RU', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }) + '%';
export function TestStatus({ status }: { status: string }) {
  const names: Record<string, string> = {
    draft: 'Черновик',
    scheduled: 'Запланирован',
    running: 'Идёт тест',
    paused: 'На паузе',
    restoring: 'Возврат обложки',
    needs_review: 'Нужна проверка',
    completed: 'Завершён',
    stopped: 'Остановлен',
    insufficient: 'Недостаточно данных',
  };
  return (
    <Badge
      tone={
        status === 'needs_review'
          ? 'danger'
          : status === 'completed'
            ? 'success'
            : ['running', 'scheduled'].includes(status)
              ? 'accent'
              : ['restoring', 'insufficient'].includes(status)
                ? 'warning'
                : 'neutral'
      }
    >
      {names[status] || '—'}
    </Badge>
  );
}
export function StrategyCards({
  value,
  onChange,
}: {
  value?: string;
  onChange?: (value: string) => void;
}) {
  const options = [
    {
      value: 'daily',
      title: 'Сравнить по дням',
      description: 'Каждый день — одна обложка, в одинаковые часы.',
      icon: 'ab_tests',
    },
    {
      value: 'impressions',
      title: 'Сравнить по показам',
      description: 'Выравниваем показы и чередуем фотографии в течение дня.',
      icon: 'sync',
    },
  ];
  return (
    <div className="ab-strategies">
      {options.map((o) => {
        const content = (
          <>
            <span className="module-icon">
              <Icon name={o.icon} />
            </span>
            <span>
              <strong>{o.title}</strong>
              <small>{o.description}</small>
            </span>
          </>
        );
        return onChange ? (
          <button
            className={'ab-strategy ' + (value === o.value ? 'selected' : '')}
            type="button"
            key={o.value}
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
          >
            {content}
          </button>
        ) : (
          <Link
            className="ab-strategy"
            key={o.value}
            href={'/ab-tests/new?strategy=' + o.value}
          >
            {content}
          </Link>
        );
      })}
    </div>
  );
}
export function Calculation({
  calc,
  testId,
  variants = [],
  finished = false,
}: {
  calc: any;
  testId: string;
  variants?: any[];
  finished?: boolean;
}) {
  if (!calc) return null;
  const winner = finished ? calc.winner_variant_id : null;
  return (
    <section className="panel">
      <h2>Результаты по фото</h2>
      <p className="ab-section-note">
        CTR — доля переходов от показов. Интервал отражает неопределённость
        оценки.
      </p>
      <div className={'ab-result-summary ' + (winner ? 'is-winner' : '')}>
        <Icon name={winner ? 'ab_tests' : 'grid'} />
        <div>
          <strong>
            {winner
              ? 'Выбран победитель: ' +
                calc.variants.find((v: any) => v.id === winner)?.label
              : !finished
                ? 'Собираем данные'
                : calc.status === 'stopped'
                  ? 'Тест остановлен'
                  : calc.status === 'insufficient'
                    ? 'Данных пока недостаточно'
                    : 'Однозначного победителя нет'}
          </strong>
          <small>
            {!finished
              ? 'Итог появится после завершения теста.'
              : calc.reason?.replaceAll(
                  'min_impressions',
                  'минимального числа показов',
                )}
          </small>
        </div>
      </div>
      <Table className="ab-results-table">
        <thead>
          <tr>
            <th>Фотография</th>
            <th>Показы</th>
            <th>Переходы</th>
            <th>CTR</th>
            <th>Интервал</th>
          </tr>
        </thead>
        <tbody>
          {calc.variants.map((v: any) => (
            <tr key={v.id} className={winner === v.id ? 'ab-winner-row' : ''}>
              <td>
                <div className="ab-photo-cell">
                  <VariantImage
                    testId={testId}
                    variant={variants.find((x) => x.id === v.id) || v}
                    compact
                  />
                  <span>
                    {v.label}
                    {winner === v.id && <small>Победитель</small>}
                    {calc.candidate_ids?.includes(v.id) && (
                      <small>Кандидат на повторный тест</small>
                    )}
                  </span>
                </div>
              </td>
              <td>
                {v.impressions ? v.impressions.toLocaleString('ru-RU') : '—'}
              </td>
              <td>{v.impressions ? v.clicks.toLocaleString('ru-RU') : '—'}</td>
              <td>
                <strong>{formatCtr(v.ctr)}</strong>
              </td>
              <td>
                {v.ci_low == null
                  ? '—'
                  : `${formatCtr(v.ci_low)} – ${formatCtr(v.ci_high)}`}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
