import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, created } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import * as service from './partnerStockOrder.service.js';

const oid = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

const createOrderSchema = z.object({
  items: z
    .array(z.object({ partId: oid, qty: z.coerce.number().int().min(1).max(500) }))
    .min(1)
    .max(50),
});

const advanceSchema = z.object({
  status: z.enum(['Approved', 'Packed', 'Dispatched', 'Delivered', 'Rejected', 'Cancelled']),
  courier: z.string().trim().max(100).optional(),
  trackingNumber: z.string().trim().max(120).optional(),
  note: z.string().trim().max(300).optional(),
  reason: z.string().trim().max(300).optional(),
});

const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    next(err);
  }
};

export const adminStockOrderRouter = Router();
adminStockOrderRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess('inv_orders'));

adminStockOrderRouter.get('/', wrap(async (req, res) => {
  const { items, meta } = await service.listAdminStockOrders(req.query);
  ok(res, items, meta);
}));

adminStockOrderRouter.get('/ledger/:providerId', validate(z.object({ providerId: oid }), 'params'), wrap(async (req, res) => {
  const { items, meta } = await service.listPartnerStockLedger(req.params.providerId, req.query);
  ok(res, items, meta);
}));

adminStockOrderRouter.post('/:id/status', validate(z.object({ id: oid }), 'params'), validate(advanceSchema), wrap(async (req, res) => {
  ok(res, await service.advanceStockOrder(req.params.id, req.body, req.user.id));
}));

export const providerStockOrderRouter = Router();

providerStockOrderRouter.get('/catalog', wrap(async (req, res) => {
  ok(res, await service.listOrderableParts(req.query));
}));

providerStockOrderRouter.get('/capacity', wrap(async (req, res) => {
  ok(res, await service.getPartnerCapacitySummary(req.serviceProvider._id));
}));

providerStockOrderRouter.get('/ledger', wrap(async (req, res) => {
  const { items, meta } = await service.listPartnerStockLedger(req.serviceProvider._id, req.query);
  ok(res, items, meta);
}));

providerStockOrderRouter.get('/', wrap(async (req, res) => {
  ok(res, await service.listPartnerStockOrders(req.serviceProvider._id));
}));

providerStockOrderRouter.post('/', validate(createOrderSchema), wrap(async (req, res) => {
  created(res, await service.createStockOrder(req.serviceProvider._id, req.body.items, req.user.id));
}));
