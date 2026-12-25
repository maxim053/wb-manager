import { Badge } from './ui';
export type Product = {
  id: string;
  source: 'wb' | 'manual';
  nm_id: string;
  name: string | null;
  brand: string | null;
  vendor_code: string | null;
  photos: string[];
  wb_url: string;
  fetched_at: string | null;
};
export function Stale({ date }: { date: string | null }) {
  return !date || Date.now() - Date.parse(date) > 86400000 ? (
    <Badge tone="warning">
      {date ? 'Данные устарели' : 'Нет даты обновления'}
    </Badge>
  ) : null;
}
