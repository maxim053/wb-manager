'use client';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useState, FormEvent } from 'react';
import { Shell } from '../../../components/shell';
import {
  useCompare,
  statusLabels,
  metricLabels,
  ComparisonReport,
} from '../../../components/card-compare';
function FilePanel({
  file,
  edit,
  act,
}: {
  file: any;
  edit: boolean;
  act: (suffix: string, method: string, body?: any) => Promise<void>;
}) {
  const meta = file.parsed_meta || {};
  const [mapping, setMapping] = useState<Record<string, number>>(
      meta.mapping || meta.proposed_mapping || {},
    ),
    [side, setSide] = useState(meta.side || 'a'),
    [row, setRow] = useState(meta.header_row || 0),
    [depth, setDepth] = useState(meta.header_depth || 1),
    [busy, setBusy] = useState(false);
  const [from, setFrom] = useState(file.period_from || ''),
    [to, setTo] = useState(file.period_to || '');
  async function confirm() {
    setBusy(true);
    try {
      await act(`/files/${file.id}/confirm`, 'POST', {
        mapping,
        side,
        header_row: row,
        header_depth: depth,
        period_from: from || undefined,
        period_to: to || undefined,
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="panel"
      open={file.parsed_status === 'manual' || file.parsed_status === 'pending'}
    >
      <summary>
        {file.original_name} ·{' '}
        {
          (
            {
              pending: 'Ожидает подтверждения',
              parsed: 'Импортирован',
              partial: 'Частично импортирован',
              failed: 'Ошибка',
              manual: 'Файл не распознан — ручное сопоставление',
            } as any
          )[file.parsed_status]
        }{' '}
        · {meta.side?.toUpperCase() || 'Сторона не выбрана'}
      </summary>
      {file.error && <p className="error">{file.error}</p>}
      <p>
        Период: {file.period_from || '—'} — {file.period_to || '—'} ·
        Импортировано: {meta.imported ?? 0}
      </p>
      {meta.preview && (
        <div className="table-wrap">
          <table>
            <tbody>
              {meta.preview.map((r: any[], i: number) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j}>{String(v ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {meta.warnings?.map((w: string, i: number) => (
        <p key={i}>{w}</p>
      ))}
      {edit && (
        <>
          <div className="form-grid">
            <label>
              Сторона
              <select value={side} onChange={(e) => setSide(e.target.value)}>
                <option value="a">A — до изменений</option>
                <option value="b">B — после изменений</option>
              </select>
            </label>
            <label>
              Строка заголовка (с 1)
              <input
                type="number"
                min="1"
                max="10000"
                value={row + 1}
                onChange={(e) => setRow(Number(e.target.value) - 1)}
              />
            </label>
            <label>
              Строк в заголовке
              <input
                type="number"
                min="1"
                max="3"
                value={depth}
                onChange={(e) => setDepth(Number(e.target.value))}
              />
            </label>
            <label>
              Замер с
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              Замер по
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
          </div>
          <p>
            Пустые даты наследуются из выбранного периода кейса. Один файл —
            один замер; повторное подтверждение заменяет его строки.
          </p>
          <div className="form-grid">
            {Object.entries(metricLabels).map(([field, label]) => (
              <label key={field}>
                {label}
                <select
                  aria-label={`Колонка ${label}`}
                  value={mapping[field] ?? ''}
                  onChange={(e) =>
                    setMapping((m) => {
                      const next = { ...m };
                      if (e.target.value === '') delete next[field];
                      else next[field] = Number(e.target.value);
                      return next;
                    })
                  }
                >
                  <option value="">Не импортировать</option>
                  {(meta.columns || []).map((col: string, i: number) => (
                    <option key={i} value={i}>
                      {i + 1}: {col || 'Без заголовка'}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <button
            disabled={busy || mapping.nm_id === undefined}
            onClick={() => void confirm()}
          >
            {busy ? 'Импорт…' : 'Подтвердить сопоставление и импорт'}
          </button>{' '}
          <button
            disabled={busy}
            className="quiet"
            onClick={() => void act(`/files/${file.id}`, 'DELETE')}
          >
            Удалить файл и строки
          </button>
        </>
      )}
    </details>
  );
}
export default function Detail() {
  const { id } = useParams<{ id: string }>();
  const { api, view, edit } = useCompare();
  const [data, setData] = useState<any>(),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0),
    [report, setReport] = useState<any>(),
    [selection, setSelection] = useState<any>(),
    [busy, setBusy] = useState(false),
    [conclusion, setConclusion] = useState('');
  const base = `/card-compare/cases/${id}`;
  useEffect(() => {
    if (!view) return;
    let active = true;
    api<any>(base)
      .then((d) => {
        if (active) {
          setData(d);
          setConclusion(d.conclusion || '');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, base, view, revision]);
  async function act(suffix: string, method: string, body?: any) {
    setError('');
    try {
      await api(base + suffix, {
        method,
        body:
          body === undefined
            ? undefined
            : body instanceof FormData
              ? body
              : JSON.stringify(body),
      });
      setRevision((v) => v + 1);
      setReport(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d: any = Object.fromEntries(new FormData(e.currentTarget));
    for (const k of Object.keys(d))
      if (k.includes('date') || k.startsWith('period_')) d[k] = d[k] || null;
    for (const k of ['point_a', 'point_b']) {
      try {
        d[k] = d[k] ? JSON.parse(d[k]) : null;
      } catch {
        setError('Точки A/B должны содержать корректный JSON-объект');
        return;
      }
    }
    setBusy(true);
    try {
      await act('', 'PATCH', d);
    } finally {
      setBusy(false);
    }
  }
  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      await act('/files', 'POST', new FormData(e.currentTarget));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell module="card_compare">
      <Link href="/card-compare">← Все кейсы</Link>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!data ? (
        <p>Загрузка…</p>
      ) : (
        <>
          <h1>{data.name}</h1>
          <p>
            {data.nm_id} · {data.legal_entity || 'Юрлицо не задано'} ·{' '}
            <span className="badge">{statusLabels[data.status]}</span>
          </p>
          {edit ? (
            <form className="panel" key={data.updated_at} onSubmit={save}>
              <div className="form-grid">
                <label>
                  Название
                  <input name="name" required defaultValue={data.name} />
                </label>
                <label>
                  Юрлицо
                  <input
                    name="legal_entity"
                    defaultValue={data.legal_entity || ''}
                  />
                </label>
                <label>
                  Статус
                  <select name="status" defaultValue={data.status}>
                    {Object.entries(statusLabels).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Цель
                  <textarea name="goal" defaultValue={data.goal || ''} />
                </label>
                <label>
                  Что изменили
                  <textarea name="changes" defaultValue={data.changes || ''} />
                </label>
                <label>
                  Дата изменения
                  <input
                    type="date"
                    name="change_date"
                    defaultValue={data.change_date || ''}
                  />
                </label>
                {['a', 'b'].flatMap((s) =>
                  ['from', 'to'].map((end) => (
                    <label key={s + end}>
                      Период {s.toUpperCase()} {end === 'from' ? 'с' : 'по'}
                      <input
                        type="date"
                        name={`period_${s}_${end}`}
                        defaultValue={data[`period_${s}_${end}`] || ''}
                      />
                    </label>
                  )),
                )}
              </div>
              <details>
                <summary>Заметки точек A/B (JSON)</summary>
                {['a', 'b'].map((s) => (
                  <label key={s}>
                    Точка {s.toUpperCase()}
                    <textarea
                      name={`point_${s}`}
                      defaultValue={
                        data[`point_${s}`]
                          ? JSON.stringify(data[`point_${s}`], null, 2)
                          : ''
                      }
                    />
                  </label>
                ))}
              </details>
              <label>
                Вывод
                <textarea
                  name="conclusion"
                  rows={8}
                  value={conclusion}
                  onChange={(e) => setConclusion(e.target.value)}
                />
              </label>
              <label>
                Следующий шаг
                <textarea
                  name="next_step"
                  defaultValue={data.next_step || ''}
                />
              </label>
              <button disabled={busy}>Сохранить</button>{' '}
              <button
                type="button"
                className="quiet"
                onClick={() =>
                  setConclusion(JSON.stringify(data.calculation.draft, null, 2))
                }
              >
                Подставить черновик вывода
              </button>
            </form>
          ) : (
            <div className="panel">
              <p>Цель: {data.goal || '—'}</p>
              <p>Изменения: {data.changes || '—'}</p>
            </div>
          )}
          <section className="panel">
            <h2>Конкуренты</h2>
            {!data.competitors.length && <p>Конкуренты не добавлены</p>}
            {data.competitors.map((c: any) => (
              <div className="panel" key={c.id}>
                <p>
                  {c.nm_id} · {c.name || 'Без названия'} ·{' '}
                  {c.kind === 'direct' ? 'Прямой' : 'Косвенный'}{' '}
                  {c.is_excluded ? `· Исключён: ${c.exclude_reason}` : ''}
                </p>
                {edit && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const reason = String(
                        new FormData(e.currentTarget).get('reason'),
                      );
                      void act(`/competitors/${c.id}`, 'PATCH', {
                        is_excluded: !c.is_excluded,
                        exclude_reason: reason || undefined,
                      });
                    }}
                  >
                    <input
                      name="reason"
                      aria-label={`Причина исключения ${c.nm_id}`}
                      placeholder="Причина исключения"
                      required={!c.is_excluded}
                    />
                    <button>
                      {c.is_excluded ? 'Вернуть в сравнение' : 'Исключить'}
                    </button>
                  </form>
                )}
              </div>
            ))}
            {edit && (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act(
                      '/competitors',
                      'POST',
                      Object.fromEntries(new FormData(e.currentTarget)),
                    );
                  }}
                >
                  <div className="form-grid">
                    <label>
                      nm_id конкурента
                      <input name="nm_id" required pattern="[1-9][0-9]{0,31}" />
                    </label>
                    <label>
                      Название конкурента
                      <input name="name" maxLength={500} />
                    </label>
                    <label>
                      Тип конкурента
                      <select name="kind">
                        <option value="direct">Прямой</option>
                        <option value="indirect">Косвенный</option>
                      </select>
                    </label>
                  </div>
                  <button>Добавить конкурента</button>
                </form>
                <button
                  className="quiet"
                  onClick={() =>
                    void api<any>(base + '/selection', { method: 'POST' })
                      .then(setSelection)
                      .catch((e) => setError(e.message))
                  }
                >
                  Предложить 10 кандидатов
                </button>
                {selection && (
                  <>
                    <p>{selection.message}</p>
                    {selection.limitations.map((s: string) => (
                      <p key={s}>{s}</p>
                    ))}
                    {selection.items.map((s: any) => (
                      <p key={s.nm_id}>
                        {s.nm_id} · {s.name} — {s.reason}{' '}
                        <button
                          onClick={() =>
                            void act('/competitors', 'POST', {
                              nm_id: s.nm_id,
                              name: s.name,
                              kind: 'direct',
                            })
                          }
                        >
                          Добавить
                        </button>
                      </p>
                    ))}
                  </>
                )}
              </>
            )}
          </section>
          <h2>Файлы и замеры</h2>
          {edit && (
            <form className="panel" onSubmit={upload}>
              <label>
                Выгрузка XLSX, CSV или ZIP (до 10 МБ)
                <input
                  type="file"
                  name="file"
                  accept=".xlsx,.csv,.zip"
                  required
                />
              </label>
              <button disabled={busy}>
                {busy ? 'Загрузка…' : 'Загрузить для предпросмотра'}
              </button>
            </form>
          )}
          {!data.files.length && <p>Файлов пока нет. Загрузите точку A.</p>}
          {data.files.map((f: any) => (
            <FilePanel
              key={f.id + f.parsed_status + String(f.parsed_meta?.side)}
              file={f}
              edit={edit}
              act={act}
            />
          ))}
          <button
            onClick={() =>
              void api<any>(base + '/report')
                .then(setReport)
                .catch((e) => setError(e.message))
            }
          >
            Сформировать отчёт
          </button>
          <ComparisonReport report={report || data.calculation} />
        </>
      )}
    </Shell>
  );
}
