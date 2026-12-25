import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { env } from './env';
import { Initial1730000000000 } from './migrations/1730000000000-Initial';
export const db = new DataSource({
  type: 'postgres',
  url: env.DATABASE_URL,
  synchronize: false,
  migrations: [Initial1730000000000],
  extra: { connectionTimeoutMillis: 3000 },
});
