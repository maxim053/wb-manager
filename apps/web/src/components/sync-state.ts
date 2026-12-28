export const syncWaiting = (run: any) =>
  ['deferred', 'skipped'].includes(run?.status) && run?.reason === 'rate_limit';
export const syncMetrics = (run: any) =>
  run?.status === 'success' ? run : (run?.last_success ?? null);
export const syncStale = (run: any, now = Date.now()) => {
  const success = syncMetrics(run);
  return (
    !!success &&
    now - Date.parse(success.finished_at || success.started_at) > 86400000
  );
};
export const syncError = (run: any) =>
  run?.status !== 'failed'
    ? null
    : run.meta?.source_unavailable
      ? 'Источник недоступен. Проверьте подключение и права токена WB.'
      : run.error || 'Синхронизация не завершена. Повторите позже.';
export const syncWaitLabel = (run: any) => {
  const next = run?.next_allowed_at;
  return (
    'Ожидание лимита WB' +
    (next
      ? ' · следующая попытка не раньше ' +
        new Date(next).toLocaleTimeString('ru-RU', {
          hour: '2-digit',
          minute: '2-digit',
        })
      : '')
  );
};
