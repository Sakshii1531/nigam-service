import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { ok } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import * as adminAmcService from './adminAmc.service.js';

export const adminAmcRouter = Router();
adminAmcRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess(['amc_orders', 'amc_plans']));

const listQuerySchema = z.object({
  status: z.enum(['Pending Activation', 'Active', 'Expiring Soon', 'Expired', 'Cancelled']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().optional(),
  sort: z.string().optional(),
});

adminAmcRouter.get('/subscriptions', validate(listQuerySchema, 'query'), async (req, res, next) => {
  try {
    const { items, meta } = await adminAmcService.listSubscriptions(req.query);
    ok(res, items, meta);
  } catch (err) {
    next(err);
  }
});

const reportQuerySchema = z.object({
  from: z.string().trim().max(30).optional(),
  to: z.string().trim().max(30).optional(),
  city: z.string().trim().max(100).optional(),
  pincode: z.string().trim().max(10).optional(),
  planId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid plan id').optional(),
});

adminAmcRouter.get('/summary', async (req, res, next) => {
  try {
    ok(res, await adminAmcService.getSummary());
  } catch (err) {
    next(err);
  }
});

adminAmcRouter.get('/reports', validate(reportQuerySchema, 'query'), async (req, res, next) => {
  try {
    ok(res, await adminAmcService.buildAmcReport(req.query));
  } catch (err) {
    next(err);
  }
});

adminAmcRouter.get('/reports/export', validate(reportQuerySchema, 'query'), async (req, res, next) => {
  try {
    const csv = await adminAmcService.exportAmcReportCsv(req.query);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="amc-report-${stamp}.csv"`);
    res.send(`\uFEFF${csv}`);
  } catch (err) {
    next(err);
  }
});
