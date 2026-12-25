'use client';
import {
  Card,
  KpiCard,
  PageHeader,
  Icon,
  Badge,
  SyncStatus,
  ErrorState,
  Spinner,
  EmptyState,
} from '../components/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Shell } from '../components/shell';
import { paths, useAuth } from '../components/auth';
const descriptions: Record<string, string> = {
  products: 'Ассортимент, карточки и актуальные данные WB.',
  ab_tests: 'Гипотезы, обложки и результаты экспериментов.',
  card_compare: 'Изменения карточки и динамика показателей.',
  users: 'Команда и права доступа к модулям.',
  settings: 'Настройки рабочего пространства.',
};
export default function Home() {
  const { user, modules, api } = useAuth();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [runs, setRuns] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const access = modules
    .map((m) => m.code)
    .sort()
    .join(',');
  const can = (code: string) =>
    user?.role === 'admin' || modules.some((m) => m.code === code);
  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    setCounts({});
    setRuns({});
    setErrors([]);
    const jobs: Promise<void>[] = [];
    const requests = [
      ['products', '/products?limit=1', 'products'],
      ['campaigns', '/campaigns?limit=1', 'products'],
      ['ab_tests', '/ab-tests?status=running&limit=1', 'ab_tests'],
      ['card_compare', '/card-compare/cases?limit=1', 'card_compare'],
    ];
    for (const [key, url, permission] of requests)
      if (can(permission))
        jobs.push(
          api<any>(url)
            .then((d) => {
              if (active) setCounts((c) => ({ ...c, [key]: d.total }));
            })
            .catch(() => {
              if (active)
                setErrors((e) => [
                  ...e,
                  'Не удалось загрузить сводку. Попробуйте обновить страницу.',
                ]);
            }),
        );
    if (can('products'))
      for (const entity of ['products', 'campaigns', 'fullstats'])
        jobs.push(
          api<any[]>(`/sync/runs?entity=${entity}&limit=1`)
            .then((d) => {
              if (active) setRuns((r) => ({ ...r, [entity]: d[0] ?? null }));
            })
            .catch(() => {
              if (active)
                setErrors((e) => [
                  ...e,
                  'Источник недоступен: не удалось получить историю синхронизации.',
                ]);
            }),
        );
    void Promise.allSettled(jobs).then(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [api, user?.id, user?.role, access]);
  return (
    <Shell>
      <PageHeader
        title="Обзор"
        description={`Здравствуйте${user?.name ? ', ' + user.name : ''}. Здесь — текущее состояние вашего рабочего пространства.`}
      />
      {[...new Set(errors)].map((e) => (
        <ErrorState key={e} message={e} />
      ))}
      <div className="kpi-grid">
        {(
          [
            ['products', 'Товары', 'products'],
            ['campaigns', 'Кампании', 'products'],
            ['ab_tests', 'Активные A/B-тесты', 'ab_tests'],
            ['card_compare', 'Кейсы сравнения', 'card_compare'],
          ] as const
        )
          .filter(([, , p]) => can(p))
          .map(([key, title], i) => (
            <KpiCard
              key={key}
              label={title}
              value={loading ? '…' : (counts[key] ?? '—')}
              icon={key}
              accent={i === 0}
              note={
                counts[key] === undefined
                  ? 'Ожидаем данные'
                  : key === 'ab_tests'
                    ? 'Сейчас в работе'
                    : 'Всего в рабочем пространстве'
              }
            />
          ))}
      </div>
      <div className="dashboard-grid">
        {can('products') && (
          <Card>
            <div className="card-top">
              <h2>Синхронизация с Wildberries</h2>
              <Icon name="sync" />
            </div>
            {loading ? (
              <Spinner />
            ) : (
              Object.entries({
                products: 'Товары',
                campaigns: 'Кампании',
                fullstats: 'Статистика рекламы',
              }).map(([key, title]) => {
                const r = runs[key];
                return (
                  <div className="sync-row" key={key}>
                    <b>{title}</b>
                    <SyncStatus run={r} />
                    {r?.status === 'failed' ? (
                      <p className="error">
                        Источник недоступен. Проверьте подключение и повторите
                        синхронизацию.
                      </p>
                    ) : r &&
                      Date.now() - Date.parse(r.finished_at || r.started_at) >
                        86400000 ? (
                      <p>
                        <Badge tone="warning">Данные устарели</Badge> Последнее
                        обновление более суток назад.
                      </p>
                    ) : !r ? (
                      <small>
                        Данные каталога могут быть загружены сидом. Запустите
                        синхронизацию в разделе.
                      </small>
                    ) : null}
                  </div>
                );
              })
            )}
          </Card>
        )}
        <Card className="workflow">
          <Icon name="card_compare" size={32} />
          <h2>От гипотезы — к результату</h2>
          <p>
            Проверяйте обложки, сравнивайте изменения карточек и принимайте
            решения на основе данных.
          </p>
          <small>
            Доступные инструменты зависят от прав вашей учётной записи.
          </small>
          <Link
            className="button"
            href={
              can('ab_tests')
                ? '/ab-tests'
                : can('products')
                  ? '/products'
                  : '/settings/profile'
            }
          >
            Продолжить работу <Icon name="arrow" size={16} />
          </Link>
        </Card>
      </div>
      <div className="title-row" style={{ marginTop: 32 }}>
        <h2>Рабочие модули</h2>
        <small>
          {
            modules.filter((m) => m.code !== 'users' || user?.role === 'admin')
              .length
          }{' '}
          доступно
        </small>
      </div>
      <div className="cards">
        {modules
          .filter((m) => m.code !== 'users' || user?.role === 'admin')
          .map((m) => (
            <Link
              className="card"
              key={m.code}
              href={paths[m.code] ?? `/modules/${m.code}`}
            >
              <div className="card-top">
                <span className="module-icon">
                  <Icon name={m.code} />
                </span>
                <Badge tone={m.level === 'edit' ? 'accent' : 'neutral'}>
                  {m.level === 'edit' ? 'Редактирование' : 'Просмотр'}
                </Badge>
              </div>
              <h3>{m.name}</h3>
              <p>{descriptions[m.code]}</p>
              <div className="card-bottom">
                Открыть модуль
                <Icon name="arrow" size={16} />
              </div>
            </Link>
          ))}
      </div>
      {!modules.length && (
        <EmptyState
          title="Модули пока недоступны"
          description="Администратор может выдать доступ к нужным инструментам."
        />
      )}
    </Shell>
  );
}
