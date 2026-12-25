import { z } from 'zod';

const pinCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Each PIN code must be a valid 6-digit number');

export const createCitySchema = z.object({
  country: z.string().trim().min(1).optional(),
  name: z.string().min(1),
  state: z.string().optional(),
  district: z.string().optional(),
  pinCodes: z.array(pinCodeSchema).max(500).optional(),
  coverageAreaSqkm: z.number().min(0).optional(),
  status: z.enum(['Active', 'Inactive']).optional(),
});

export const updateCitySchema = createCitySchema.partial();

export const idParamSchema = z.object({ id: z.string().min(1) });

export const lookupPincodeQuerySchema = z.object({
  pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit PIN code'),
});
