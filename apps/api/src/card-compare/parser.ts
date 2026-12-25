import ExcelJS from 'exceljs';
import AdmZip from 'adm-zip';
import { parse as parseCsv } from 'csv-parse/sync';
export const MAX_FILE = 10 * 1024 * 1024;
export const numericFields = [
  'position',
  'price',
  'rating',
  'reviews',
  'orders',
  'shows',
  'clicks',
  'ctr',
  'add_to_cart',
  'cart_conversion',
  'buyout',
  'delivery_days',
] as const;
export const aliases: Record<string, string[]> = {
  nm_id: ['артикул', 'артикул wb', 'артикул вб', 'nm id', 'nmid', 'nm_id'],
  name: ['название', 'наименование', 'название товара'],
  description: ['описание'],
  characteristics: ['характеристики'],
  price: ['цена', 'цена ₽', 'цена руб'],
  position: ['позиция', 'позиция в выдаче'],
  rating: ['рейтинг'],
  reviews: ['отзывы', 'количество отзывов'],
  orders: ['заказы', 'заказали товаров'],
  shows: ['показы', 'количество показов'],
  clicks: ['клики', 'переходы', 'переходы в карточку'],
  ctr: ['ctr', 'ctr %', 'кликабельность'],
  add_to_cart: ['корзины', 'добавления в корзину', 'добавили в корзину'],
  cart_conversion: ['конверсия в корзину', 'конверсия в корзину %'],
  buyout: ['выкупы', 'выкупили товаров'],
  delivery_days: ['доставка дней', 'срок доставки'],
  period_from: ['период с', 'дата начала', 'period_from'],
  period_to: ['период по', 'дата окончания', 'period_to'],
};
export type Mapping = Record<string, number>;
const norm = (v: unknown) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\r\n_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
export function numberValue(v: unknown): number | null {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const s = String(v)
    .replace(/[\s\u00a0\u202f%₽]/g, '')
    .replace(/руб\.?/gi, '')
    .replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
export function dateValue(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
  if (!m) {
    const r = s.match(/^(\d{2})[./](\d{2})[./](\d{4})$/);
    if (r) m = [r[0], r[3], r[2], r[1]];
  }
  if (!m) return null;
  const d = `${m[1]}-${m[2]}-${m[3]}`;
  return !Number.isNaN(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d
    ? d
    : null;
}
function zip(buffer: Buffer) {
  const z = new AdmZip(buffer),
    entries = z.getEntries();
  if (
    entries.length > 2000 ||
    entries.reduce((n, e) => n + e.header.size, 0) > 50 * 1024 * 1024
  )
    throw Error('Архив слишком большой после распаковки');
  return entries;
}
export async function readRows(
  buffer: Buffer,
  name: string,
): Promise<unknown[][]> {
  if (buffer.length > MAX_FILE) throw Error('Файл больше 10 МБ');
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'zip') {
    const e = zip(buffer).find(
      (e) =>
        !e.isDirectory &&
        !e.entryName.startsWith('__MACOSX/') &&
        /\.(xlsx|csv)$/i.test(e.entryName),
    );
    if (!e) throw Error('В ZIP нет XLSX или CSV');
    return readRows(e.getData(), e.entryName);
  }
  if (ext === 'csv') {
    let text = buffer.toString('utf8');
    if (text.includes('\ufffd'))
      text = new TextDecoder('windows-1251').decode(buffer);
    const first = text.split(/\r?\n/).slice(0, 10).join('\n');
    const delimiter = [';', '\t', ','].sort(
      (a, b) => first.split(b).length - first.split(a).length,
    )[0];
    const rows = parseCsv(text, {
      bom: true,
      delimiter,
      relax_column_count: true,
      skip_empty_lines: false,
      max_record_size: 100000,
    }) as unknown[][];
    if (rows.length > 10000 || rows.some((r) => r.length > 100))
      throw Error('Лимит: 10 000 строк и 100 колонок');
    return rows;
  }
  if (ext !== 'xlsx') throw Error('Поддерживаются XLSX, CSV и ZIP');
  zip(buffer);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer as any);
  const ws = book.worksheets[0];
  if (!ws) throw Error('Книга без листов');
  if (ws.rowCount > 10000 || ws.columnCount > 100)
    throw Error('Лимит: 10 000 строк и 100 колонок');
  const rows: unknown[][] = [];
  for (let i = 1; i <= ws.rowCount; i++) {
    const row: unknown[] = [];
    for (let j = 1; j <= ws.columnCount; j++) {
      const c = ws.getCell(i, j);
      const v = c.value;
      row.push(
        v instanceof Date
          ? dateValue(v)
          : typeof v === 'number' && c.numFmt?.includes('%')
            ? Number((v * 100).toPrecision(12))
            : typeof v === 'object' && v !== null
              ? 'result' in v
                ? v.result
                : c.text
              : (v ?? ''),
      );
    }
    rows.push(row);
  }
  return rows;
}
export function headers(rows: unknown[][], start: number, depth: number) {
  const width = Math.max(
    0,
    ...rows.slice(start, start + depth).map((r) => r.length),
  );
  return Array.from({ length: width }, (_, col) =>
    [
      ...new Set(
        rows
          .slice(start, start + depth)
          .map((r) => String(r[col] ?? '').trim())
          .filter(Boolean),
      ),
    ].join(' / '),
  );
}
export function detect(rows: unknown[][]) {
  let best = {
    header_row: 0,
    header_depth: 1,
    mapping: {} as Mapping,
    score: 0,
  };
  for (let start = 0; start < Math.min(rows.length, 30); start++)
    for (let depth = 1; depth <= 3 && start + depth <= rows.length; depth++) {
      const mapping: Mapping = {};
      headers(rows, start, depth).forEach((label, i) => {
        const parts = label.split(' / ').reverse().map(norm);
        for (const [field, names] of Object.entries(aliases))
          if (
            parts.some((p) => names.map(norm).includes(p)) &&
            mapping[field] === undefined
          )
            mapping[field] = i;
      });
      const score =
        Object.keys(mapping).length + (mapping.nm_id === undefined ? 0 : 3);
      if (score > best.score)
        best = { header_row: start, header_depth: depth, mapping, score };
    }
  return best;
}
export function importRows(
  rows: unknown[][],
  mapping: Mapping,
  start: number,
  depth: number,
) {
  const items: any[] = [],
    warnings: string[] = [],
    seen = new Set<string>();
  for (let i = start + depth; i < rows.length; i++) {
    const row = rows[i];
    if (
      row.every((v) => v === null || String(v ?? '').trim() === '') ||
      row.some((v) =>
        /^(итого|всего|total)(\s|$)/i.test(String(v ?? '').trim()),
      )
    )
      continue;
    const nm = String(row[mapping.nm_id] ?? '').trim();
    if (!/^[1-9]\d{0,31}$/.test(nm)) {
      warnings.push(`Строка ${i + 1}: нет корректного nm_id`);
      continue;
    }
    if (seen.has(nm)) {
      warnings.push(`Строка ${i + 1}: повтор nm_id ${nm}, пропущен`);
      continue;
    }
    seen.add(nm);
    const item: any = { nm_id: nm, raw: { row: i + 1 } };
    for (const f of numericFields) {
      const cell = mapping[f] === undefined ? null : row[mapping[f]];
      let value = numberValue(cell);
      const integer = !['price', 'rating', 'ctr', 'cart_conversion'].includes(
        f,
      );
      const max =
        f === 'rating'
          ? 5
          : ['ctr', 'cart_conversion'].includes(f)
            ? 100
            : integer
              ? 2147483647
              : 999999999999.99;
      if (
        value !== null &&
        (value < 0 || value > max || (integer && !Number.isInteger(value)))
      )
        value = null;
      if (
        cell !== null &&
        cell !== undefined &&
        String(cell).trim() !== '' &&
        value === null
      )
        warnings.push(`Строка ${i + 1}: некорректное ${f}`);
      item[f] = value;
    }
    for (const f of ['name', 'description', 'characteristics'])
      if (mapping[f] !== undefined) item.raw[f] = String(row[mapping[f]] ?? '');
    for (const f of ['period_from', 'period_to'])
      if (mapping[f] !== undefined) item.raw[f] = dateValue(row[mapping[f]]);
    items.push(item);
  }
  return { items, warnings };
}
export async function preview(buffer: Buffer, name: string) {
  const rows = await readRows(buffer, name);
  const d = detect(rows);
  const confident =
    d.mapping.nm_id !== undefined &&
    numericFields.some((f) => d.mapping[f] !== undefined);
  const parsed = confident
    ? importRows(rows, d.mapping, d.header_row, d.header_depth)
    : { items: [], warnings: [] };
  return {
    status: confident ? 'pending' : 'manual',
    header_row: d.header_row,
    header_depth: d.header_depth,
    columns: Array.from(
      { length: Math.max(0, ...rows.map((r) => r.length)) },
      (_, i) => headers(rows, d.header_row, d.header_depth)[i] || '',
    ),
    proposed_mapping: d.mapping,
    preview: rows.slice(d.header_row, d.header_row + 12),
    row_count: rows.length,
    warnings: parsed.warnings.slice(0, 50),
    item_count: parsed.items.length,
  };
}
