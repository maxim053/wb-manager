'use client';
import {
  ErrorState,
  Table,
  FilterBar,
  Pagination,
  Spinner,
  StatusBadge,
  Button,
  Select,
} from '../../components/ui';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell } from '../../components/shell';
import { useAbAccess, statusNames, strategyName } from '../../components/ab';
export default function Tests() {
  const { api, view, edit } = useAbAccess();
  const [items, setItems] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!view) return;
    let active = true;
    setLoading(true);
    (async () => {
      const all: any[] = [];
      for (let next = 1; ; next++) {
        const d = await api<any>(
          `/ab-tests?page=${next}&limit=100${status ? '&status=' + status : ''}`,
        );
        if (!active) return { items: [] };
        all.push(...d.items);
        if (all.length >= d.total || !d.items.length) return { items: all };
      }
    })()
      .then((d) => {
        if (active) {
          setItems(d.items);

          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [view, api, status]);
  const filtered = items.filter((t) =>
    [t.name, t.product_name, t.nm_id, t.wb_campaign_id].some((v) =>
      String(v || '')
        .toLocaleLowerCase('ru')
        .includes(search.toLocaleLowerCase('ru')),
    ),
  );
  const total = filtered.length;
  return (
    <Shell module="ab_tests">
      <p className="eyebrow">ЭКСПЕРИМЕНТЫ С ОБЛОЖКАМИ</p>
      <div className="title-row">
        <h1>A/B-тесты обложек</h1>
        {edit && (
          <Link href="/ab-tests/new">
            <Button>Создать тест</Button>
          </Link>
        )}
      </div>
      <p>Сравнивайте CTR, объём выборки и неопределённость результата.</p>
      <FilterBar>
        <label>
          Поиск
          <input
            aria-label="Поиск тестов"
            placeholder="Название, товар или кампания"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label>
          Статус
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Все</option>
            {['draft', 'running', 'paused', 'completed', 'insufficient'].map(
              (s) => (
                <option key={s} value={s}>
                  {statusNames[s]}
                </option>
              ),
            )}
          </Select>
        </label>
      </FilterBar>
      {error && <ErrorState message={error} />}
      {loading ? (
        <Spinner />
      ) : !filtered.length ? (
        <div className="empty">
          <h2>Тесты не найдены</h2>
          <p>Создайте тест или измените фильтры.</p>
        </div>
      ) : (
        <div className="panel table-wrap">
          <Table>
            <thead>
              <tr>
                <th>Тест / товар</th>
                <th>Кампания</th>
                <th>Стратегия</th>
                <th>Статус / период</th>
                <th>CTR</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice((page - 1) * 10, page * 10).map((t) => (
                <tr key={t.id}>
                  <td>
                    <Link href={`/ab-tests/${t.id}`}>
                      <b>{t.name} ↗</b>
                    </Link>
                    <small>
                      {t.nm_id} · {t.product_name}
                    </small>
                  </td>
                  <td>{t.wb_campaign_id || '—'}</td>
                  <td>{strategyName(t.strategy)}</td>
                  <td>
                    <StatusBadge status={t.status} />
                    <small>
                      {t.start_date?.slice(0, 10) || '—'} —{' '}
                      {t.end_date?.slice(0, 10) || '—'}
                    </small>
                  </td>
                  <td>
                    {t.calculation.variants.map((v: any) => (
                      <small key={v.id}>
                        {v.label}:{' '}
                        {v.ctr === null ? '—' : v.ctr.toFixed(2) + '%'}
                      </small>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      <Pagination page={page} total={total} limit={10} onChange={setPage} />
    </Shell>
  );
}
