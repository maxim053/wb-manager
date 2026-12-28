'use client';
import { AssetImage } from '../../components/asset-image';
import {
  ErrorState,
  Table,
  FilterBar,
  Pagination,
  Spinner,
  Button,
  Input,
  Select,
  Badge,
  Modal,
} from '../../components/ui';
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
  const [source, setSource] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState<number>();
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
      `/products?search=${encodeURIComponent(search)}&page=${page}&limit=10${source ? '&source=' + source : ''}`,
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
  }, [api, view, search, source, page, revision]);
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
      window.location.assign(
        `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/products/${p.id}`,
      );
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
          <Button onClick={() => setAdding(!adding)}>Добавить вручную</Button>
        )}
      </div>
      <SyncPanel entity="products" onDone={() => setRevision((v) => v + 1)} />
      {edit && (
        <Modal
          open={adding}
          onClose={() => setAdding(false)}
          title="Добавить товар"
        >
          <form className="panel" onSubmit={add}>
            <p>Укажите артикул, чтобы загрузить карточку из Wildberries.</p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <label>
              Артикул WB
              <Input
                name="nm_id"
                pattern="[1-9][0-9]{0,31}"
                required
                placeholder="100000003"
              />
            </label>
            <Button disabled={busy}>
              {busy ? 'Загрузка…' : 'Загрузить из WB'}
            </Button>
          </form>
        </Modal>
      )}
      {error && <ErrorState message={error} />}
      <div className="panel">
        <FilterBar>
          <Input
            aria-label="Поиск товаров"
            placeholder="Название, артикул WB или продавца"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <label>
            Источник
            <Select
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Все источники</option>
              <option value="wb">Wildberries</option>
              <option value="manual">Вручную</option>
            </Select>
          </label>
        </FilterBar>
        {loading ? (
          <Spinner />
        ) : !items.length ? (
          <div className="empty">
            <h2>Товары не найдены</h2>
            <p>Добавьте товар или измените поисковый запрос.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <Table className="products-table">
              <thead>
                <tr>
                  <th>Фото</th>
                  <th>Название</th>
                  <th>Артикул WB</th>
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
                        <AssetImage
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
                    <td>
                      <Badge
                        tone={p.source === 'manual' ? 'neutral' : 'accent'}
                      >
                        {p.source === 'manual' ? 'Вручную' : 'Wildberries'}
                      </Badge>
                    </td>
                    <td>
                      {p.fetched_at
                        ? new Date(p.fetched_at).toLocaleString('ru-RU')
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
        <Pagination page={page} total={total} limit={10} onChange={setPage} />
      </div>
    </Shell>
  );
}
