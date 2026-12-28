import { db } from '../data-source';
import { WbError } from './transport';
/** Durable per-seller cooldown. A waiting request never holds a worker for an hour. */
export async function reserveWbRequest(key: string, seconds: number) {
  if (!db.isInitialized) return;
  const rows = await db.query(
    `INSERT INTO wb_request_gates(key,next_at) VALUES($1,now()+$2*interval '1 second')
    ON CONFLICT(key) DO UPDATE SET next_at=excluded.next_at WHERE wb_request_gates.next_at<=now() RETURNING key`,
    [key, seconds],
  );
  if (!rows.length) {
    const [gate] = await db.query(
      'SELECT next_at FROM wb_request_gates WHERE key=$1',
      [key],
    );
    throw new WbError(
      'WB_RATE_LIMIT',
      'Ожидается следующий разрешённый запрос WB',
      429,
      gate ? new Date(gate.next_at).getTime() : undefined,
    );
  }
}

export async function deferWbRequest(key: string, until: number) {
  if (!db.isInitialized) return;
  await db.query(
    `INSERT INTO wb_request_gates(key,next_at) VALUES($1,$2)
    ON CONFLICT(key) DO UPDATE SET next_at=GREATEST(wb_request_gates.next_at,excluded.next_at)`,
    [key, new Date(until)],
  );
}
