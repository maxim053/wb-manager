import { SyncCooldown1730000006000 } from './migrations/1730000006000-SyncCooldown';
import { AbPlans1730000005000 } from './migrations/1730000005000-AbPlans';
import { CardCompare1730000004000 } from './migrations/1730000004000-CardCompare';
import { Sync1730000003000 } from './migrations/1730000003000-Sync';
import { AbTests1730000002000 } from './migrations/1730000002000-AbTests';
import 'reflect-metadata';
import { Products1730000001000 } from './migrations/1730000001000-Products';
import { DataSource } from 'typeorm';
import { env } from './env';
import { Initial1730000000000 } from './migrations/1730000000000-Initial';
export const db = new DataSource({
  type: 'postgres',
  url: env.DATABASE_URL,
  synchronize: false,
  migrations: [
    Initial1730000000000,
    Products1730000001000,
    AbTests1730000002000,
    Sync1730000003000,
    CardCompare1730000004000,
    AbPlans1730000005000,
    SyncCooldown1730000006000,
  ],
  extra: { connectionTimeoutMillis: 3000 },
});
