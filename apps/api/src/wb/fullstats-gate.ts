import { db } from '../data-source';
import { fullstatsCooldownMs } from '../env';
import { WbError } from './transport';
/** All callers share a lock. Attempts never advance the successful-request clock. */
export async function fullstatsNextAllowed() {
  if (!db.isInitialized) return 0;
  const [state] = await db.query(
    'SELECT last_success_at,retry_after_at FROM wb_fullstats_state WHERE singleton',
  );
  return Math.max(
    state?.last_success_at
      ? +new Date(state.last_success_at) + fullstatsCooldownMs()
      : 0,
    state?.retry_after_at ? +new Date(state.retry_after_at) : 0,
  );
}
export async function fullstatsSucceeded(now: number) {
  if (db.isInitialized)
    await db.query(
      `INSERT INTO wb_fullstats_state(singleton,last_success_at) VALUES(true,$1)
    ON CONFLICT(singleton) DO UPDATE SET last_success_at=GREATEST(wb_fullstats_state.last_success_at,excluded.last_success_at)`,
      [new Date(now)],
    );
}
export async function fullstatsDeferred(until: number) {
  if (db.isInitialized)
    await db.query(
      `INSERT INTO wb_fullstats_state(singleton,retry_after_at) VALUES(true,$1)
    ON CONFLICT(singleton) DO UPDATE SET retry_after_at=GREATEST(wb_fullstats_state.retry_after_at,excluded.retry_after_at)`,
      [new Date(until)],
    );
}
export async function withFullstatsRequest<T>(
  clock: () => number,
  localNext: () => number,
  request: () => Promise<T>,
): Promise<T> {
  const q = db.isInitialized ? db.createQueryRunner() : null;
  let locked = false;
  try {
    if (q) {
      await q.connect();
      locked = (await q.query('SELECT pg_try_advisory_lock(749212) AS ok'))[0]
        .ok;
      if (!locked)
        throw new WbError(
          'WB_RATE_LIMIT',
          'Сбор статистики уже выполняется',
          429,
          clock() + 1000,
        );
    }
    const next = Math.max(await fullstatsNextAllowed(), localNext());
    if (clock() < next)
      throw new WbError('WB_RATE_LIMIT', 'Ожидание лимита WB', 429, next);
    return await request();
  } finally {
    if (q) {
      if (locked) await q.query('SELECT pg_advisory_unlock(749212)');
      await q.release();
    }
  }
}
