'use client';
import { useEffect, useState } from 'react';
import { useAuth } from './auth';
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
      if (r.status === 'failed') setError(r.error);
      onDone?.();
    } catch (e) {
      setError((e as Error).message);
      await load().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="notice">
      <div className="title-row">
        <h2>Синхронизация {entity === 'fullstats' ? 'статистики' : ''}</h2>
        {edit && (
          <button
            disabled={busy || last?.status === 'running'}
            onClick={() => void run()}
          >
            {busy ? 'Синхронизация…' : 'Синхронизировать сейчас'}
          </button>
        )}
      </div>
      {last === undefined ? (
        <p>Загрузка…</p>
      ) : last === null ? (
        <p>Синхронизация ещё не запускалась</p>
      ) : (
        <>
          <p>
            {entity} ·{' '}
            {
              (
                {
                  running: 'Выполняется',
                  success: 'Успешно',
                  failed: 'Ошибка',
                } as any
              )[last.status]
            }{' '}
            · {new Date(last.started_at).toLocaleString('ru-RU')}
          </p>
          <p>
            Получено: {last.fetched} · Сохранено: {last.upserted}
          </p>
          {(last.status === 'failed' ||
            Date.now() - Date.parse(last.finished_at || last.started_at) >
              86400000) && (
            <p className="error">
              Источник недоступен или данные устарели. {last.error}
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
