'use client';
import { ErrorState, Button, Input, Select } from '../../../components/ui';
import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Shell } from '../../../components/shell';
import { useAbAccess } from '../../../components/ab';
function FilePreview({ file }: { file?: File }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return src ? (
    <img
      src={src}
      alt="Превью"
      width={100}
      height={120}
      style={{ objectFit: 'contain' }}
    />
  ) : null;
}
export default function NewTest() {
  const { api, edit, view } = useAbAccess();
  const router = useRouter();
  const [products, setProducts] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [campaignId, setCampaignId] = useState('');
  const [linked, setLinked] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [variants, setVariants] = useState<
    { label: string; file?: File; url: string }[]
  >([
    { label: 'A', url: '' },
    { label: 'B', url: '' },
  ]);
  useEffect(() => {
    if (!edit) return;
    let active = true;
    async function all(path: string) {
      const items: any[] = [];
      for (let page = 1; ; page++) {
        const d = await api<any>(`${path}?limit=100&page=${page}`);
        items.push(...d.items);
        if (items.length >= d.total || !d.items.length) return items;
      }
    }
    void Promise.all([all('/products'), all('/campaigns')])
      .then(([p, c]) => {
        if (active) {
          setProducts(p);
          setCampaigns(c);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, edit]);
  useEffect(() => {
    setLinked(null);
    if (!campaignId) return;
    let active = true;
    api<any>(`/campaigns/${campaignId}`)
      .then((d) => {
        if (active) setLinked(d.products);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, campaignId]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    if (variants.some((v) => !v.file && !v.url)) {
      setError('У каждого варианта должно быть изображение или HTTPS URL');
      return;
    }
    setBusy(true);
    try {
      const data: any = Object.fromEntries(new FormData(e.currentTarget));
      for (const key of [
        'control_hours',
        'min_impressions',
        'wilson_z',
        'winner_threshold_pp',
      ])
        data[key] = Number(data[key]);
      data.daily_impressions = data.daily_impressions
        ? Number(data.daily_impressions)
        : null;
      data.variants = variants.map((v, i) => ({
        label: v.label,
        image_url: v.file ? null : v.url,
        sort_order: i,
      }));
      const t = await api<any>('/ab-tests', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      setCreated(t.id);
      const detail = await api<any>(`/ab-tests/${t.id}`);
      for (const v of variants) {
        if (!v.file) continue;
        const form = new FormData();
        form.set('image', v.file);
        const target = detail.variants.find((x: any) => x.label === v.label);
        await api(`/ab-tests/${t.id}/variants/${target.id}`, {
          method: 'PATCH',
          body: form,
        });
      }
      router.push(`/ab-tests/${t.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell module="ab_tests">
      <h1>Создать тест</h1>
      {view && !edit ? (
        <p>Недостаточно прав для создания</p>
      ) : (
        <form className="panel" onSubmit={submit}>
          {error && <ErrorState message={error} />}
          {created ? (
            <p>
              Черновик создан. Если загрузка прервалась, продолжите в{' '}
              <Link href={`/ab-tests/${created}`}>карточке теста →</Link>
            </p>
          ) : (
            <>
              <div className="form-grid">
                <label>
                  Товар
                  <Select
                    name="product_id"
                    key={campaignId + String(linked === null)}
                    required
                    disabled={!campaignId || linked === null}
                  >
                    <option value="">Выберите товар</option>
                    {(linked?.length ? linked : products).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nm_id} · {p.name}
                      </option>
                    ))}
                  </Select>
                </label>
                <label>
                  Кампания
                  <Select
                    name="campaign_id"
                    required
                    value={campaignId}
                    onChange={(e) => setCampaignId(e.target.value)}
                  >
                    <option value="">Выберите кампанию</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.wb_campaign_id} · {c.name || 'Без названия'}
                      </option>
                    ))}
                  </Select>
                  {!campaigns.length && (
                    <Link href="/campaigns">Синхронизируйте кампании →</Link>
                  )}
                </label>
                <label>
                  Название
                  <Input name="name" required maxLength={255} />
                </label>
                <label>
                  Гипотеза
                  <Input name="hypothesis" maxLength={10000} />
                </label>
                <label>
                  Стратегия
                  <Select name="strategy">
                    <option value="daily">
                      Последовательное сравнение по дням
                    </option>
                    <option value="impressions">По квотам показов</option>
                  </Select>
                </label>
                {[
                  ['control_hours', 'Интервал снимков, часы', '1'],
                  ['min_impressions', 'Минимум показов', '1000'],
                  ['wilson_z', 'Коэффициент z', '1.96'],
                  ['winner_threshold_pp', 'Порог победы, п.п.', '0.5'],
                  ['daily_impressions', 'План показов в сутки', '2000'],
                ].map(([key, title, value]) => (
                  <label key={key}>
                    {title}
                    <Input
                      type="number"
                      step={
                        key.includes('wilson') || key.includes('threshold')
                          ? '.01'
                          : '1'
                      }
                      min={
                        key.includes('threshold')
                          ? 0
                          : key.includes('wilson')
                            ? 0.1
                            : 1
                      }
                      name={key}
                      defaultValue={value}
                      required={key !== 'daily_impressions'}
                    />
                  </label>
                ))}
              </div>
              <h2>Варианты обложек</h2>
              {variants.map((v, i) => (
                <div className="panel" key={i}>
                  <label>
                    Подпись {i + 1}
                    <Input
                      required
                      maxLength={64}
                      value={v.label}
                      onChange={(e) =>
                        setVariants((a) =>
                          a.map((x, j) =>
                            j === i ? { ...x, label: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    Изображение PNG/JPEG/WebP, до 10 МБ
                    <Input
                      aria-label={`Изображение ${i + 1}`}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file && file.size > 10 * 1024 * 1024) {
                          setError('Файл больше 10 МБ');
                          return;
                        }
                        setVariants((a) =>
                          a.map((x, j) => (j === i ? { ...x, file } : x)),
                        );
                      }}
                    />
                  </label>
                  <FilePreview file={v.file} />
                  <label>
                    Или HTTPS URL
                    <Input
                      type="url"
                      value={v.url}
                      onChange={(e) =>
                        setVariants((a) =>
                          a.map((x, j) =>
                            j === i ? { ...x, url: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
              ))}
              <Button
                type="button"
                className="quiet"
                disabled={variants.length >= 20}
                onClick={() =>
                  setVariants((a) => [
                    ...a,
                    { label: String.fromCharCode(65 + a.length), url: '' },
                  ])
                }
              >
                + Вариант
              </Button>{' '}
              <Button disabled={busy}>
                {busy ? 'Создание…' : 'Создать черновик'}
              </Button>
            </>
          )}
        </form>
      )}
    </Shell>
  );
}
