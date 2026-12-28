import { planSchema } from './plan';
import { z } from 'zod';
import { BadRequestException } from '@nestjs/common';
export const imageUrl = z.url().refine((v) => {
  const u = new URL(v);
  return u.protocol === 'https:' && !u.username && !u.password;
}, 'Нужен публичный HTTPS URL');
export const variantSchema = z
  .object({
    label: z.string().trim().min(1).max(64),
    image_url: imageUrl.nullish(),
    sort_order: z.coerce.number().int().min(0).max(1000).default(0),
  })
  .strict();
export const config = {
  name: z.string().trim().min(1).max(255),
  hypothesis: z.string().max(10000).nullable().optional(),
  strategy: z.enum(['daily', 'impressions']),
  control_hours: z.coerce.number().int().min(1).max(168).default(1),
  min_impressions: z.coerce.number().int().min(1).max(100000000).default(1000),
  wilson_z: z.coerce.number().min(0.1).max(9.99).default(1.96),
  winner_threshold_pp: z.coerce.number().min(0).max(100).default(0.5),
  daily_impressions: z.coerce
    .number()
    .int()
    .min(1)
    .max(100000000)
    .nullable()
    .optional(),
  end_date: z.iso.date().nullable().optional(),
};
export const createSchema = z
  .object({
    ...config,
    product_id: z.uuid(),
    campaign_id: z.union([z.uuid(), z.string().regex(/^[1-9]\d{0,14}$/)]),
    variants: z.array(variantSchema).min(2).max(20),
    schedule: planSchema.optional(),
  })
  .strict();
export function parse<T>(s: z.ZodType<T>, v: unknown) {
  const r = s.safeParse(v);
  if (!r.success)
    throw new BadRequestException(
      r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    );
  return r.data;
}
