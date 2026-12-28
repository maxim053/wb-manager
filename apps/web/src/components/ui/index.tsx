'use client';
import { syncWaiting, syncWaitLabel } from '../sync-state';
import {
  useEffect,
  useRef,
  useId,
  type ReactNode,
  type ComponentProps,
} from 'react';
export function Icon({
  name = 'grid',
  size = 20,
}: {
  name?: string;
  size?: number;
}) {
  const paths: Record<string, ReactNode> = {
    home: (
      <>
        <path d="m3 10 9-7 9 7v10H3Z" />
        <path d="M9 20v-7h6v7" />
      </>
    ),
    products: (
      <>
        <path d="m3 7 9-4 9 4v10l-9 4-9-4Z" />
        <path d="m3 7 9 4 9-4M12 11v10M7 5l10 4" />
      </>
    ),
    campaigns: (
      <>
        <path d="m3 9 15-5v16L3 15Z M18 9h3v6h-3M5 16l2 5h4l-2-4" />
      </>
    ),
    ab_tests: (
      <>
        <path d="M9 3H5v18h4M15 3h4v18h-4M9 8h6M9 16h6" />
      </>
    ),
    card_compare: (
      <>
        <rect x="3" y="4" width="7" height="16" rx="2" />
        <rect x="14" y="4" width="7" height="16" rx="2" />
        <path d="M5 15h3m8-6h3" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 5" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="m9 3-1 3-3 1-2 5 2 5 3 1 1 3h6l1-3 3-1 2-5-2-5-3-1-1-3Z" />
      </>
    ),
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    sync: (
      <>
        <path d="M20 7a9 9 0 0 0-15-2L3 7m0-5v5h5M4 17a9 9 0 0 0 15 2l2-2m0 5v-5h-5" />
      </>
    ),
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 6 6" />
      </>
    ),
    logout: (
      <>
        <path d="M9 3H3v18h6M9 12h12m-5-5 5 5-5 5" />
      </>
    ),
    alert: (
      <>
        <path d="m12 3 10 18H2Z M12 9v5M12 17v1" />
      </>
    ),
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.grid}
    </svg>
  );
}
export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ComponentProps<'button'> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}) {
  return <button className={`button ${variant} ${className}`} {...props} />;
}
export function Input(props: ComponentProps<'input'>) {
  return <input {...props} />;
}
export function Select(props: ComponentProps<'select'>) {
  return <select {...props} />;
}
export function Textarea(props: ComponentProps<'textarea'>) {
  return <textarea {...props} />;
}
export function Card({ className = '', ...props }: ComponentProps<'section'>) {
  return <section className={`panel ${className}`} {...props} />;
}
export function Table(props: ComponentProps<'table'>) {
  return (
    <div className="table-wrap">
      <table {...props} />
    </div>
  );
}
export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export const labels: Record<string, string> = {
  draft: 'Черновик',
  running: 'В работе',
  paused: 'На паузе',
  completed: 'Завершён',
  insufficient: 'Недостаточно данных',
  preliminary: 'Предварительный результат',
  limited: 'Ограниченный результат',
  confirmed: 'Подтверждён',
  pending: 'Ожидает загрузки',
  uploaded: 'Загружено',
  failed: 'Ошибка',
  deferred: 'Отложено',
  interrupted: 'Прервано при перезапуске',
  skipped: 'Только наблюдение',
  success: 'Успешно',
  prepare_a: 'Подготовка A',
  changes_planned: 'Изменения запланированы',
  changes_made: 'Изменения внесены',
  observing: 'Наблюдение',
  ready_for_b: 'Готов к точке B',
  parsed: 'Распознано',
  partial: 'Частично распознано',
  manual: 'Сопоставьте колонки',
  ready: 'Данные готовы',
  wb: 'Wildberries',
  manual_source: 'Вручную',
  mock: 'Демо-данные',
  fullstats: 'Статистика рекламы',
};
export function StatusBadge({ status }: { status?: string }) {
  const tone = [
    'success',
    'uploaded',
    'parsed',
    'confirmed',
    'completed',
    'ready',
  ].includes(status || '')
    ? 'success'
    : ['failed'].includes(status || '')
      ? 'danger'
      : ['insufficient', 'partial', 'manual', 'skipped', 'limited'].includes(
            status || '',
          )
        ? 'warning'
        : ['running', 'observing', 'preliminary'].includes(status || '')
          ? 'accent'
          : 'neutral';
  return <Badge tone={tone}>{labels[status || ''] || '—'}</Badge>;
}
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="title-row">
      <div>
        <h1>{title}</h1>
        {description && <p className="subtitle">{description}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}
export function EmptyState({
  title = 'Пока нет данных',
  description = 'Добавьте данные или измените фильтры.',
  children,
}: {
  title?: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="module-icon">
        <Icon name="grid" />
      </span>
      <h2>{title}</h2>
      <p>{description}</p>
      {children}
    </div>
  );
}
export function ErrorState({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return (
    <div className="error-state" role="alert">
      <Icon name="alert" />
      <span>{message}</span>
      {retry && (
        <Button variant="secondary" onClick={retry}>
          Повторить
        </Button>
      )}
    </div>
  );
}
export function Spinner({ label = 'Загрузка данных…' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" />
      {label}
    </div>
  );
}
export function KpiCard({
  label,
  value,
  note,
  icon,
  accent = false,
}: {
  label: string;
  value: ReactNode;
  note?: string;
  icon: string;
  accent?: boolean;
}) {
  return (
    <Card className={`kpi ${accent ? 'kpi-accent' : ''}`}>
      <div className="card-top">
        <span>{label}</span>
        <Icon name={icon} />
      </div>
      <strong>{value}</strong>
      <small>{note || 'Текущие данные'}</small>
    </Card>
  );
}
export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="filter-bar">{children}</div>;
}
export function Pagination({
  page,
  total,
  limit,
  onChange,
}: {
  page: number;
  total?: number;
  limit: number;
  onChange: (page: number) => void;
}) {
  return (
    <div className="pagination">
      <span>
        Всего: {total ?? '—'} · Страница {page}
        {total !== undefined
          ? ` из ${Math.max(1, Math.ceil(total / limit))}`
          : ''}
      </span>
      <Button
        variant="secondary"
        aria-label="Предыдущая страница"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        ←
      </Button>
      <Button
        variant="secondary"
        aria-label="Следующая страница"
        disabled={total === undefined || page * limit >= total}
        onClick={() => onChange(page + 1)}
      >
        →
      </Button>
    </div>
  );
}
export function Tabs({
  items,
  value,
  onChange,
}: {
  items: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="tabs" role="tablist" aria-label="Разделы">
      {items.map((i) => (
        <button
          type="button"
          key={i.value}
          role="tab"
          aria-selected={value === i.value}
          onClick={() => onChange(i.value)}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}
export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={onClose}>
      <div className="title-row">
        <h2 id={id}>{title}</h2>
        <Button variant="ghost" onClick={onClose} aria-label="Закрыть">
          ×
        </Button>
      </div>
      {children}
    </dialog>
  );
}
export function SyncStatus({ run }: { run: any }) {
  return (
    <div className="sync-status">
      {syncWaiting(run) ? (
        <Badge tone="neutral">{syncWaitLabel(run)}</Badge>
      ) : run?.status === 'interrupted' ? (
        <Badge>Перезапуск сервиса · данные сохранены</Badge>
      ) : ['deferred', 'skipped'].includes(run?.status) ? (
        <Badge>Ожидание завершения другого сбора</Badge>
      ) : (
        <StatusBadge status={run?.status} />
      )}
      <span>
        {run
          ? dateTime(run.finished_at || run.started_at)
          : 'Ещё не запускалась'}
      </span>
      {run?.meta?.mock && <Badge>Демо-источник</Badge>}
    </div>
  );
}
export const dateTime = (v?: string | null) =>
  v
    ? new Date(v).toLocaleString('ru-RU', {
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : '—';
export const campaignType = (v?: string) =>
  ({
    '4': 'Каталог',
    '5': 'Карточка товара',
    '6': 'Поиск',
    '7': 'Рекомендации',
    '8': 'Автоматическая',
    '9': 'Единая кампания',
  })[v || ''] || '—';
export const campaignStatus = (v?: string) =>
  ({
    '-1': 'Удалена',
    '4': 'Готова к запуску',
    '7': 'Завершена',
    '8': 'Отменена',
    '9': 'Активна',
    '11': 'На паузе',
  })[v || ''] || '—';
