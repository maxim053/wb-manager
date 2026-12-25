'use client';
import {
  ErrorState,
  Table,
  Badge,
  campaignType,
  campaignStatus,
  Pagination,
  Spinner,
  Input,
} from '../../components/ui';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell } from '../../components/shell';
import { useAuth } from '../../components/auth';
import { SyncPanel } from '../../components/sync';
export default function Campaigns() {
  const { api, user, modules } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState<number>();
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const view =
    user?.role === 'admin' || modules.some((m) => m.code === 'products');
  useEffect(() => {
    if (!view) return;
    let active = true;
    setLoading(true);
    api<any>(
      `/campaigns?search=${encodeURIComponent(search)}&page=${page}&limit=20`,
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
  }, [api, view, search, page, version]);
  return (
    <Shell module="products">
      <h1>Рекламные кампании</h1>
      <SyncPanel entity="campaigns" onDone={() => setVersion((v) => v + 1)} />
      <SyncPanel entity="fullstats" />
      <div className="panel" style={{ marginTop: 24 }}>
        <Input
          aria-label="Поиск кампаний"
          value={search}
          placeholder="Название или ID WB"
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        {error && <ErrorState message={error} />}
        {loading ? (
          <Spinner />
        ) : !items.length ? (
          <p>Кампаний нет. Запустите синхронизацию.</p>
        ) : (
          <div className="table-wrap">
            <Table>
              <thead>
                <tr>
                  <th>Название / WB ID</th>
                  <th>Тип</th>
                  <th>Статус</th>
                  <th>Бюджет</th>
                  <th>Товары</th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/campaigns/${c.id}`}>
                        {c.name || 'Без названия'} ↗
                      </Link>
                      <small>{c.wb_campaign_id}</small>
                    </td>
                    <td>{campaignType(c.type)}</td>
                    <td>
                      <Badge tone={c.status === '9' ? 'success' : 'neutral'}>
                        {campaignStatus(c.status)}
                      </Badge>
                    </td>
                    <td>
                      {c.daily_budget == null
                        ? '—'
                        : Number(c.daily_budget).toLocaleString('ru-RU') + ' ₽'}
                    </td>
                    <td>{c.product_count}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
        <Pagination page={page} total={total} limit={20} onChange={setPage} />
      </div>
    </Shell>
  );
}
