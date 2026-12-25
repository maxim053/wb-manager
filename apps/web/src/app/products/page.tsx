'use client';
import { useEffect, useState, FormEvent } from 'react';
import Link from 'next/link';
import { Shell } from '../../components/shell';
import { useAuth } from '../../components/auth';
import { SyncPanel } from '../../components/sync';
import { Product, Stale } from '../../components/product';
export default function Products() {
  const { api, user, modules } = useAuth();
  const [items, setItems] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const edit = user?.role === 'admin';
  const [revision, setRevision] = useState(0);
  const view =
    user?.role === 'admin' || modules.some((m) => m.code === 'products');
  useEffect(() => {
    if (!view) return;
    let active = true;
    setLoading(true);
    setError('');
    api<{ items: Product[]; total: number }>(
      `/products?search=${encodeURIComponent(search)}&page=${page}&limit=10`,
    )
      .then((d) => {
        if (active) {
          setItems(d.items);
          setTotal(d.total);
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
  }, [api, view, search, page, revision]);
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const nm_id = String(new FormData(e.currentTarget).get('nm_id'));
    try {
      const p = await api<Product>('/products', {
        method: 'POST',
        body: JSON.stringify({ nm_id }),
      });
      window.location.assign(`/products/${p.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell module="products">
      <p className="eyebrow">КАТАЛОГ WILDBERRIES</p>
      <div className="title-row">
        <div>
          <h1>Товары</h1>
          <p>Карточки вашего ассортимента и актуальные данные WB.</p>
        </div>
        {edit && (
          <button onClick={() => setAdding(!adding)}>Добавить вручную</button>
        )}
      </div>
      <SyncPanel entity="products" onDone={() => setRevision((v) => v + 1)} />
      {adding && edit && (
        <form className="panel" onSubmit={add}>
          <h2>Добавить товар из WB</h2>
          <label>
            nm_id
            <input
              name="nm_id"
              pattern="[1-9][0-9]{0,31}"
              required
              placeholder="100000003"
            />
          </label>
          <button disabled={busy}>
            {busy ? 'Загрузка…' : 'Загрузить из WB'}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="panel">
        <input
          aria-label="Поиск товаров"
          placeholder="Название, nm_id или артикул продавца"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        {loading ? (
          <p role="status">Загрузка…</p>
        ) : !items.length ? (
          <div className="empty">
            <h2>Товары не найдены</h2>
            <p>Добавьте товар или измените поисковый запрос.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Фото</th>
                  <th>Название</th>
                  <th>nm_id</th>
                  <th>Артикул продавца</th>
                  <th>Бренд</th>
                  <th>Источник</th>
                  <th>Обновлено</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.photos[0] ? (
                        <img
                          src={p.photos[0]}
                          width={56}
                          height={70}
                          alt={p.name || 'Товар'}
                          style={{ objectFit: 'contain' }}
                        />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <Link href={`/products/${p.id}`}>
                        <b>{p.name || 'Без названия'} ↗</b>
                      </Link>
                      <br />
                      <Stale date={p.fetched_at} />
                    </td>
                    <td>{p.nm_id}</td>
                    <td>{p.vendor_code || '—'}</td>
                    <td>{p.brand || '—'}</td>
                    <td>{p.source === 'manual' ? 'Вручную' : 'WB'}</td>
                    <td>
                      {p.fetched_at
                        ? new Date(p.fetched_at).toLocaleString('ru-RU')
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="pagination">
          <span>
            Всего: {total} · Страница {page}
          </span>
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>
            ←
          </button>
          <button
            disabled={page * 10 >= total}
            onClick={() => setPage(page + 1)}
          >
            →
          </button>
        </div>
      </div>
    </Shell>
  );
}
