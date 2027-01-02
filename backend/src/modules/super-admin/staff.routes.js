import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { ok, created } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import * as staffService from './staff.service.js';

const idParamSchema = z.object({ id: z.string().min(1) });
const listQuerySchema = z.object({
  search: z.string().max(120).optional(),
  department: z.string().max(100).optional(),
});
const scopeTypeSchema = z.enum(['all', 'state', 'city']);
const createStaffSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().max(20).optional(),
  password: z.string().min(6).max(100),
  roleId: z.string().min(1).optional(),
  roleIds: z.array(z.string().min(1)).optional(),
  department: z.string().trim().max(100).optional(),
  designation: z.string().trim().max(100).optional(),
  scopeType: scopeTypeSchema.optional(),
  states: z.array(z.string().trim().min(1)).optional(),
  zones: z.array(z.string().min(1)).optional(),
}).refine((v) => Boolean(v.roleId || (v.roleIds && v.roleIds.length > 0)), {
  message: 'Select at least one role.',
  path: ['roleIds'],
});
const updateStaffSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(20).optional(),
  status: z.enum(['Active', 'Suspended']).optional(),
  roleId: z.string().min(1).optional(),
  roleIds: z.array(z.string().min(1)).min(1).optional(),
  department: z.string().trim().max(100).optional(),
  designation: z.string().trim().max(100).optional(),
  scopeType: scopeTypeSchema.optional(),
  states: z.array(z.string().trim().min(1)).optional(),
  zones: z.array(z.string().min(1)).optional(),
});
const resetPasswordSchema = z.object({
  password: z.string().min(6).max(100),
});

export const staffRouter = Router();
staffRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess('roles'));

staffRouter.get('/geo-options', async (req, res, next) => {
  try {
    ok(res, await staffService.listGeoOptions());
  } catch (err) {
    next(err);
  }
});

staffRouter.get('/', validate(listQuerySchema, 'query'), async (req, res, next) => {
  try {
    ok(res, await staffService.listStaff(req.query));
  } catch (err) {
    next(err);
  }
});

staffRouter.post('/', validate(createStaffSchema), async (req, res, next) => {
  try {
    created(res, await staffService.createStaff(req.body));
  } catch (err) {
    next(err);
  }
});

staffRouter.patch('/:id', validate(idParamSchema, 'params'), validate(updateStaffSchema), async (req, res, next) => {
  try {
    ok(res, await staffService.updateStaff(req.params.id, req.body));
  } catch (err) {
    next(err);
  }
});

staffRouter.post('/:id/reset-password', validate(idParamSchema, 'params'), validate(resetPasswordSchema), async (req, res, next) => {
  try {
    ok(res, await staffService.resetStaffPassword(req.params.id, req.body));
  } catch (err) {
    next(err);
  }
});

staffRouter.delete('/:id', validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    ok(res, await staffService.deleteStaff(req.params.id));
  } catch (err) {
    next(err);
  }
});
