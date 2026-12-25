'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell } from '../../components/shell';
import { useCompare, statusLabels } from '../../components/card-compare';
export default function Compare() {
  const { api, view, edit } = useCompare();
  const [data, setData] = useState<any>();
  const [search, setSearch] = useState(''),
    [status, setStatus] = useState(''),
    [page, setPage] = useState(1),
    [error, setError] = useState('');
  useEffect(() => {
    if (!view) return;
    let active = true;
    setData(undefined);
    api<any>(
      `/card-compare/cases?search=${encodeURIComponent(search)}&page=${page}${status ? '&status=' + status : ''}`,
    )
      .then((d) => {
        if (active) {
          setData(d);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, view, search, status, page]);
  return (
    <Shell module="card_compare">
      <p className="eyebrow">АНАЛИТИКА КАРТОЧКИ</p>
      <div className="title-row">
        <h1>Сравнение карточек</h1>
        {edit && (
          <Link className="button" href="/card-compare/new">
            Создать кейс →
          </Link>
        )}
      </div>
      <div className="panel">
        <label>
          Поиск
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Название или артикул"
          />
        </label>
        <label>
          Статус
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Все статусы</option>
            {Object.entries(statusLabels).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {error ? (
          <p role="alert" className="error">
            {error}
          </p>
        ) : !data ? (
          <p>Загрузка…</p>
        ) : !data.items.length ? (
          <div className="empty">
            <h2>Кейсов пока нет</h2>
            <p>Создайте кейс и загрузите исходный замер.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Кейс</th>
                  <th>Товар</th>
                  <th>Юрлицо</th>
                  <th>Статус</th>
                  <th>A</th>
                  <th>B</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((c: any) => (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/card-compare/${c.id}`}>{c.name} ↗</Link>
                    </td>
                    <td>
                      {c.nm_id}
                      <br />
                      {c.product_name}
                    </td>
                    <td>{c.legal_entity || '—'}</td>
                    <td>
                      <span className="badge">{statusLabels[c.status]}</span>
                    </td>
                    <td>
                      {c.period_a_from?.slice(0, 10) || '—'} —{' '}
                      {c.period_a_to?.slice(0, 10) || '—'}
                    </td>
                    <td>
                      {c.period_b_from?.slice(0, 10) || '—'} —{' '}
                      {c.period_b_to?.slice(0, 10) || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="pagination">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>
            ←
          </button>
          <span>
            Страница {page} · Всего {data?.total ?? 0}
          </span>
          <button
            disabled={!data || page * 20 >= data.total}
            onClick={() => setPage(page + 1)}
          >
            →
          </button>
        </div>
      </div>
    </Shell>
  );
}
