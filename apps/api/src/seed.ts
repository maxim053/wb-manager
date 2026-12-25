import fixtures from './wb/fixtures/cards.json';
import { productValues, insertProductSql } from './products/products';
import { hash, argon2id } from 'argon2';
import { db } from './data-source';
import { env } from './env';
export async function seed() {
  await db.transaction(async (em) => {
    await em.query('SELECT pg_advisory_xact_lock(749210)');
    for (const card of fixtures.cards)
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
