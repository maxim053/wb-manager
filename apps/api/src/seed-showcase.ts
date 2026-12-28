/** Explicit opt-in director demo. Synthetic data only; never calls WB. */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hash, verify, argon2id } from 'argon2';
import { db } from './data-source';
import { seed } from './seed';
import {
  readRows,
  preview,
  importRows,
  numericFields,
} from './card-compare/parser';
const tag = 'apparel-showcase-v1';
const id = (key: string) => {
  const h = createHash('sha256')
    .update(tag + key)
    .digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const names = [
  'Худи оверсайз',
  'Джинсы широкие',
  'Футболка базовая',
  'Куртка зимняя',
  'Свитшот унисекс',
  'Брюки палаццо',
  'Кардиган вязаный',
  'Рубашка льняная',
  'Платье миди',
  'Юбка плиссе',
  'Лонгслив в полоску',
  'Тренч классический',
  'Жилет утеплённый',
  'Джоггеры хлопковые',
  'Свитер с горлом',
  'Пиджак свободного кроя',
  'Поло хлопковое',
  'Шорты бермуды',
  'Топ трикотажный',
  'Костюм спортивный',
  'Пальто шерстяное',
  'Джинсы прямые',
  'Блуза сатиновая',
  'Платье трикотажное',
  'Куртка демисезонная',
  'Худи на молнии',
  'Брюки карго',
  'Футболка с принтом',
  'Кардиган укороченный',
  'Юбка джинсовая',
];
const colors = [
  'графит',
  'молочный',
  'индиго',
  'оливковый',
  'пудровый',
  'песочный',
];
const brands = [
  'FORMA STUDIO',
  'NORTH LINE',
  'URBAN THREAD',
  'SOFT DAY',
  'ATELIER 24',
];
const nm = (i: number) => String(880100001 + i);
const image = (i: number) =>
  `/demo/apparel/${String(i + 1).padStart(2, '0')}.svg`;
let randomState = 20261225;
const random = (min: number, max: number) => {
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  return min + (randomState % (max - min + 1));
};
export async function seedShowcase() {
  randomState = 20261225;
  await seed();
  await db.transaction(async (em) => {
    await em.query('SELECT pg_advisory_xact_lock(749211)');
    for (const [email, password, role, position] of [
      ['admin@example.test', 'Admin-Dev-Only-2026!', 'admin', 'Директор'],
      ['manager@example.test', 'Manager-Dev-Only-2026!', 'user', 'Менеджер'],
    ]) {
      const [old] = await em.query('SELECT * FROM users WHERE email=$1', [
        email,
      ]);
      const matches = old && (await verify(old.password_hash, password));
      await em.query(
        `INSERT INTO users(email,password_hash,name,role,position) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(email) DO UPDATE SET password_hash=EXCLUDED.password_hash,role=EXCLUDED.role,position=EXCLUDED.position,is_active=true,token_version=users.token_version+$6`,
        [
          email,
          matches
            ? old.password_hash
            : await hash(password, { type: argon2id }),
          role === 'admin' ? 'Администратор' : 'Менеджер',
          role,
          position,
          old && (!matches || old.role !== role) ? 1 : 0,
        ],
      );
    }
    const [admin] = await em.query(
      "SELECT id FROM users WHERE email='admin@example.test'",
    );
    const [manager] = await em.query(
      "SELECT id FROM users WHERE email='manager@example.test'",
    );
    await em.query('DELETE FROM user_module_access WHERE user_id=$1', [
      manager.id,
    ]);
    for (const [code, level] of [
      ['products', 'view'],
      ['ab_tests', 'edit'],
      ['card_compare', 'edit'],
    ])
      await em.query('INSERT INTO user_module_access VALUES($1,$2,$3)', [
        manager.id,
        code,
        level,
      ]);
    const products: string[] = [];
    for (let i = 0; i < names.length; i++) {
      const [p] = await em.query(
        `INSERT INTO products(id,nm_id,vendor_code,name,brand,photos,wb_url,raw,fetched_at,source) VALUES($1,$2,$3,$4,$5,$6,$7,$8,now(),'wb') ON CONFLICT(nm_id) DO UPDATE SET nm_id=EXCLUDED.nm_id RETURNING id`,
        [
          id('product' + i),
          nm(i),
          `DEMO-WEAR-${String(i + 1).padStart(3, '0')}`,
          `${names[i]}, ${colors[i % colors.length]}`,
          brands[i % brands.length],
          JSON.stringify([image(i)]),
          null,
          JSON.stringify({
            demo: tag,
            synthetic: true,
            legal_entity: i % 2 ? 'ООО Форма' : 'ООО Север',
            category: 'Одежда',
          }),
        ],
      );
      products.push(p.id);
    }
    const campaigns: string[] = [];
    for (let i = 0; i < 4; i++) {
      const [c] = await em.query(
        `INSERT INTO campaigns(id,wb_campaign_id,name,type,status,payment_type,daily_budget,raw,synced_at) VALUES($1,$2,$3,'9',$4,'cpc',$5,$6,now()) ON CONFLICT(wb_campaign_id) DO UPDATE SET wb_campaign_id=EXCLUDED.wb_campaign_id RETURNING id`,
        [
          id('campaign' + i),
          String(9801001 + i),
          [
            'Демо · Базовый гардероб',
            'Демо · Зимняя коллекция',
            'Демо · Деним и брюки',
            'Демо · Новинки сезона',
          ][i],
          i === 3 ? '11' : '9',
          random(30, 85) * 100,
          JSON.stringify({ demo: tag, synthetic: true }),
        ],
      );
      campaigns.push(c.id);
      for (let j = i; j < products.length; j += 4)
        await em.query(
          'INSERT INTO campaign_products VALUES($1,$2) ON CONFLICT DO NOTHING',
          [c.id, products[j]],
        );
    }
    const today = new Date().toISOString().slice(0, 10);
    const day = (offset: number) =>
      new Date(Date.parse(today) + offset * 86400000)
        .toISOString()
        .slice(0, 10);
    for (let i = 0; i < 6; i++) {
      const tid = id('test' + i),
        status = [
          'completed',
          'paused',
          'completed',
          'paused',
          'insufficient',
          'completed',
        ][i];
      await em.query(
        `INSERT INTO ab_tests(id,product_id,campaign_id,wb_campaign_id,name,hypothesis,strategy,status,start_date,end_date,min_impressions,daily_impressions,created_by,meta,conclusion)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,5000,$12,$13,$14) ON CONFLICT(id) DO NOTHING`,
        [
          tid,
          products[i],
          campaigns[i % 4],
          String(9801001 + (i % 4)),
          `${names[i]} · ${i % 2 ? 'Образ на модели' : 'Чистый фон vs lifestyle'}`,
          'Демо-гипотеза: крупный план и образ на модели повысят CTR.',
          i % 2 ? 'impressions' : 'daily',
          status,
          day(-14),
          status === 'completed' ? day(-2) : null,
          i === 4 ? 100000 : 1000,
          admin.id,
          JSON.stringify({
            demo: tag,
            observation_only: true,
            active_variant_id: id(`variant${i}-0`),
          }),
          status === 'completed'
            ? 'Демонстрационный результат: вариант B даёт более высокий CTR. Данные синтетические, не результат реальной рекламы.'
            : null,
        ],
      );
      for (let v = 0; v < 2 + (i % 2); v++) {
        const vid = id(`variant${i}-${v}`);
        await em.query(
          `INSERT INTO ab_variants(id,test_id,label,image_url,upload_status,sort_order) VALUES($1,$2,$3,$4,'skipped',$5) ON CONFLICT(id) DO NOTHING`,
          [
            vid,
            tid,
            ['A — чистый фон', 'B — акцент на деталях', 'C — образ целиком'][v],
            image(i + v * 6),
            v,
          ],
        );
        for (let d = 0; d < 6; d++) {
          const impressions = random(1500, 3300),
            rate = 0.035 + i * 0.002 + (v === 1 ? 0.027 : v === 2 ? 0.012 : 0),
            clicks = Math.round(impressions * rate);
          await em.query(
            `INSERT INTO ab_observations(id,test_id,variant_id,observed_at,impressions,clicks,spend,orders,source,raw) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'mock',$9) ON CONFLICT DO NOTHING`,
            [
              id(`observation${i}-${v}-${d}`),
              tid,
              vid,
              `${day(-13 + d * 2)}T${String(8 + v * 3).padStart(2, '0')}:00:00Z`,
              impressions,
              clicks,
              clicks * random(8, 18),
              Math.round(clicks * 0.08),
              JSON.stringify({ demo: tag }),
            ],
          );
        }
      }
      if (status === 'completed')
        await em.query(
          'UPDATE ab_tests SET winner_variant_id=$1 WHERE id=$2 AND winner_variant_id IS NULL',
          [id(`variant${i}-1`), tid],
        );
    }
    const uploadRoot = path.resolve(
      process.env.CARD_COMPARE_UPLOAD_DIR || 'uploads/card-compare',
    );
    for (let i = 0; i < 4; i++) {
      const cid = id('case' + i),
        own = i + 6;
      await em.query(
        `INSERT INTO card_compare_cases(id,name,product_id,nm_id,vendor_code,legal_entity,goal,point_a,point_b,changes,change_date,period_a_from,period_a_to,period_b_from,period_b_to,status,created_by,conclusion,next_step)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) ON CONFLICT(id) DO NOTHING`,
        [
          cid,
          `${names[own]} · До и после обновления`,
          products[own],
          nm(own),
          `DEMO-WEAR-${String(own + 1).padStart(3, '0')}`,
          i % 2 ? 'ООО Север' : 'ООО Форма',
          'Оценить изменение CTR и конверсии после обновления фото.',
          JSON.stringify({
            note: 'Демо: исходная обложка, замер до изменений.',
          }),
          JSON.stringify({
            note: 'Демо: новая обложка и уточнённое описание.',
          }),
          'Обновили главное фото и добавили информацию о посадке.',
          day(-7),
          day(-14),
          day(-8),
          day(-7),
          day(-1),
          ['completed', 'ready_for_b', 'observing', 'completed'][i],
          admin.id,
          'Синтетический пример: CTR вырос, конверсия в корзину улучшилась. Сравнение наблюдательное.',
          'Проверить эффект на реальных данных и повторить замер.',
        ],
      );
      for (let k = 1; k <= 2; k++)
        await em.query(
          `INSERT INTO card_compare_competitors(id,case_id,nm_id,name,brand,kind) VALUES($1,$2,$3,$4,$5,'direct') ON CONFLICT(case_id,nm_id) DO NOTHING`,
          [
            id(`competitor${i}-${k}`),
            cid,
            nm(own + k + 10),
            names[own + k + 10],
            brands[(own + k) % 5],
          ],
        );
      // Existing parser produces preview, mapping and metrics from actual CSV fixtures.
      const headers = [
        'Артикул',
        'Название',
        'Цена',
        'Позиция',
        'Показы',
        'Клики',
        'Корзины',
        'Заказы',
        'Рейтинг',
        'Отзывы',
        'Описание',
      ];
      const mapping = {
        nm_id: 0,
        name: 1,
        price: 2,
        position: 3,
        shows: 4,
        clicks: 5,
        add_to_cart: 6,
        orders: 7,
        rating: 8,
        reviews: 9,
        description: 10,
      };
      const [c] = await em.query(
        'SELECT * FROM card_compare_cases WHERE id=$1',
        [cid],
      );
      for (const side of ['a', 'b']) {
        const rows = [headers];
        for (let k = 0; k < 3; k++) {
          const idx = k === 0 ? own : own + k + 10,
            shows = 12000 + i * 2000 + k * 1500 + (side === 'b' ? 2000 : 0),
            rate =
              0.04 + k * 0.004 + (side === 'b' ? (k === 0 ? 0.025 : 0.003) : 0),
            clicks = Math.round(shows * rate);
          rows.push([
            nm(idx),
            names[idx],
            String(2490 + i * 500 + k * 200),
            String(20 + i * 3 + k * 4 - (side === 'b' ? 6 : 0)),
            String(shows),
            String(clicks),
            String(Math.round(clicks * (side === 'b' ? 0.23 : 0.18))),
            String(Math.round(clicks * 0.09)),
            '4.8',
            String(120 + i * 40 + k * 15 + (side === 'b' ? 20 : 0)),
            side === 'b'
              ? 'Демо: обновлённая карточка, состав и посадка'
              : 'Демо: исходная карточка',
          ]);
        }
        const buffer = Buffer.from(
          '\ufeff' + rows.map((r) => r.join(';')).join('\n'),
        );
        const fid = id(`file${i}-${side}`),
          filename = `demo-apparel-${i + 1}-${side}.csv`,
          stored = path.join(uploadRoot, cid, filename);
        const existing = await em.query(
          'SELECT id FROM card_compare_files WHERE id=$1',
          [fid],
        );
        if (existing.length) continue;
        await mkdir(path.dirname(stored), { recursive: true });
        await writeFile(stored, buffer);
        const meta = await preview(buffer, filename),
          parsed = importRows(await readRows(buffer, filename), mapping, 0, 1);
        if (parsed.warnings.length || parsed.items.length !== 3)
          throw new Error('Invalid showcase fixture');
        await em.query(
          `INSERT INTO card_compare_files(id,case_id,original_name,stored_path,mime,size_bytes,content_hash,period_from,period_to,parsed_status,parsed_meta,uploaded_by) VALUES($1,$2,$3,$4,'text/csv',$5,$6,$7,$8,'parsed',$9,$10)`,
          [
            fid,
            cid,
            filename,
            stored,
            buffer.length,
            createHash('sha256').update(buffer).digest('hex'),
            c[`period_${side}_from`],
            c[`period_${side}_to`],
            JSON.stringify({
              ...meta,
              mapping,
              side,
              header_row: 0,
              header_depth: 1,
              imported: 3,
              warnings: [],
              demo: tag,
            }),
            admin.id,
          ],
        );
        const columns = ['nm_id', ...numericFields, 'raw'];
        for (const item of parsed.items)
          await em.query(
            `INSERT INTO card_compare_items(id,case_id,file_id,side,${columns.join(',')}) VALUES($1,$2,$3,$4,${columns.map((_, j) => '$' + (j + 5)).join(',')})`,
            [
              id(`item${i}-${side}-${item.nm_id}`),
              cid,
              fid,
              side,
              ...columns.map((k) =>
                k === 'raw' ? JSON.stringify(item[k]) : item[k],
              ),
            ],
          );
      }
    }
    for (const [entity, count] of [
      ['products', 30],
      ['campaigns', 4],
      ['fullstats', 4],
    ] as const) {
      await em.query(
        `INSERT INTO sync_runs(id,entity,status,started_at,finished_at,fetched,upserted,meta) VALUES($1,$2,'success',now()-interval '5 seconds',now(),$3,$3,$4) ON CONFLICT(id) DO UPDATE SET started_at=EXCLUDED.started_at,finished_at=EXCLUDED.finished_at`,
        [
          id('sync' + entity),
          entity,
          count,
          JSON.stringify({
            mock: true,
            demo: tag,
            synthetic: true,
            note: 'Демонстрационное наполнение; запросы в WB не выполнялись.',
          }),
        ],
      );
    }
  });
  console.log(
    'Showcase ready: 30 apparel products, 4 campaigns, 6 A/B tests, 4 comparison cases. Synthetic data.',
  );
}
if (require.main === module)
  db.initialize()
    .then(seedShowcase)
    .then(() => db.destroy())
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
