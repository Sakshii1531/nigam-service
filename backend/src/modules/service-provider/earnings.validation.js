import { z } from 'zod';

const accountOverrideSchema = z.object({
  type: z.enum(['bank', 'upi']),
  holderName: z.string().trim().max(120).optional().or(z.literal('')),
  bankName: z.string().trim().max(120).optional().or(z.literal('')),
  accountNo: z.string().trim().max(32).optional().or(z.literal('')),
  ifsc: z.string().trim().max(16).optional().or(z.literal('')),
  upiId: z.string().trim().max(120).optional().or(z.literal('')),
  saveAsDefault: z.boolean().optional(),
}).strict();

export const requestPayoutSchema = z.object({
  amount: z.coerce.number().positive(),
  payoutType: z.enum(['Quick', 'Invoice']).optional(),
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
  accountOverride: accountOverrideSchema.optional(),
}).strict();

export const listPayoutsQuerySchema = z.object({
  status: z.enum(['Settled', 'Pending', 'Rejected']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().optional(),
  sort: z.string().optional(),
});
