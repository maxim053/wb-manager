import ExcelJS from 'exceljs';
import AdmZip from 'adm-zip';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
(async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Сравнение');
  ws.addRow(['Выгрузка WB — замер B']);
  ws.mergeCells('A1:O1');
  ws.addRow([
    'Артикул',
    'Название',
    'Цена',
    'Позиция',
    'Воронка',
    '',
    '',
    'Корзины',
    'Конверсия в корзину',
    'Заказы',
    'Рейтинг',
    'Отзывы',
    'Период с',
    'Период по',
    'Описание',
  ]);
  ws.mergeCells('E2:G2');
  ws.addRow(['', '', '', '', 'Показы', 'Клики', 'CTR']);
  for (const col of [
    'A',
    'B',
    'C',
    'D',
    'H',
    'I',
    'J',
    'K',
    'L',
    'M',
    'N',
    'O',
  ])
    ws.mergeCells(`${col}2:${col}3`);
  ws.addRow([
    100000003,
    'Кружка керамическая новая',
    1299.5,
    8,
    12000,
    840,
    0.07,
    210,
    0.25,
    100,
    4.9,
    150,
    new Date('2026-12-08'),
    new Date('2026-12-14'),
    'Керамика 350 мл, новая обложка',
  ]);
  ws.addRow([
    100000101,
    'Кружка конкурента',
    1199,
    14,
    10000,
    450,
    0.045,
    90,
    0.2,
    45,
    4.7,
    95,
    new Date('2026-12-08'),
    new Date('2026-12-14'),
    'Матовая керамика',
  ]);
  for (const row of [4, 5]) {
    ws.getCell(`G${row}`).numFmt = '0.00%';
    ws.getCell(`I${row}`).numFmt = '0.00%';
    ws.getCell(`M${row}`).numFmt = 'dd.mm.yyyy';
    ws.getCell(`N${row}`).numFmt = 'dd.mm.yyyy';
  }
  ws.addRow(['Итого', '', '', '', 22000, 1290]);
  await wb.xlsx.writeFile(path.join(__dirname, 'period-b.xlsx'));
  const zip = new AdmZip();
  zip.addFile('readme.txt', Buffer.from('Сравнение карточек'));
  zip.addLocalFile(path.join(__dirname, 'period-a.csv'));
  zip.writeZip(path.join(__dirname, 'period-a.zip'));
})();
