import cardFixture from './wb/fixtures/card.json';
import campaignsFixture from './wb/fixtures/campaigns.json';
import fixtures from './wb/fixtures/cards.json';
import { productValues, insertProductSql } from './products/products';
import { hash, argon2id } from 'argon2';
import { db } from './data-source';
import { env } from './env';
export const DEMO_AB_ID = '00000000-0000-4000-8000-000000000501';
export const DEMO_CASE_ID = '00000000-0000-4000-8000-000000000502';
export async function seed() {
  await db.transaction(async (em) => {
    await em.query('SELECT pg_advisory_xact_lock(749210)');
    for (const card of [cardFixture, fixtures.cards[0]])
      await em.query(
        insertProductSql + ' ON CONFLICT(nm_id) DO NOTHING',
        productValues(card),
      );
    const modules = [
      ['ab_tests', 'A/B-тесты обложек'],
      ['card_compare', 'Сравнение карточек'],
      ['products', 'Товары'],
      ['users', 'Пользователи'],
      ['settings', 'Настройки'],
    ];
    for (const [i, [code, name]] of modules.entries())
      await em.query(
        'INSERT INTO modules VALUES ($1,$2,$3) ON CONFLICT(code) DO NOTHING',
        [code, name, i],
      );
    for (const [email, password, name, role, position] of [
      [env.ADMIN_EMAIL, env.ADMIN_PASSWORD, 'Администратор', 'admin', null],
      [
        'manager@example.test',
        'Manager-Dev-Only-2026!',
        'Менеджер',
        'user',
        'Менеджер',
      ],
    ]) {
      const existing = await em.query('SELECT id FROM users WHERE email=$1', [
        email,
      ]);
      if (existing.length) continue;
      const [u] = await em.query(
        'INSERT INTO users(email,password_hash,name,role,position) VALUES($1,$2,$3,$4,$5) RETURNING id',
        [
          email,
          await hash(password!, { type: argon2id }),
          name,
          role,
          position,
        ],
      );
      if (role === 'user')
        for (const [code, level] of [
          ['ab_tests', 'edit'],
          ['card_compare', 'edit'],
          ['products', 'view'],
        ])
          await em.query('INSERT INTO user_module_access VALUES($1,$2,$3)', [
            u.id,
            code,
            level,
          ]);
    }
    const [admin] = await em.query('SELECT id FROM users WHERE email=$1', [
      env.ADMIN_EMAIL,
    ]);
    const [product] = await em.query('SELECT id FROM products WHERE nm_id=$1', [
      String(cardFixture.nmID),
    ]);
    const group = campaignsFixture.adverts[0];
    const campaign = group.advert_list[0];
    await em.query(
      'INSERT INTO campaigns(wb_campaign_id,name,type,status,payment_type,daily_budget,raw,synced_at) VALUES($1,$2,$3,$4,$5,$6,$7,now()) ON CONFLICT(wb_campaign_id) DO NOTHING',
      [
        String(campaign.advertId),
        campaign.name,
        String(group.type),
        String(group.status),
        campaign.payment_type,
        campaign.daily_budget,
        JSON.stringify(campaign),
      ],
    );
    const [savedCampaign] = await em.query(
      'SELECT id FROM campaigns WHERE wb_campaign_id=$1',
      [String(campaign.advertId)],
    );
    await em.query(
      'INSERT INTO campaign_products(campaign_id,product_id) SELECT $1,id FROM products WHERE nm_id=ANY($2::text[]) ON CONFLICT DO NOTHING',
      [savedCampaign.id, campaign.nm_ids.map(String)],
    );
    const inserted = await em.query(
      "INSERT INTO ab_tests(id,product_id,campaign_id,wb_campaign_id,name,hypothesis,strategy,status,created_by,meta) VALUES($1,$2,$3,$4,'Демо: обложки керамической кружки','Проверить изменение CTR при смене обложки','daily','draft',$5,$6) ON CONFLICT(id) DO NOTHING RETURNING id",
      [
        DEMO_AB_ID,
        product.id,
        savedCampaign.id,
        String(campaign.advertId),
        admin.id,
        JSON.stringify({ demo: true }),
      ],
    );
    if (inserted.length) {
      for (const [i, image] of [
        '/demo/mug.svg',
        '/demo/mug-detail.svg',
      ].entries())
        await em.query(
          "INSERT INTO ab_variants(test_id,label,image_url,sort_order,upload_status) VALUES($1,$2,$3,$4,'skipped')",
          [DEMO_AB_ID, i === 0 ? 'A — общий вид' : 'B — детали', image, i],
        );
    }
    await em.query(
      "INSERT INTO card_compare_cases(id,name,product_id,nm_id,vendor_code,legal_entity,goal,status,created_by) VALUES($1,'Демо: сравнение керамической кружки',$2,$3,$4,'ООО Демо','Сравнить карточку до и после изменений','prepare_a',$5) ON CONFLICT(id) DO NOTHING",
      [
        DEMO_CASE_ID,
        product.id,
        String(cardFixture.nmID),
        cardFixture.vendorCode,
        admin.id,
      ],
    );
  });
}
if (require.main === module)
  db.initialize()
    .then(seed)
    .then(() => db.destroy())
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
