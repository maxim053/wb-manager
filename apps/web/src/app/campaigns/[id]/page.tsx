'use client';
import {
  ErrorState,
  Badge,
  campaignType,
  campaignStatus,
  Spinner,
} from '../../../components/ui';
import { useParams } from 'next/navigation';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Shell } from '../../../components/shell';
import { useAuth } from '../../../components/auth';
export default function Campaign() {
  const { id } = useParams<{ id: string }>();
  const { api, user, modules } = useAuth();
  const [c, setC] = useState<any>();
  const [error, setError] = useState('');
  const view =
    user?.role === 'admin' || modules.some((m) => m.code === 'products');
  useEffect(() => {
    if (view)
      api(`/campaigns/${id}`)
        .then(setC)
        .catch((e) => setError(e.message));
  }, [api, id, view]);
  return (
    <Shell module="products">
      <Link href="/campaigns">← Кампании</Link>
      {error && <ErrorState message={error} />}
      {!c && !error ? (
        <Spinner />
      ) : (
        c && (
          <>
            <h1>{c.name || 'Кампания без названия'}</h1>
            <div className="panel">
              <p>
                WB ID: {c.wb_campaign_id} · Тип: {campaignType(c.type)} ·
                Статус:{' '}
                <Badge tone={c.status === '9' ? 'success' : 'neutral'}>
                  {campaignStatus(c.status)}
                </Badge>
              </p>
              <p>
                Оплата:{' '}
                {c.payment_type === 'cpc'
                  ? 'За клик'
                  : c.payment_type === 'cpm'
                    ? 'За тысячу показов'
                    : '—'}{' '}
                · Дневной бюджет:{' '}
                {c.daily_budget == null
                  ? '—'
                  : Number(c.daily_budget).toLocaleString('ru-RU') + ' ₽'}
              </p>
              <p>
                Синхронизировано:{' '}
                {c.synced_at
                  ? new Date(c.synced_at).toLocaleString('ru-RU')
                  : 'Никогда'}
              </p>
              <h2>Связанные товары</h2>
              {c.products.length ? (
                c.products.map((p: any) => (
                  <p key={p.id}>
                    <Link href={`/products/${p.id}`}>
                      {p.nm_id} · {p.name} ↗
                    </Link>
                  </p>
                ))
              ) : (
                <p>
                  WB не передал состав кампании или товары ещё не
                  синхронизированы.
                </p>
              )}
              <h2>Статистика</h2>
              {c.stats.length ? (
                c.stats.map((s: any) => (
                  <p key={s.date_from + s.date_to}>
                    {String(s.date_from).slice(0, 10)} —{' '}
                    {String(s.date_to).slice(0, 10)} · обновлено{' '}
                    {new Date(s.synced_at).toLocaleString('ru-RU')}
                  </p>
                ))
              ) : (
                <p>Статистика ещё не синхронизирована.</p>
              )}
            </div>
          </>
        )
      )}
    </Shell>
  );
}
