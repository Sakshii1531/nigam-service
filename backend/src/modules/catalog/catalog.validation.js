import { z } from 'zod';
import { mediaUrl } from '../shared/mediaUrl.js';

export const createCategorySchema = z.object({
  key: z.string().min(1),
  name: z.string().min(1),
  icon: mediaUrl().optional(),
  color: z.string().optional(),
  lightBg: z.string().optional(),
  categoryNote: z.string().optional(),
  whyBrandPoints: z.array(z.string()).optional(),
  groups: z.array(z.string()).optional(),
  section: z.string().optional(),
});

export const updateCategorySchema = createCategorySchema.partial().omit({ key: true });

export const brandsQuerySchema = z.object({ category: z.string().trim().min(1).max(60).optional() });

export const categoryKeyParamSchema = z.object({ key: z.string().min(1) });

// ─── Master catalogue (docs/master-catalogue Phase 2) ─────────────────────

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

export const locationQuerySchema = z.object({
  state: z.string().trim().min(1).optional(),
  city: z.string().trim().min(1).optional(),
  pincode: z.string().trim().min(1).optional(),
});

export const offeringCodeParamSchema = z.object({ code: z.string().min(1).max(64) });

export const quoteSchema = z.object({
  lines: z
    .array(
      z.object({
        offeringId: objectId,
        variantId: objectId.nullish(),
        quantity: z.coerce.number().int().positive(),
        isExpress: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(10),
  couponCode: z.string().trim().min(1).max(40).nullish(),
  useCoins: z.boolean().optional(),
  paymentMode: z.enum(['advance', 'after']).optional(),
  location: locationQuerySchema.optional(),
  // The customer's appliance, for server-side warranty/AMC/EW detection
  // (signed-in only). Never a coverage claim — see quote.service.js.
  warranty: z
    .object({
      brand: z.string().trim().max(80).optional(),
      newAppliance: z.boolean().optional(),
      protection: z.object({ kind:z.enum(['amc','extended-warranty']), id:z.string().regex(/^[a-f0-9]{24}$/i) }).optional(),
      applianceId: z.string().max(40).optional(),
      serialNo: z.string().trim().max(80).optional(),
      purchaseDate: z.coerce.date().optional(),
    })
    .optional(),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(80),
  state: z.string().trim().min(1).optional(),
  city: z.string().trim().min(1).optional(),
  pincode: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(30).optional(),
});

export const resolveLabelsSchema = z.object({
  labels: z.array(z.string().trim().min(1).max(80)).min(1).max(40),
  location: locationQuerySchema.optional(),
});
