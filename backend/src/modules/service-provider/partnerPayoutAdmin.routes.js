import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { ok } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import * as adminPayouts from './partnerPayoutAdmin.service.js';

// Super Admin — /api/v1/super-admin/partner-payouts
export const adminPartnerPayoutRouter = Router();
adminPartnerPayoutRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess(['partner_payouts', 'transactions']));

const oid = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid payout id');
const wrap = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (e) { next(e); }
};

const listSchema = z.object({
  status: z.enum(['Pending', 'Settled', 'Rejected', 'All']).optional(),
  payoutType: z.enum(['Quick', 'Invoice']).optional(),
  from: z.string().trim().max(30).optional(),
  to: z.string().trim().max(30).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
}).strict();

// Declared BEFORE /:id routes.
adminPartnerPayoutRouter.get('/settings', wrap(async (_req, res) => {
  ok(res, await adminPayouts.getPartnerPayoutSettings());
}));

adminPartnerPayoutRouter.put('/settings', validate(z.object({
  minWithdrawalAmount: z.coerce.number().min(0).max(500000),
  quickPayoutEnabled: z.boolean(),
  quickPayoutFeePercent: z.coerce.number().min(0).max(20).optional(),
}).strict()), wrap(async (req, res) => {
  ok(res, await adminPayouts.updatePartnerPayoutSettings(req.body, req.user));
}));

adminPartnerPayoutRouter.get('/export', validate(listSchema, 'query'), wrap(async (req, res) => {
  const csv = await adminPayouts.exportAdminPayoutsCsv(req.query);
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="partner-payouts-${stamp}.csv"`);
  res.send(`\uFEFF${csv}`);
}));

adminPartnerPayoutRouter.get('/', validate(listSchema, 'query'), wrap(async (req, res) => {
  const { items, meta } = await adminPayouts.listAdminPayouts(req.query);
  ok(res, items, meta);
}));

adminPartnerPayoutRouter.post('/:id/settle', validate(z.object({ id: oid }), 'params'), validate(z.object({
  reference: z.string().trim().min(3, 'Enter a valid bank / UPI UTR reference').max(100),
  note: z.string().trim().max(500).optional(),
}).strict()), wrap(async (req, res) => {
  ok(res, await adminPayouts.settleAdminPayout(req.params.id, req.body, req.user));
}));

adminPartnerPayoutRouter.post('/:id/reject', validate(z.object({ id: oid }), 'params'), validate(z.object({
  reason: z.string().trim().min(3, 'Enter a reason to reject this payout').max(500),
}).strict()), wrap(async (req, res) => {
  ok(res, await adminPayouts.rejectAdminPayout(req.params.id, req.body, req.user));
}));
