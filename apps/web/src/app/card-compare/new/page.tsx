'use client';
import {
  ErrorState,
  Button,
  Input,
  Select,
  Textarea,
} from '../../../components/ui';
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Shell } from '../../../components/shell';
import { useCompare } from '../../../components/card-compare';
export default function NewCase() {
  const { api, edit, user, modules } = useCompare();
  const router = useRouter();
  const [products, setProducts] = useState<any[]>([]),
    [pid, setPid] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [competitors, setCompetitors] = useState<any[]>([]);
  const productView =
    user?.role === 'admin' || modules.some((m) => m.code === 'products');
  useEffect(() => {
    if (!edit || !productView) return;
    let active = true;
    (async () => {
      const all: any[] = [];
      for (let page = 1; ; page++) {
        const d = await api<any>(`/products?limit=100&page=${page}`);
        all.push(...d.items);
        if (all.length >= d.total || !d.items.length) break;
      }
      if (active) setProducts(all);
    })().catch((e) => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [api, edit, productView]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const d: any = Object.fromEntries(new FormData(e.currentTarget));
    if (pid) {
      d.product_id = pid;
      delete d.nm_id;
    } else delete d.product_id;
    d.competitors = competitors;
    for (const k of ['period_a_from', 'period_a_to']) if (!d[k]) delete d[k];
    try {
      const c = await api<any>('/card-compare/cases', {
        method: 'POST',
        body: JSON.stringify(d),
      });
      router.push(`/card-compare/${c.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell module="card_compare">
      <h1>Создать кейс</h1>
      {!edit ? (
        <p>Недостаточно прав для создания</p>
      ) : (
        <form className="panel" onSubmit={submit}>
          {error && <ErrorState message={error} />}
          <div className="form-grid">
            <label>
              Название кейса
              <Input name="name" required maxLength={255} />
            </label>
            <label>
              Товар
              <Select
                name="product_id"
                value={pid}
                onChange={(e) => setPid(e.target.value)}
              >
                <option value="">Ввести артикул WB вручную</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nm_id} · {p.name}
                  </option>
                ))}
              </Select>
            </label>
            {!pid && (
              <label>
                Артикул WB
                <Input name="nm_id" required pattern="[1-9][0-9]{0,31}" />
              </label>
            )}
            <label>
              Юрлицо
              <Input name="legal_entity" maxLength={255} />
            </label>
            <label>
              Цель
              <Textarea name="goal" maxLength={20000} />
            </label>
            <label>
              Период A с<Input type="date" name="period_a_from" />
            </label>
            <label>
              Период A по
              <Input type="date" name="period_a_to" />
            </label>
          </div>
          <h2>Конкуренты</h2>
          {competitors.map((c, i) => (
            <div className="form-grid competitor-fields" key={i}>
              <label>
                Артикул конкурента
                <Input
                  required
                  pattern="[1-9][0-9]{0,31}"
                  value={c.nm_id}
                  onChange={(e) =>
                    setCompetitors((a) =>
                      a.map((x, j) =>
                        i === j ? { ...x, nm_id: e.target.value } : x,
                      ),
                    )
                  }
                />
              </label>
              <label>
                Название
                <Input
                  value={c.name}
                  onChange={(e) =>
                    setCompetitors((a) =>
                      a.map((x, j) =>
                        i === j ? { ...x, name: e.target.value } : x,
                      ),
                    )
                  }
                />
              </label>
              <label>
                Тип
                <Select
                  value={c.kind}
                  onChange={(e) =>
                    setCompetitors((a) =>
                      a.map((x, j) =>
                        i === j ? { ...x, kind: e.target.value } : x,
                      ),
                    )
                  }
                >
                  <option value="direct">Прямой</option>
                  <option value="indirect">Косвенный</option>
                </Select>
              </label>
              <Button
                type="button"
                onClick={() =>
                  setCompetitors((a) => a.filter((_, j) => i !== j))
                }
              >
                Убрать
              </Button>
            </div>
          ))}
          <div className="actions">
            <Button
              type="button"
              onClick={() =>
                setCompetitors((a) => [
                  ...a,
                  { nm_id: '', name: '', kind: 'direct' },
                ])
              }
            >
              Добавить конкурента
            </Button>{' '}
            <Button disabled={busy}>
              {busy ? 'Создание…' : 'Создать кейс'}
            </Button>
          </div>
        </form>
      )}
    </Shell>
  );
}
