import 'dotenv/config';
import { z } from 'zod';
export const env = z
  .object({
    DATABASE_URL: z
      .string()
      .url()
      .refine((v) => /^postgres(ql)?:/.test(v)),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    JWT_SECRET: z.string().min(32),
    JWT_TTL_SECONDS: z.coerce.number().int().positive().default(28800),
    CORS_ORIGIN: z.string().url().default('http://localhost:3000'),
    ADMIN_EMAIL: z.email().transform((v) => v.toLowerCase()),
    ADMIN_PASSWORD: z.string().min(12).max(128),
    WB_CONTENT_TOKEN: z.string().optional(),
    WB_PROMOTION_TOKEN: z.string().optional(),
    MOCK_WB: z.enum(['true', 'false']).default('false'),
    WB_RATE_LIMIT_MS: z.coerce.number().int().min(0).max(3600000).default(200),
    WB_FULLSTATS_COOLDOWN_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(1440)
      .optional(),
    WB_FULLSTATS_COOLDOWN_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(86400)
      .default(3600),
    WB_MEDIA_COOLDOWN_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(86400)
      .default(1800),
    WB_REQUEST_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(100)
      .max(120000)
      .default(15000),
    CRON_ENABLED: z.enum(['true', 'false']).default('true'),
  })
  .parse(process.env);

// Minutes take precedence; preserve the existing seconds setting for compatibility.
export const fullstatsCooldownMs = () =>
  env.WB_FULLSTATS_COOLDOWN_MINUTES !== undefined
    ? env.WB_FULLSTATS_COOLDOWN_MINUTES * 60000
    : env.WB_FULLSTATS_COOLDOWN_SECONDS * 1000;
