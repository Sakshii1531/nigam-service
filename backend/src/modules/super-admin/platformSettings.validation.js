import { z } from 'zod';

export const updateSettingsSchema = z.object({
  platformName: z.string().min(1).optional(),
  logoUrl: z.string().nullable().optional(),
  supportEmail: z.string().optional(),
  maintenanceMode: z.boolean().optional(),
  emailNotifications: z.boolean().optional(),
  smsNotifications: z.boolean().optional(),
  pushNotifications: z.boolean().optional(),
  twoFactorEnabled: z.boolean().optional(),
  razorpayKeyId: z.string().optional(),
  brandInvoiceDay: z.number().int().min(1).max(28).optional(),
  brandInvoiceAutoDraft: z.boolean().optional(),
  defaultGstPercent: z.number().min(0).max(100).optional(),
  coinConversionRate: z.number().positive().optional(),
  referralBonusAmount: z.number().min(0).optional(),
  refereeDiscountPercent: z.number().min(0).max(100).optional(),
  defaultSparePartMarkupPercent: z.number().min(0).max(100).optional(),
  bookingAdvancePercent: z.number().min(0).max(100).optional(),
  visitFeeAmount: z.number().min(0).optional(),
  warrantySla: z
    .object({
      responseHours: z.number().positive().max(8760).optional(),
      approvalHours: z.number().positive().max(24 * 90).optional(),
      assignmentHours: z.number().positive().max(24 * 90).optional(),
      visitHours: z.number().positive().max(24 * 90).optional(),
      resolutionHours: z.number().positive().max(24 * 90).optional(),
    })
    .optional(),
});

// Categories in order, each with the menu links (by path) it shows in order.
export const sidebarLayoutSchema = z.object({
  layout: z
    .object({
      sections: z
        .array(z.object({
          id: z.string().trim().regex(/^[a-z0-9-]{1,40}$/, 'Invalid category id'),
          label: z.string().trim().max(40, 'Keep category names under 40 characters'),
          items: z.array(z.string().trim().startsWith('/super-admin', 'Unknown menu link').max(200)).max(200),
        }).strict())
        .min(1)
        .max(40, 'At most 40 categories')
        .superRefine((sections, ctx) => {
          const ids = new Set(), paths = new Set();
          sections.forEach((s, i) => {
            if (ids.has(s.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: 'Two categories have the same id' });
            ids.add(s.id);
            for (const p of s.items) {
              if (paths.has(p)) ctx.addIssue({ code: 'custom', path: [i, 'items'], message: 'A menu link can be in only one category' });
              paths.add(p);
            }
          });
        }),
    })
    .strict()
    .nullable(),
}).strict();
