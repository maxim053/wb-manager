'use client';
import {
  ErrorState,
  Pagination,
  Spinner,
  Button,
  Input,
  Badge,
} from '../../components/ui';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell } from '../../components/shell';
import {
  useAbAccess,
  StrategyCards,
  TestStatus,
  VariantImage,
  shortStrategy,
  formatCtr,
} from '../../components/ab';
export default function Tests() {
  const { api, view, edit } = useAbAccess();
  const [items, setItems] = useState<any[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0),
    [search, setSearch] = useState(''),
    [tab, setTab] = useState('all'),
    [page, setPage] = useState(1);
  useEffect(() => {
    if (!view) return;
    let active = true;
    setLoading(true);
    (async () => {
      const all: any[] = [];
      for (let page = 1; ; page++) {
        const d = await api<any>(`/ab-tests?page=${page}&limit=100`);
        if (!active) return;
        all.push(...d.items);
        if (all.length >= d.total || !d.items.length) break;
      }
      if (active) {
        setItems(all);
        setError('');
      }
    })()
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, view, revision]);
  const state = (t: any) => t.execution_status || t.status;
  const isActive = (t: any) =>
    ['scheduled', 'running', 'paused', 'restoring', 'needs_review'].includes(
      state(t),
    );
  const filtered = items.filter(
    (t) =>
      (tab === 'all' ||
        (tab === 'active'
          ? isActive(t)
          : tab === 'draft'
            ? state(t) === 'draft'
            : ['completed', 'insufficient', 'stopped'].includes(state(t)))) &&
      [t.name, t.product_name, t.nm_id].some((v) =>
        String(v || '')
          .toLocaleLowerCase('ru')
          .includes(search.toLocaleLowerCase('ru')),
      ),
  );
  return (
    <Shell module="ab_tests">
      <div className="ab-studio">
        <div className="title-row">
          <div>
            <p className="eyebrow">РАБОТА С ОБЛОЖКАМИ</p>
            <h1>A/B-тесты</h1>
            <p>Выберите фото, сравните отклик и сохраните решение.</p>
          </div>
          {edit && (
            <Link className="button primary" href="/ab-tests/new">
              Новый тест
            </Link>
          )}
        </div>
        {edit && <StrategyCards />}
        <section className="panel ab-catalog">
          <div className="title-row">
            <div>
              <h2>
                Ваши тесты <Badge>{items.length}</Badge>
              </h2>
              <small>Фото, CTR и состояние — всё главное рядом.</small>
            </div>
            <Button
              variant="ghost"
              onClick={() => setRevision((v) => v + 1)}
              disabled={loading}
            >
              Обновить
            </Button>
          </div>
          <div className="ab-list-tools">
            <div className="ab-tabs" role="group" aria-label="Фильтр тестов">
              {[
                ['all', 'Все'],
                ['active', `В работе · ${items.filter(isActive).length}`],
                ['draft', 'Черновики'],
                ['done', 'Завершённые'],
              ].map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={tab === value}
                  onClick={() => {
                    setTab(value);
                    setPage(1);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <Input
              aria-label="Поиск тестов"
              placeholder="Название или артикул"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          {error && (
            <ErrorState
              message={error}
              retry={() => setRevision((v) => v + 1)}
            />
          )}
          {loading ? (
            <Spinner />
          ) : !filtered.length ? (
            <div className="empty">
              <h2>
                {items.length
                  ? 'По запросу ничего не найдено'
                  : 'Пока нет тестов'}
              </h2>
              <p>
                {items.length
                  ? 'Измените поиск или фильтр.'
                  : 'Начните с двух фотографий одного товара.'}
              </p>
              {edit && !items.length && (
                <Link className="button" href="/ab-tests/new">
                  Создать первый тест
                </Link>
              )}
            </div>
          ) : (
            <div className="ab-test-list">
              {filtered.slice((page - 1) * 6, page * 6).map((t) => (
                <Link
                  className="ab-test-card"
                  href={`/ab-tests/${t.id}`}
                  key={t.id}
                >
                  <div className="ab-test-heading">
                    <div>
                      <h3>{t.name}</h3>
                      <small>
                        {t.product_name || 'Товар'} · {t.nm_id} ·{' '}
                        {shortStrategy(t.strategy)}
                      </small>
                    </div>
                    <TestStatus status={state(t)} />
                  </div>
                  <div className="ab-cover-strip">
                    {t.calculation.variants.slice(0, 5).map((v: any) => (
                      <div className="ab-cover-mini" key={v.id}>
                        <VariantImage testId={t.id} variant={v} compact />
                        <div>
                          <small>{v.label}</small>
                          <strong>{formatCtr(v.ctr)}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="ab-test-footer">
                    <span>
                      {t.schedule
                        ? `${t.schedule.first_day} · ${t.schedule.start_hour}:00–${t.schedule.end_hour}:00 МСК`
                        : t.start_date
                          ? `Начат ${t.start_date.slice(0, 10)}`
                          : 'Готовится к запуску'}
                    </span>
                    <b>Открыть тест</b>
                  </div>
                </Link>
              ))}
            </div>
          )}
          <Pagination
            page={page}
            total={filtered.length}
            limit={6}
            onChange={setPage}
          />
        </section>
      </div>
    </Shell>
  );
}
