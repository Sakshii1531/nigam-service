import { z } from 'zod';

export const addItemSchema = z.object({
  productId: z.string().min(1),
  quantity: z.coerce.number().int().positive().optional(),
  state: z.string().trim().min(1).optional(),
  city: z.string().trim().min(1).optional(),
  pincode: z.string().trim().min(1).optional(),
});

export const productIdParamSchema = z.object({ productId: z.string().min(1) });
