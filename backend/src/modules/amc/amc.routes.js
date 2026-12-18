import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { attachServiceProvider } from '../../middleware/serviceProvider.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { ok } from '../../utils/respond.js';
import { upload } from '../shared/fileUpload.js';
import * as amc from './amc.service.js';

const wrap = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
const check = (schema, source = 'body') => (req, _res, next) => {
  const r = schema.safeParse(req[source]);
  if (!r.success) return next(new ApiError(400, r.error.issues[0]?.message || 'Check the details and try again'));
  req[source] = r.data; next();
};
const oid = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const selection = { plan: oid, ageBand: z.enum(['under2', 'from2to5', 'over5'], { message: 'Choose how old the appliance is' }), units: z.coerce.number().int().min(1).max(20) };

// ── Customer: /api/v1/amc ────────────────────────────────────────────────────
export const amcRouter = Router();
amcRouter.get('/appliances', wrap(async (_req, res) => ok(res, await amc.appliances())));
amcRouter.get('/appliances/:appliance', wrap(async (req, res) => ok(res, await amc.plansFor(req.params.appliance))));
amcRouter.post('/quote', check(z.object(selection).strict()), wrap(async (req, res) => {
  const q = await amc.quote(req.body);
  ok(res, { unitPrice: q.unitPrice, units: q.units, total: q.total });
}));

const customer = [requireAuth, requireRole('customer')];
amcRouter.post('/orders', ...customer, check(z.object({
  key: z.string().min(8).max(80), appliance: z.string().trim().min(1).max(60), ...selection,
  brand: z.string().trim().min(1, 'Choose your appliance brand').max(80), model: z.string().trim().max(80).optional().or(z.literal('')),
  condition: z.enum(amc.CONDITIONS, { message: 'Tell us whether the appliance is working' }),
  contact: z.object({ name: z.string().trim().min(2, 'Enter your name').max(120), phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number'), email: z.string().trim().email().optional().or(z.literal('')) }).strict(),
  address: z.object({ line: z.string().trim().min(5, 'Enter the full address').max(300), city: z.string().trim().min(2, 'Enter the city').max(100), state: z.string().trim().min(2, 'Enter the state').max(100), pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code') }).strict(),
  acceptTerms: z.literal(true, { message: 'Accept the AMC terms and conditions' }), expectedPrice: z.number().min(0),
}).strict()), wrap(async (req, res) => ok(res, await amc.createOrder(req.user.id, req.body), {}, 201)));
amcRouter.post('/orders/:id/payment', ...customer, wrap(async (req, res) => ok(res, await amc.startPayment(req.user.id, req.params.id))));
amcRouter.post('/orders/:id/verify-payment', ...customer, check(z.object({ razorpayPaymentId: z.string().min(4), razorpaySignature: z.string().min(4) }).strict()), wrap(async (req, res) => ok(res, await amc.confirmPayment(req.user.id, req.params.id, req.body))));
amcRouter.post('/orders/:id/check-payment', ...customer, wrap(async (req, res) => ok(res, await amc.checkPayment(req.user.id, req.params.id))));
amcRouter.get('/mine', ...customer, wrap(async (req, res) => ok(res, await amc.mine(req.user.id))));
amcRouter.get('/mine/:id', ...customer, wrap(async (req, res) => ok(res, await amc.detail(req.user.id, req.params.id))));

// ── Technician: /api/v1/amc/partner ──────────────────────────────────────────
export const amcPartnerRouter = Router();
amcPartnerRouter.use(requireAuth, requireRole('service_provider'), attachServiceProvider);
amcPartnerRouter.post('/jobs/:id/inspection', upload.fields([{ name: 'product', maxCount: 1 }, { name: 'serial', maxCount: 1 }]),
  check(z.object({ result: z.enum(['Passed', 'Failed'], { message: 'Choose whether the appliance passed the check' }), serialNumber: z.string().trim().max(60).optional(), model: z.string().trim().max(80).optional(), condition: z.string().trim().max(60).optional(), note: z.string().trim().max(1000).optional() }).strict()),
  wrap(async (req, res) => ok(res, await amc.recordInspection(req.serviceProvider.id, req.params.id, req.body, req.files || {}))));

// ── Super Admin: /api/v1/super-admin/amc/orders ──────────────────────────────
export const amcAdminRouter = Router();
amcAdminRouter.use(requireAuth, requireRole('super_admin'));
amcAdminRouter.get('/', check(z.object({ stage: z.enum(amc.ADMIN_STAGES).optional(), search: z.string().trim().max(100).optional(), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }).strict(), 'query'),
  wrap(async (req, res) => { const { items, meta } = await amc.adminList(req.query); ok(res, items, meta); }));
amcAdminRouter.get('/:id', wrap(async (req, res) => ok(res, await amc.adminDetail(req.params.id))));
amcAdminRouter.post('/:id/refund', check(z.object({ action: z.enum(['refund', 'skip']), note: z.string().trim().max(1000).optional() }).strict()), wrap(async (req, res) => ok(res, await amc.decideRefund(req.params.id, req.body, req.user))));
