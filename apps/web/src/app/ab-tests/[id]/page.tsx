'use client';
import { useParams } from 'next/navigation';
import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Shell } from '../../../components/shell';
import {
  useAbAccess,
  statusNames,
  strategyName,
  VariantImage,
  Calculation,
} from '../../../components/ab';
export default function Detail() {
  const { id } = useParams<{ id: string }>();
  const { api, view, edit } = useAbAccess();
  const [t, setT] = useState<any>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [conclusion, setConclusion] = useState('');
  const load = useCallback(
    async () => setT(await api(`/ab-tests/${id}`)),
    [api, id],
  );
  useEffect(() => {
    if (view) void load().catch((e) => setError(e.message));
  }, [load, view]);
  async function action(name: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const r = await api<any>(`/ab-tests/${id}/${name}`, {
        method: 'POST',
        body: JSON.stringify(name === 'complete' ? { conclusion } : {}),
      });
      setMessage(
        r.error || r.skipped || (r.recorded ? 'Снимок записан' : 'Сохранено'),
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function upload(vid: string, file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const data = new FormData();
      data.set('image', file);
      await api(`/ab-tests/${id}/variants/${vid}`, {
        method: 'PATCH',
        body: data,
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell module="ab_tests">
      <Link href="/ab-tests">← Все тесты</Link>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {!t && !error ? (
        <p>Загрузка…</p>
      ) : (
        t && (
          <>
            <h1>{t.name}</h1>
            <p>
              {t.nm_id} · {t.product_name} · Кампания{' '}
              {t.wb_campaign_id || t.campaign_id}
            </p>
            <span className="badge">{statusNames[t.status]}</span>
            <p>
              {strategyName(t.strategy)} · {t.start_date || '—'} —{' '}
              {t.end_date || '—'}
            </p>
            <p>{t.hypothesis}</p>
            <div className="notice">
              {t.notes.map((note: string) => (
                <p key={note}>{note}</p>
              ))}
              {t.meta.error && <p className="error">{t.meta.error}</p>}
            </div>
            {edit && (
              <div
                className="panel"
                style={{
                  marginTop: 20,
                  display: 'flex',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                {t.status === 'draft' && (
                  <button disabled={busy} onClick={() => void action('start')}>
                    Запустить
                  </button>
                )}
                {t.status === 'paused' && (
                  <button disabled={busy} onClick={() => void action('resume')}>
                    Возобновить
                  </button>
                )}
                {t.status === 'running' && (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => void action('pause')}
                    >
                      Пауза
                    </button>
                    <button disabled={busy} onClick={() => void action('tick')}>
                      Снять статистику (tick)
                    </button>
                  </>
                )}
                {['running', 'paused'].includes(t.status) && (
                  <>
                    <label>
                      Вывод
                      <input
                        value={conclusion}
                        onChange={(e) => setConclusion(e.target.value)}
                      />
                    </label>
                    <button
                      disabled={busy}
                      onClick={() => void action('complete')}
                    >
                      Завершить
                    </button>
                  </>
                )}
              </div>
            )}
            <div className="cards" style={{ margin: '24px 0' }}>
              {t.variants.map((v: any) => (
                <div className="card" key={v.id}>
                  <VariantImage testId={id} variant={v} />
                  <h3>
                    {v.label}{' '}
                    {t.meta.active_variant_id === v.id ? '· активный' : ''}
                  </h3>
                  <span className="badge">{statusNames[v.upload_status]}</span>
                  {edit && t.status === 'draft' && (
                    <label>
                      Загрузить изображение
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={busy}
                        onChange={(e) => void upload(v.id, e.target.files?.[0])}
                      />
                    </label>
                  )}
                </div>
              ))}
            </div>
            <Calculation calc={t.calculation} />
            {t.conclusion && (
              <div className="panel">
                <h2>Вывод</h2>
                <p>{t.conclusion}</p>
              </div>
            )}
            <div className="panel table-wrap">
              <h2>Последние наблюдения</h2>
              <p>
                Последние 200 снимков. В расчёте используются все наблюдения.
              </p>
              {!t.observations.length ? (
                <p>Снимков пока нет. Запустите тест и нажмите tick.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Дата / время</th>
                      <th>Вариант</th>
                      <th>Показы</th>
                      <th>Клики</th>
                      <th>Расход</th>
                      <th>Заказы</th>
                      <th>Источник</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.observations.map((o: any) => (
                      <tr key={o.id}>
                        <td>
                          {new Date(o.observed_at).toLocaleString('ru-RU', {
                            timeZone: 'Europe/Moscow',
                          })}{' '}
                          МСК
                        </td>
                        <td>
                          {
                            t.variants.find((v: any) => v.id === o.variant_id)
                              ?.label
                          }
                        </td>
                        <td>{o.impressions}</td>
                        <td>{o.clicks}</td>
                        <td>{o.spend}</td>
                        <td>{o.orders}</td>
                        <td>{o.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )
      )}
    </Shell>
  );
}
