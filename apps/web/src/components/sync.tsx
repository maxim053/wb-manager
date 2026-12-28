'use client';
import {
  Button,
  Card,
  Icon,
  SyncStatus,
  Spinner,
  ErrorState,
  Badge,
} from './ui';
import { useEffect, useState } from 'react';
import { useAuth } from './auth';
import { syncMetrics, syncStale, syncError } from './sync-state';
export function SyncPanel({
  entity,
  onDone,
}: {
  entity: 'products' | 'campaigns' | 'fullstats';
  onDone?: () => void;
}) {
  const { api, user, modules } = useAuth();
  const [last, setLast] = useState<any>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const view =
    user?.role === 'admin' || modules.some((m) => m.code === 'products');
  const edit =
    user?.role === 'admin' ||
    modules.some((m) => m.code === 'settings' && m.level === 'edit');
  async function load() {
    const r = await api<any[]>(`/sync/runs?entity=${entity}&limit=1`);
    setLast(r[0] ?? null);
    setError('');
  }
  useEffect(() => {
    if (view) void load().catch((e) => setError(e.message));
  }, [view, entity]);
  useEffect(() => {
    if (last?.status !== 'running') return;
    const timer = setInterval(
      () => void load().catch((e) => setError(e.message)),
      2000,
    );
    return () => clearInterval(timer);
  }, [last?.status, entity]);
  async function run() {
    setBusy(true);
    setError('');
    try {
      const r = await api<any>(`/sync/${entity}`, { method: 'POST' });
      setLast(r);
      await load();
      onDone?.();
    } catch (e) {
      await load().catch(() => {});
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!view) return null;
  const metrics = syncMetrics(last);
  const failure = syncError(last);
  return (
    <Card className="sync-panel">
      <div className="title-row">
        <div>
          <h2>
            <Icon name="sync" size={18} /> Синхронизация{' '}
            {entity === 'products'
              ? 'товаров'
              : entity === 'campaigns'
                ? 'кампаний'
                : 'статистики'}
          </h2>
          <small>Обновление данных из Wildberries</small>
        </div>
        {edit && (
          <Button
            variant="secondary"
            disabled={busy || last?.status === 'running'}
            onClick={() => void run()}
          >
            <Icon name="sync" size={16} />
            {busy ? 'Синхронизация…' : 'Синхронизировать'}
          </Button>
        )}
      </div>
      {last === undefined && !error ? (
        <Spinner />
      ) : (
        <>
          <SyncStatus run={last} />
          {last && (
            <p>
              Получено: {metrics?.fetched ?? '—'} · Сохранено:{' '}
              {metrics?.upserted ?? '—'}
              {metrics &&
                last.status !== 'success' &&
                ' · последний успешный запуск'}
            </p>
          )}
          {failure && <ErrorState message={failure} />}
          {syncStale(last) ? (
            <p>
              <Badge tone="warning">Данные устарели</Badge> Более суток без
              обновления.
            </p>
          ) : null}
        </>
      )}
      {error && <ErrorState message={error} />}
    </Card>
  );
}
