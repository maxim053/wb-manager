'use client';
import {
  ErrorState,
  Button,
  Input,
  Select,
  Pagination,
  Spinner,
} from '../../../components/ui';
import { FormEvent, useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Shell } from '../../../components/shell';
import {
  useAbAccess,
  StrategyCards,
  shortStrategy,
} from '../../../components/ab';
import { AssetImage } from '../../../components/asset-image';
function FilePreview({ file }: { file: File }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return src ? <img src={src} alt={file.name} /> : null;
}
const dayCount = (n: number) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'unit',
    unit: 'day',
    unitDisplay: 'long',
  }).format(n);
const tomorrow = () =>
  new Date(Date.now() + 86400000 + 3 * 3600000).toISOString().slice(0, 10);
export default function NewTest() {
  const { api, edit } = useAbAccess();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState(0),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(1),
    [catalog, setCatalog] = useState<any>(null),
    [loading, setLoading] = useState(false),
    [product, setProduct] = useState<any>(null),
    [campaign, setCampaign] = useState(''),
    [name, setName] = useState(''),
    [files, setFiles] = useState<File[]>([]),
    [strategy, setStrategy] = useState('daily'),
    [day, setDay] = useState(tomorrow),
    [start, setStart] = useState(10),
    [end, setEnd] = useState(22),
    [budget, setBudget] = useState(''),
    [days, setDays] = useState(5),
    [daily, setDaily] = useState(2000),
    [minimum, setMinimum] = useState(400),
    [lift, setLift] = useState(10),
    [equal, setEqual] = useState(false),
    [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [created, setCreated] = useState<string | null>(null);
  useEffect(() => {
    if (step > 0) formRef.current?.scrollIntoView({ block: 'start' });
  }, [step]);
  useEffect(() => {
    if (
      new URLSearchParams(window.location.search).get('strategy') ===
      'impressions'
    )
      setStrategy('impressions');
  }, []);
  useEffect(() => {
    if (!edit) return;
    let active = true;
    setLoading(true);
    const timer = setTimeout(() => {
      api<any>(
        `/ab-tests/catalog?search=${encodeURIComponent(search)}&page=${page}${product ? '&product_id=' + product.id : ''}`,
      )
        .then((d) => {
          if (active) {
            setCatalog(d);
            setError('');
          }
        })
        .catch((e) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, edit, search, page, product]);
  async function addFiles(list: FileList | null) {
    if (!list) return;
    setError('');
    setBusy(true);
    try {
      const incoming = Array.from(list);
      if (files.length + incoming.length > 5)
        throw new Error('В одном тесте — от 2 до 5 фотографий.');
      for (const file of incoming) {
        if (
          !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
          file.size > 10 * 1024 * 1024
        )
          throw new Error('Нужны JPG, PNG или WebP до 10 МБ.');
        const bitmap = await createImageBitmap(file);
        const valid = bitmap.width >= 700 && bitmap.height >= 900;
        bitmap.close();
        if (!valid)
          throw new Error(
            'Размер каждой фотографии — не меньше 700 × 900 пикселей.',
          );
      }
      setFiles((v) => [...v, ...incoming]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function validate() {
    if (step === 0 && (!product || !campaign || !name.trim()))
      return 'Выберите товар, активную кампанию и название теста.';
    if (step === 1 && files.length < 2)
      return 'Добавьте минимум две фотографии.';
    if (step === 2) {
      if (!day || end - start < 3)
        return 'Укажите дату и окно длительностью не меньше трёх часов.';
      if (
        new Date(
          `${day}T${String(start).padStart(2, '0')}:00:00+03:00`,
        ).getTime() <= Date.now()
      )
        return 'Начало теста должно быть в будущем.';
      if (!(Number(budget) > 0)) return 'Укажите плановый дневной бюджет.';
      if (!equal) return 'Подтвердите одинаковые условия сравнения.';
      if (
        strategy === 'impressions' &&
        (days < files.length || days > 20 || daily < minimum)
      )
        return 'Максимум дней — от числа фото до 20; ожидаемых показов должно быть не меньше минимального порога.';
      if (minimum < 1 || lift < 0 || lift > 1000)
        return 'Проверьте дополнительные настройки.';
    }
    return '';
  }
  function next(e: FormEvent) {
    e.preventDefault();
    const issue = validate();
    setError(issue);
    if (!issue) setStep((v) => Math.min(3, v + 1));
  }
  async function save(launch: boolean) {
    setError('');
    if (launch && !consent) {
      setError('Подтвердите автоматическую смену обложек.');
      return;
    }
    setBusy(true);
    try {
      const schedule = {
        first_day: day,
        start_hour: start,
        end_hour: end,
        budget: Number(budget),
        max_days: Math.max(days, files.length),
        min_impressions: minimum,
        min_lift_percent: lift,
        daily_impressions: daily,
        equal_conditions: equal,
      };
      const t = await api<any>('/ab-tests', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          product_id: product.id,
          campaign_id: campaign,
          strategy,
          control_hours: 1,
          min_impressions: minimum,
          daily_impressions: daily,
          schedule,
          variants: files.map((_, i) => ({
            label: `Фото ${i + 1}`,
            sort_order: i,
          })),
        }),
      });
      setCreated(t.id);
      const draft = await api<any>(`/ab-tests/${t.id}`);
      for (let i = 0; i < files.length; i++) {
        const variant = draft.variants.find(
          (v: any) => v.label === `Фото ${i + 1}`,
        );
        const body = new FormData();
        body.set('image', files[i]);
        await api(`/ab-tests/${t.id}/variants/${variant.id}`, {
          method: 'PATCH',
          body,
        });
      }
      if (launch)
        await api(`/ab-tests/${t.id}/start`, {
          method: 'POST',
          body: JSON.stringify({ consent: true }),
        });
      router.push(`/ab-tests/${t.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const selectedCampaign = catalog?.campaigns.find(
    (c: any) => c.id === campaign,
  );
  return (
    <Shell module="ab_tests">
      <div className="ab-studio ab-wizard">
        <Link href="/ab-tests">← Все тесты</Link>
        <div>
          <h1>Новый тест обложек</h1>
          <p>Только то, что нужно для честного сравнения фотографий.</p>
        </div>
        {!edit ? (
          <p className="notice">Недостаточно прав для создания теста.</p>
        ) : (
          <>
            <ol className="ab-steps">
              {['Товар', 'Фотографии', 'Расписание', 'Проверка'].map(
                (label, i) => (
                  <li
                    key={label}
                    aria-current={step === i ? 'step' : undefined}
                    className={step === i ? 'current' : step > i ? 'done' : ''}
                  >
                    <span>{step > i ? '✓' : i + 1}</span>
                    {label}
                  </li>
                ),
              )}
            </ol>
            {error && <ErrorState message={error} />}
            {created ? (
              <section className="panel">
                <h2>Черновик сохранён</h2>
                <p>
                  Если загрузка фото или планирование прервались, продолжите в
                  карточке. Повторный тест не создаётся.
                </p>
                <Link className="button primary" href={`/ab-tests/${created}`}>
                  Открыть черновик
                </Link>
              </section>
            ) : (
              <form
                ref={formRef}
                onSubmit={next}
                className="panel ab-wizard-panel"
              >
                {step === 0 && (
                  <>
                    <h2>Какой товар сравниваем?</h2>
                    <label>
                      Найти товар
                      <Input
                        placeholder="Название, артикул WB или продавца"
                        value={search}
                        onChange={(e) => {
                          setSearch(e.target.value);
                          setPage(1);
                        }}
                      />
                    </label>
                    {product && (
                      <div className="ab-selection">
                        <strong>{product.name || 'Товар'}</strong>
                        <span>Артикул WB {product.nm_id}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            setProduct(null);
                            setCampaign('');
                          }}
                        >
                          Изменить выбор
                        </Button>
                      </div>
                    )}
                    {!product &&
                      (loading ? (
                        <Spinner />
                      ) : (
                        <>
                          <div className="ab-product-options">
                            {catalog?.products.map((p: any) => (
                              <button
                                type="button"
                                className="ab-product-option"
                                key={p.id}
                                onClick={() => {
                                  setProduct(p);
                                  setCampaign('');
                                  setName(
                                    `Обложки · ${p.name || p.nm_id}`.slice(
                                      0,
                                      255,
                                    ),
                                  );
                                }}
                              >
                                <span className="ab-product-thumb">
                                  <AssetImage
                                    src={
                                      typeof p.photos?.[0] === 'string'
                                        ? p.photos[0]
                                        : p.photos?.[0]?.big
                                    }
                                    alt=""
                                  />
                                </span>
                                <span className="ab-product-copy">
                                  <strong title={p.name || 'Без названия'}>
                                    {p.name || 'Без названия'}
                                  </strong>
                                  <small>WB {p.nm_id}</small>
                                  <small
                                    className="ab-product-vendor"
                                    title={
                                      p.vendor_code || 'Без артикула продавца'
                                    }
                                  >
                                    {p.vendor_code || 'Без артикула продавца'}
                                  </small>
                                </span>
                              </button>
                            ))}
                          </div>
                          {catalog && !catalog.products.length && (
                            <p className="notice">
                              Товары не найдены. Измените поиск или
                              синхронизируйте каталог.
                            </p>
                          )}
                          <Pagination
                            page={page}
                            total={catalog?.total}
                            limit={12}
                            onChange={setPage}
                          />
                        </>
                      ))}
                    {product &&
                      (loading ? (
                        <Spinner label="Ищем кампании товара…" />
                      ) : (
                        <>
                          <label>
                            Активная рекламная кампания
                            <Select
                              value={campaign}
                              onChange={(e) => setCampaign(e.target.value)}
                            >
                              <option value="">Выберите кампанию</option>
                              {catalog?.campaigns.map((c: any) => (
                                <option key={c.id} value={c.id}>
                                  {c.name || `Кампания ${c.wb_campaign_id}`}
                                </option>
                              ))}
                            </Select>
                            <small>
                              Показываем только активные кампании, связанные с
                              этим товаром.
                            </small>
                          </label>
                          {!catalog?.campaigns.length && (
                            <p className="notice">
                              Подходящих кампаний пока нет. Проверьте связи
                              товаров и синхронизацию в разделе «Кампании»;
                              данные WB обновляются с учётом лимитов.
                            </p>
                          )}
                          <label>
                            Название теста
                            <Input
                              maxLength={255}
                              value={name}
                              onChange={(e) => setName(e.target.value)}
                            />
                          </label>
                        </>
                      ))}
                  </>
                )}
                {step === 1 && (
                  <>
                    <h2>Добавьте 2–5 обложек</h2>
                    <p>
                      JPG, PNG или WebP, до 10 МБ, не меньше 700 × 900 пикселей.
                      Порядок можно изменить.
                    </p>
                    <div className="ab-upload-zone">
                      <label>
                        Выбрать фотографии
                        <Input
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp"
                          disabled={busy || files.length >= 5}
                          onChange={(e) => {
                            void addFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    <div className="ab-photo-grid">
                      {files.map((file, i) => (
                        <div
                          className="ab-photo-tile"
                          key={`${i}-${file.name}`}
                        >
                          <FilePreview file={file} />
                          <strong>Фото {i + 1}</strong>
                          <small>{file.name}</small>
                          <div className="actions">
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={!i || busy}
                              aria-label={`Переместить фото ${i + 1} влево`}
                              onClick={() =>
                                setFiles((v) => {
                                  const a = [...v];
                                  [a[i - 1], a[i]] = [a[i], a[i - 1]];
                                  return a;
                                })
                              }
                            >
                              ←
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busy}
                              onClick={() =>
                                setFiles((v) => v.filter((_, j) => j !== i))
                              }
                            >
                              Удалить
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                {step === 2 && (
                  <>
                    <h2>Когда и как сравниваем?</h2>
                    <StrategyCards value={strategy} onChange={setStrategy} />
                    <div className="ab-form-grid">
                      <label>
                        Первый день
                        <Input
                          type="date"
                          value={day}
                          onChange={(e) => setDay(e.target.value)}
                        />
                      </label>
                      <label>
                        Дневной бюджет, ₽
                        <Input
                          type="number"
                          min="1"
                          max="100000000"
                          placeholder="Например, 1500"
                          value={budget}
                          onChange={(e) => setBudget(e.target.value)}
                        />
                        <small>
                          Для плана. Сервис не меняет бюджет и ставки в WB.
                        </small>
                      </label>
                      <label>
                        Начало, МСК
                        <Select
                          value={start}
                          onChange={(e) => setStart(Number(e.target.value))}
                        >
                          {Array.from({ length: 22 }, (_, h) => (
                            <option key={h} value={h}>
                              {String(h).padStart(2, '0')}:00
                            </option>
                          ))}
                        </Select>
                      </label>
                      <label>
                        Окончание, МСК
                        <Select
                          value={end}
                          onChange={(e) => setEnd(Number(e.target.value))}
                        >
                          {Array.from({ length: 22 }, (_, i) => i + 3).map(
                            (h) => (
                              <option key={h} value={h}>
                                {String(h).padStart(2, '0')}:00
                              </option>
                            ),
                          )}
                        </Select>
                      </label>
                      {strategy === 'impressions' && (
                        <>
                          <label>
                            Ожидаемые показы за день
                            <Input
                              type="number"
                              min={minimum}
                              max="100000000"
                              value={daily}
                              onChange={(e) => setDaily(Number(e.target.value))}
                            />
                            <small>
                              Квоты распределяются между фото; недобор
                              переносится.
                            </small>
                          </label>
                          <label>
                            Максимум дней
                            <Input
                              type="number"
                              min={files.length}
                              max="20"
                              value={days}
                              onChange={(e) => setDays(Number(e.target.value))}
                            />
                            <small>
                              Каждому фото нужны данные минимум за два дня.
                            </small>
                          </label>
                        </>
                      )}
                    </div>
                    <p className="notice">
                      {strategy === 'daily'
                        ? `${files.length} фото = ${dayCount(files.length)}. Каждый день тестируется одна обложка.`
                        : 'Порядок фото меняется каждый день, переключение — по набранным показам.'}{' '}
                      После дневного окна возвращается исходная обложка. WB
                      может подтверждать изменения с задержкой.
                    </p>
                    <label className="ab-check">
                      <Input
                        type="checkbox"
                        checked={equal}
                        onChange={(e) => setEqual(e.target.checked)}
                      />
                      <span>
                        На время теста сохраню одинаковые цену, ставки, бюджет и
                        остальные фото товара.
                      </span>
                    </label>
                    <details className="ab-disclosure">
                      <summary>Дополнительные настройки результата</summary>
                      <div className="ab-form-grid">
                        <label>
                          Минимум показов на фото
                          <Input
                            type="number"
                            min="1"
                            max="100000000"
                            value={minimum}
                            onChange={(e) => setMinimum(Number(e.target.value))}
                          />
                        </label>
                        <label>
                          Минимальный относительный отрыв CTR, %
                          <Input
                            type="number"
                            min="0"
                            max="1000"
                            value={lift}
                            onChange={(e) => setLift(Number(e.target.value))}
                          />
                        </label>
                      </div>
                      <small>
                        По умолчанию: 400 показов, отрыв 10% и непересекающиеся
                        95% интервалы Уилсона. Без достаточных данных победитель
                        не назначается.
                      </small>
                    </details>
                  </>
                )}
                {step === 3 && (
                  <>
                    <h2>Всё готово к сравнению</h2>
                    <dl className="ab-review">
                      <div>
                        <dt>Товар</dt>
                        <dd>
                          {product?.name} · WB {product?.nm_id}
                        </dd>
                      </div>
                      <div>
                        <dt>Кампания</dt>
                        <dd>
                          {selectedCampaign?.name ||
                            selectedCampaign?.wb_campaign_id}
                        </dd>
                      </div>
                      <div>
                        <dt>Сценарий</dt>
                        <dd>
                          {shortStrategy(strategy)} · {files.length} фото
                        </dd>
                      </div>
                      <div>
                        <dt>Расписание</dt>
                        <dd>
                          С {day}, {start}:00–{end}:00 МСК ·{' '}
                          {strategy === 'daily'
                            ? dayCount(files.length)
                            : `до ${days} дней`}
                        </dd>
                      </div>
                      <div>
                        <dt>Плановый бюджет</dt>
                        <dd>
                          {Number(budget).toLocaleString('ru-RU')} ₽ в день
                        </dd>
                      </div>
                    </dl>
                    <div className="ab-photo-grid">
                      {files.map((file, i) => (
                        <div className="ab-photo-tile" key={i}>
                          <FilePreview file={file} />
                          <strong>Фото {i + 1}</strong>
                        </div>
                      ))}
                    </div>
                    <p className="notice">
                      При планировании сохраним исходную обложку. В заданные
                      часы сервис будет менять первое фото; при паузе, остановке
                      и завершении — запрашивать его возврат. Завершение
                      подтверждается только после ответа WB. Лимит загрузки
                      может отложить переключение.
                    </p>
                    {catalog && !catalog.worker_enabled && !catalog.mock && (
                      <p className="error">
                        Планировщик выключен. Сейчас можно сохранить только
                        черновик.
                      </p>
                    )}
                    <label className="ab-check">
                      <Input
                        type="checkbox"
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                      />
                      <span>
                        Разрешаю автоматическую смену первой фотографии в WB по
                        этому расписанию и возврат исходной обложки.
                      </span>
                    </label>
                  </>
                )}
                <div className="ab-wizard-footer">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy || step === 0}
                    onClick={() => {
                      setStep((v) => v - 1);
                      setError('');
                    }}
                  >
                    Назад
                  </Button>
                  <span>Шаг {step + 1} из 4</span>
                  {step < 3 ? (
                    <Button type="submit" disabled={busy || loading}>
                      Продолжить
                    </Button>
                  ) : (
                    <div className="actions">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void save(false)}
                      >
                        Сохранить черновик
                      </Button>
                      <Button
                        type="button"
                        disabled={
                          busy ||
                          !consent ||
                          (!catalog?.worker_enabled && !catalog?.mock)
                        }
                        onClick={() => void save(true)}
                      >
                        {busy ? 'Сохраняем…' : 'Запланировать'}
                      </Button>
                    </div>
                  )}
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </Shell>
  );
}
