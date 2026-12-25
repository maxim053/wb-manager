'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell } from '../../components/shell';
import { useAbAccess, statusNames, strategyName } from '../../components/ab';
export default function Tests() {
  const { api, view, edit } = useAbAccess();
  const [items, setItems] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!view) return;
    let active = true;
    setLoading(true);
    api<any>(
      `/ab-tests?page=${page}&limit=10${status ? '&status=' + status : ''}`,
    )
      .then((d) => {
        if (active) {
          setItems(d.items);
          setTotal(d.total);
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
  }, [view, api, page, status]);
  return (
    <Shell module="ab_tests">
      <p className="eyebrow">ЭКСПЕРИМЕНТЫ С ОБЛОЖКАМИ</p>
      <div className="title-row">
        <h1>A/B-тесты обложек</h1>
        {edit && (
          <Link href="/ab-tests/new">
            <button>Создать тест</button>
          </Link>
        )}
      </div>
      <p>Сравнивайте CTR, объём выборки и неопределённость результата.</p>
      <label>
        Статус
        <select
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
        </select>
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {loading ? (
        <p>Загрузка…</p>
      ) : !items.length ? (
        <div className="empty">Тестов пока нет</div>
      ) : (
        <div className="panel table-wrap">
          <table>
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
              {items.map((t) => (
                <tr key={t.id}>
                  <td>
                    <Link href={`/ab-tests/${t.id}`}>
                      <b>{t.name} ↗</b>
                    </Link>
                    <small>
                      {t.nm_id} · {t.product_name}
                    </small>
                  </td>
                  <td>{t.wb_campaign_id || t.campaign_id}</td>
                  <td>{strategyName(t.strategy)}</td>
                  <td>
                    {statusNames[t.status]}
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
          </table>
        </div>
      )}
      <div className="pagination">
        <span>Всего: {total}</span>
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>
          ←
        </button>
        <span>{page}</span>
        <button disabled={page * 10 >= total} onClick={() => setPage(page + 1)}>
          →
        </button>
      </div>
    </Shell>
  );
}
