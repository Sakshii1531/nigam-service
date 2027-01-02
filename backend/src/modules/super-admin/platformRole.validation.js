import { z } from 'zod';

export const createRoleSchema = z.object({
  name: z.string().trim().min(1).max(120),
  permissionKeys: z.array(z.string()).optional(),
  department: z.string().trim().max(100).optional(),
  designation: z.string().trim().max(100).optional(),
  description: z.string().trim().max(400).optional(),
  icon: z.string().optional(),
  color: z.string().optional(),
});
export const updateRoleSchema = createRoleSchema.partial();
export const idParamSchema = z.object({ id: z.string().min(1) });
