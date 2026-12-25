function modelKey(p: any): string {
  return String(
    p.raw?.model_id ||
      p.raw?.model ||
      p.name
        ?.toLowerCase()
        .replace(/\b\d+\b/g, '')
        .replace(/(черн\S*|бел\S*|красн\S*|син\S*|зелен\S*|бежев\S*)/g, '')
        .replace(/(?:принт|рисунок).*$/, '')
        .replace(/\s+/g, ' ')
        .trim() ||
      p.nm_id,
  );
}
export function selectCandidates(
  own: any,
  candidates: any[],
  completed: string[] = [],
) {
  const done = new Set(completed),
    seen = new Set<string>([modelKey(own || {})]);
  const season = own?.raw?.season;
  const words = (s: string) =>
    s
      .toLowerCase()
      .split(/[^а-яa-z0-9]+/)
      .filter((w) => w.length > 3);
  const target = words(own?.name || '');
  const scored = candidates
    .filter(
      (p) =>
        p.nm_id !== own?.nm_id &&
        !done.has(p.nm_id) &&
        !/рюкзак/i.test(p.name || '') &&
        (!season || !p.raw?.season || p.raw.season === season),
    )
    .map((p) => ({
      ...p,
      score: words(p.name || '').filter((w) => target.includes(w)).length,
    }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || a.nm_id.localeCompare(b.nm_id));
  const eligible = scored.filter((p) => {
    const model = modelKey(p);
    if (seen.has(model)) return false;
    seen.add(model);
    return true;
  });
  const groups = new Map<string, any[]>();
  for (const p of eligible) {
    const entity = p.raw?.legal_entity;
    if (entity) groups.set(entity, [...(groups.get(entity) || []), p]);
  }
  const pair = [...groups.entries()]
    .filter(([, v]) => v.length >= 5)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(0, 2);
  const balanced = pair.length === 2;
  const selected = balanced
    ? pair.flatMap(([, v]) => v.slice(0, 5))
    : eligible.slice(0, 10);
  return {
    items: selected.map((p) => ({
      nm_id: p.nm_id,
      name: p.name,
      brand: p.brand,
      legal_entity: p.raw?.legal_entity ?? null,
      reason: `Похожее название (${p.score} общих слов); отдельная модель; нет завершённого сравнения${season && p.raw?.season ? ' ; сезон совпадает' : ''}${balanced ? '; квота 5/5 по юрлицам' : ''}`,
    })),
    balanced,
    message: selected.length
      ? 'Предложение: проверьте релевантность и добавьте нужных конкурентов'
      : 'Подходящих конкурентов нет',
    limitations: [
      'Подбор только по локальному каталогу. Отсутствующие сезон и юрлицо не угадываются.',
      'Варианты цветов/принтов объединяются по model_id или нормализованному названию; проверьте группы вручную.',
      ...(balanced
        ? []
        : ['Для квоты 5/5 недостаточно известных юрлиц или разных моделей.']),
    ],
  };
}
