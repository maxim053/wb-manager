import { it, expect } from 'vitest';
import {
  syncMetrics,
  syncError,
  syncWaiting,
  syncStale,
  syncWaitLabel,
} from '../../web/src/components/sync-state';
it('waiting displays last success 17/21 and never an unavailable-source error', () => {
  const success = {
    status: 'success',
    fetched: 17,
    upserted: 21,
    finished_at: '2031-01-01T12:00:00Z',
  };
  const run = {
    status: 'deferred',
    reason: 'rate_limit',
    next_allowed_at: '2031-01-01T13:00:00Z',
    fetched: 0,
    upserted: 0,
    last_success: success,
  };
  expect(syncWaiting(run)).toBe(true);
  expect(syncMetrics(run)).toBe(success);
  expect(syncError(run)).toBeNull();
  expect(syncWaitLabel(run)).toContain('Ожидание лимита WB');
  expect(syncStale(run, Date.parse('2031-01-01T12:30:00Z'))).toBe(false);
  expect(syncStale(run, Date.parse('2031-01-03T12:30:00Z'))).toBe(true);
  expect(syncMetrics({ ...run, last_success: null })).toBeNull();
  expect(syncError({ status: 'interrupted', error: 'old crash' })).toBeNull();
  expect(syncError({ status: 'failed', error: 'Некорректный формат' })).toBe(
    'Некорректный формат',
  );
  expect(
    syncError({ status: 'failed', meta: { source_unavailable: true } }),
  ).toContain('Источник недоступен');
});
