'use client';
import {
  ErrorState,
  Table,
  Spinner,
  StatusBadge,
  Button,
  Input,
  Modal,
  Textarea,
} from '../../../components/ui';
import { useParams } from 'next/navigation';
import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Shell } from '../../../components/shell';
import {
  useAbAccess,
  shortStrategy,
  TestStatus,
  VariantImage,
  Calculation,
} from '../../../components/ab';
const time = (v: string) =>
  new Date(v).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    dateStyle: 'short',
    timeStyle: 'short',
  });
export default function Detail() {
  const { id } = useParams<{ id: string }>();
  const { api, view, edit } = useAbAccess();
  const [t, setT] = useState<any>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [conclusion, setConclusion] = useState(''),
    [confirm, setConfirm] = useState(''),
    [consent, setConsent] = useState(false);
  const load = useCallback(
    async () => setT(await api(`/ab-tests/${id}`)),
    [api, id],
  );
  useEffect(() => {
    if (view) void load().catch((e) => setError(e.message));
  }, [load, view]);
  const status = t?.execution_status || t?.status,
    planned = !!t?.schedule,
    finished = ['completed', 'insufficient', 'stopped'].includes(status);
  useEffect(() => {
    if (!['scheduled', 'running', 'restoring'].includes(status)) return;
    const timer = setInterval(
      () => void load().catch((e) => setError(e.message)),
      15000,
    );
    return () => clearInterval(timer);
  }, [status, load]);
  async function action(name: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const r = await api<any>(`/ab-tests/${id}/${name}`, {
        method: 'POST',
        body: JSON.stringify({
          conclusion,
          consent: true,
          confirm_restore: name === 'restore',
        }),
      });
      setMessage(
        r.error ||
          r.skipped ||
          (planned
            ? ['pause', 'complete', 'restore'].includes(name)
              ? 'Запрошен возврат исходной обложки. Дождитесь подтверждения WB.'
              : 'Состояние обновлено.'
            : 'Сохранено'),
      );
      setConfirm('');
      setConsent(false);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function ask(name: string) {
    setConsent(false);
    setConfirm(name);
  }
  async function upload(vid: string, file?: File) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      if (file.size > 10 * 1024 * 1024)
        throw new Error('Файл должен быть не больше 10 МБ.');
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
  const confirmationTitle = ['start', 'resume'].includes(confirm)
    ? 'Разрешить смену обложек?'
    : confirm === 'pause'
      ? 'Приостановить тест?'
      : confirm === 'restore'
        ? 'Вернуть исходную обложку?'
        : 'Завершить тест?';
  return (
    <Shell module="ab_tests">
      <div className="ab-studio">
        <Link href="/ab-tests">← Все тесты</Link>
        {error && (
          <ErrorState
            message={error}
            retry={() => void load().catch((e) => setError(e.message))}
          />
        )}
        {message && (
          <p role="status" className="notice">
            {message}
          </p>
        )}
        {!t && !error ? (
          <Spinner />
        ) : (
          t && (
            <>
              <div className="title-row">
                <div>
                  <div className="ab-heading-meta">
                    <span>{shortStrategy(t.strategy)}</span>
                    <TestStatus status={status} />
                  </div>
                  <h1>{t.name}</h1>
                  <p>
                    {t.product_name || 'Товар'} · WB {t.nm_id}
                  </p>
                </div>
                <div className="actions">
                  {edit && (
                    <>
                      {status === 'draft' && (
                        <Button disabled={busy} onClick={() => ask('start')}>
                          {planned ? 'Запланировать' : 'Запустить'}
                        </Button>
                      )}
                      {status === 'paused' && (
                        <Button disabled={busy} onClick={() => ask('resume')}>
                          Возобновить
                        </Button>
                      )}
                      {['running', 'scheduled'].includes(status) && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => ask('pause')}
                        >
                          Пауза
                        </Button>
                      )}
                      {[
                        'running',
                        'scheduled',
                        'paused',
                        'needs_review',
                      ].includes(status) && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => ask('complete')}
                        >
                          {planned ? 'Остановить' : 'Завершить'}
                        </Button>
                      )}
                    </>
                  )}
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void load().catch((e) => setError(e.message))
                    }
                  >
                    Обновить данные
                  </Button>
                </div>
              </div>
              <section className="panel ab-test-facts">
                <div>
                  <small>Кампания</small>
                  <strong>
                    {t.campaign_name || `Кампания ${t.wb_campaign_id || '—'}`}
                  </strong>
                </div>
                <div>
                  <small>{planned ? 'Часы тестирования' : 'Период'}</small>
                  <strong>
                    {planned
                      ? `${t.schedule.start_hour}:00–${t.schedule.end_hour}:00 МСК`
                      : `${t.start_date || '—'} — ${t.end_date || '—'}`}
                  </strong>
                </div>
                <div>
                  <small>{planned ? 'Начало' : 'Фотографий'}</small>
                  <strong>
                    {planned ? t.schedule.first_day : t.variants.length}
                  </strong>
                </div>
                {planned && (
                  <div>
                    <small>Плановый бюджет / день</small>
                    <strong>
                      {Number(t.schedule.budget).toLocaleString('ru-RU')} ₽
                    </strong>
                  </div>
                )}
              </section>
              {planned && status === 'restoring' && (
                <p className="notice" role="status">
                  Возвращаем исходную обложку. Операция может ожидать лимита
                  загрузки или подтверждения WB; тест ещё не завершён.
                </p>
              )}
              {planned && status === 'scheduled' && (
                <p className="notice">
                  Тест ожидает своего окна. Вне часов тестирования используется
                  исходная обложка.
                </p>
              )}
              {planned && status === 'needs_review' && (
                <section className="error-state">
                  <div>
                    <strong>Нужна проверка обложки</strong>
                    <p>
                      {t.execution?.error ||
                        'WB не подтвердил операцию. Проверьте первое фото в кабинете.'}
                    </p>
                    {edit && (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => ask('restore')}
                      >
                        Запросить возврат исходного фото
                      </Button>
                    )}
                  </div>
                </section>
              )}
              {planned &&
                t.execution?.retry_at &&
                Date.parse(t.execution.retry_at) > Date.now() && (
                  <p className="notice">
                    Ожидаем лимит WB. Следующая попытка — не раньше{' '}
                    {time(t.execution.retry_at)} МСК.
                  </p>
                )}
              {status === 'draft' ? (
                <section className="panel">
                  <h2>Фотографии для теста</h2>
                  <p>
                    Проверьте порядок и изображения перед запуском.{' '}
                    {planned
                      ? 'От 2 до 5 фото, минимум 700 × 900 пикселей.'
                      : ''}{' '}
                    JPG, PNG или WebP до 10 МБ.
                  </p>
                  <div className="ab-photo-grid">
                    {t.variants.map((v: any) => (
                      <div className="ab-photo-tile" key={v.id}>
                        <VariantImage testId={id} variant={v} />
                        <strong>{v.label}</strong>
                        {edit && (
                          <label>
                            Заменить фото
                            <Input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              disabled={busy}
                              onChange={(e) =>
                                void upload(v.id, e.target.files?.[0])
                              }
                            />
                          </label>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              ) : (
                <Calculation
                  calc={t.calculation}
                  testId={id}
                  variants={t.variants}
                  finished={finished}
                />
              )}
              {planned && !finished && status !== 'draft' && (
                <p className="ab-section-note">
                  Показы учитываются после подтверждения фото и первого снимка
                  статистики. При задержке данных WB цифры появятся позже.
                  Активное фото:{' '}
                  {t.variants.find(
                    (v: any) => v.id === t.execution?.active_variant_id,
                  )?.label || 'исходная обложка / ожидание подтверждения'}
                  .
                </p>
              )}
              {t.conclusion && (
                <section className="panel">
                  <h2>Вывод</h2>
                  <p className="ab-preserve-lines">{t.conclusion}</p>
                </section>
              )}
              <section className="panel">
                <h2>Ход теста</h2>
                {planned ? (
                  t.events?.length ? (
                    <ol className="ab-journal">
                      {t.events.slice(0, 12).map((event: any) => (
                        <li key={event.id}>
                          <time>{time(event.at)} МСК</time>
                          <span>{event.message}</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="ab-section-note">
                      События появятся после планирования теста.
                    </p>
                  )
                ) : (
                  <p className="ab-section-note">
                    Этот тест создан по прежним правилам. Его результаты и
                    управление сохранены; расписание и автоматический возврат
                    обложки доступны в новых тестах.
                  </p>
                )}
                <details className="ab-disclosure">
                  <summary>Настройки и подробные наблюдения</summary>
                  {t.hypothesis && <p>{t.hypothesis}</p>}
                  {planned ? (
                    <p>
                      Минимум {t.schedule.min_impressions} показов на фото ·
                      относительный отрыв {t.schedule.min_lift_percent}% · 95%
                      интервалы Уилсона.{' '}
                      {t.strategy === 'impressions'
                        ? `Цель: ${Math.max(t.schedule.daily_impressions, t.schedule.min_impressions)} показов и минимум два измеренных дня на фото; не больше ${t.schedule.max_days} дней.`
                        : `Продолжительность: ${t.variants.length} дней.`}
                    </p>
                  ) : (
                    <div>
                      {t.notes?.map((note: string) => (
                        <p key={note}>
                          {note
                            .replaceAll(
                              'min_impressions',
                              'минимального числа показов',
                            )
                            .replaceAll('MOCK', 'демо-режима')}
                        </p>
                      ))}
                    </div>
                  )}
                  <p>
                    Последовательное сравнение зависит от дня недели, аудитории
                    и задержек статистики. Результат показывает различия в
                    измеренных условиях, а не гарантирует рост продаж.
                  </p>
                  <div className="ab-upload-statuses">
                    {t.variants.map((v: any) => (
                      <span key={v.id}>
                        {v.label}: <StatusBadge status={v.upload_status} />
                      </span>
                    ))}
                  </div>
                  {edit &&
                    [
                      'running',
                      'scheduled',
                      'restoring',
                      'needs_review',
                    ].includes(status) && (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void action('tick')}
                      >
                        {planned
                          ? 'Проверить шаг теста сейчас'
                          : 'Снять статистику'}
                      </Button>
                    )}
                  {!t.observations.length ? (
                    <p className="ab-section-note">Наблюдений пока нет.</p>
                  ) : (
                    <Table>
                      <thead>
                        <tr>
                          <th>Дата, МСК</th>
                          <th>Фото</th>
                          <th>Показы</th>
                          <th>Переходы</th>
                          <th>Источник</th>
                        </tr>
                      </thead>
                      <tbody>
                        {t.observations.map((o: any) => (
                          <tr key={o.id}>
                            <td>{time(o.observed_at)}</td>
                            <td>
                              {t.variants.find(
                                (v: any) => v.id === o.variant_id,
                              )?.label || '—'}
                            </td>
                            <td>{o.impressions}</td>
                            <td>{o.clicks}</td>
                            <td>
                              {o.source === 'mock'
                                ? 'Демо-данные'
                                : o.source === 'wb'
                                  ? 'Wildberries'
                                  : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </details>
              </section>
              <Modal
                open={!!confirm}
                onClose={() => {
                  if (!busy) setConfirm('');
                }}
                title={confirmationTitle}
              >
                {['start', 'resume'].includes(confirm) ? (
                  <>
                    <p>
                      {planned
                        ? 'Сервис сохранит исходную обложку, будет менять первое фото по расписанию и возвращать исходное вне окна, при паузе и завершении.'
                        : 'Сервис запустит тест по его прежним настройкам и может изменить фото в WB. Автоматический возврат исходной обложки для старых тестов не предусмотрен.'}
                    </p>
                    <label className="ab-check">
                      <Input
                        type="checkbox"
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                      />
                      <span>Разрешаю смену первой фотографии товара в WB.</span>
                    </label>
                  </>
                ) : (
                  <>
                    <p>
                      {planned
                        ? 'Сначала запросим возврат исходной обложки и дождёмся подтверждения WB. При ручной остановке победитель не назначается.'
                        : 'Будет сохранён результат по прежним правилам этого теста.'}
                    </p>
                    {confirm === 'restore' && (
                      <p>
                        Если предыдущая отправка осталась без ответа, сначала
                        проверьте её в кабинете WB. Возврат снова заменит первое
                        фото.
                      </p>
                    )}
                    {confirm === 'complete' && (
                      <label>
                        Ваш вывод, необязательно
                        <Textarea
                          maxLength={20000}
                          value={conclusion}
                          onChange={(e) => setConclusion(e.target.value)}
                          placeholder="Что заметили и что проверить дальше"
                        />
                      </label>
                    )}
                  </>
                )}
                {error && <ErrorState message={error} />}
                <div className="actions ab-modal-actions">
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setConfirm('')}
                  >
                    Отмена
                  </Button>
                  <Button
                    disabled={
                      busy ||
                      (['start', 'resume'].includes(confirm) && !consent)
                    }
                    onClick={() => void action(confirm)}
                  >
                    {busy ? 'Сохраняем…' : 'Подтвердить'}
                  </Button>
                </div>
              </Modal>
            </>
          )
        )}
      </div>
    </Shell>
  );
}
