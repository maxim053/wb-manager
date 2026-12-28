'use client';
import { AssetImage } from '../../../components/asset-image';
import { ErrorState, Spinner, Button } from '../../../components/ui';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Shell } from '../../../components/shell';
import { useAuth } from '../../../components/auth';
import { Product, Stale } from '../../../components/product';
export default function Card() {
  const { id } = useParams<{ id: string }>();
  const { api, user, modules } = useAuth();
  const [p, setP] = useState<Product | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState(0);
  const view =
    user?.role === 'admin' || modules.some((m) => m.code === 'products');
  const edit =
    user?.role === 'admin' ||
    modules.some((m) => m.code === 'products' && m.level === 'edit');
  useEffect(() => {
    if (!view) return;
    let active = true;
    api<Product>(`/products/${id}`)
      .then((p) => {
        if (active) setP(p);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, id, view]);
  async function refresh() {
    setBusy(true);
    setError('');
    try {
      setP(await api<Product>(`/products/${id}/refresh`, { method: 'POST' }));
      setPhoto(0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell module="products">
      <Link href="/products">← Все товары</Link>
      {error && <ErrorState message={error} />}
      {!p && !error && <Spinner />}
      {p && (
        <>
          <h1>{p.name || 'Без названия'}</h1>
          <div className="form-grid">
            <div className="panel">
              {p.photos[photo] ? (
                <AssetImage
                  src={p.photos[photo]}
                  alt={p.name || 'Товар'}
                  style={{ width: '100%', height: 350, objectFit: 'contain' }}
                />
              ) : (
                <p>Фото отсутствуют</p>
              )}
              <div className="product-thumbnails">
                {p.photos.map((src, i) => (
                  <Button
                    key={src + i}
                    className="quiet"
                    aria-pressed={photo === i}
                    aria-label={`Фото ${i + 1}`}
                    onClick={() => setPhoto(i)}
                  >
                    <AssetImage
                      src={src}
                      width={45}
                      height={55}
                      alt={`Фото ${i + 1}`}
                    />
                  </Button>
                ))}
              </div>
            </div>
            <div className="panel">
              <h2>{p.brand || 'Бренд не указан'}</h2>
              <p>
                Артикул WB: <b>{p.nm_id}</b>
              </p>
              <p>
                Артикул продавца: <b>{p.vendor_code || '—'}</b>
              </p>
              <p>
                Обновлено:{' '}
                {p.fetched_at
                  ? new Date(p.fetched_at).toLocaleString('ru-RU')
                  : 'Никогда'}
              </p>
              <Stale date={p.fetched_at} />
              <p>
                <a href={p.wb_url} target="_blank" rel="noopener noreferrer">
                  Открыть на Wildberries ↗
                </a>
              </p>
              {edit && (
                <Button disabled={busy} onClick={() => void refresh()}>
                  {busy ? 'Обновление…' : 'Обновить'}
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </Shell>
  );
}
