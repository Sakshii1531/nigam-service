import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { ok, created } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import * as cityService from './city.service.js';
import * as cityInterest from './cityInterest.service.js';
import { z } from 'zod';
import { createCitySchema, updateCitySchema, idParamSchema, lookupPincodeQuerySchema } from './city.validation.js';
import { LocationChangeLog } from './locationChangeLog.model.js';

export const cityRouter = Router();

// ── Public route: list active cities (used by service provider registration) ──────
cityRouter.get('/public', async (req, res, next) => {
  try {
    ok(res, await cityService.listActiveCities());
  } catch (err) {
    next(err);
  }
});

// ── Public route: Centralized Location Master (India → State → District → City → PINs) ──
cityRouter.get('/location-master', async (req, res, next) => {
  try {
    ok(res, await cityService.getLocationMaster());
  } catch (err) {
    next(err);
  }
});

// ── Public route: Resolve a 6-digit PIN code to its operational City/District/State ──
cityRouter.get('/lookup-pincode', validate(lookupPincodeQuerySchema, 'query'), async (req, res, next) => {
  try {
    ok(res, await cityService.lookupByPincode(req.query.pincode));
  } catch (err) {
    next(err);
  }
});

// ── Signed-in customer outside NCC's cities: "notify me when you launch" ──────
const interestBody = z.object({ city: z.string().trim().min(1, 'Enter your city').max(150), state: z.string().trim().max(100).optional().default(''), district: z.string().trim().max(100).optional().default(''), pincode: z.string().trim().regex(/^d{6}$/).optional().or(z.literal('')) }).strict();
cityRouter.get('/interest/mine', requireAuth, requireRole(ROLES.CUSTOMER), async (req, res, next) => {
  try { ok(res, await cityInterest.interestOf(req.user.id, 'customer')); } catch (err) { next(err); }
});
cityRouter.post('/interest', requireAuth, requireRole(ROLES.CUSTOMER), validate(interestBody), async (req, res, next) => {
  try {
    ok(res, await cityInterest.recordInterest({ kind: 'customer', user: req.user.id, address: req.body }));
  } catch (err) { next(err); }
});

// ── All routes below require Super Admin auth ────────────────────────────────
cityRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess('cities'));

cityRouter.get('/', async (req, res, next) => {
  try {
    ok(res, await cityService.listCities());
  } catch (err) {
    next(err);
  }
});

// Reusable location change history reader (Services, Products, ASM zones).
cityRouter.get('/location-history', async (req, res, next) => {
  try {
    const query = {};
    if (req.query.entityType) query.entityType = String(req.query.entityType);
    if (req.query.entityId) query.entityId = String(req.query.entityId);
    const logs = await LocationChangeLog.find(query).sort({ createdAt: -1 }).limit(30);
    ok(res, logs);
  } catch (err) {
    next(err);
  }
});

// Cities people have asked for, most asked first.
cityRouter.get('/interest', async (req, res, next) => {
  try { ok(res, await cityInterest.listInterest()); } catch (err) { next(err); }
});

cityRouter.post('/', validate(createCitySchema), async (req, res, next) => {
  try {
    created(res, await cityService.createCity(req.body));
  } catch (err) {
    next(err);
  }
});

cityRouter.get('/:id', validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    ok(res, await cityService.getCity(req.params.id));
  } catch (err) {
    next(err);
  }
});

cityRouter.put('/:id', validate(idParamSchema, 'params'), validate(updateCitySchema), async (req, res, next) => {
  try {
    ok(res, await cityService.updateCity(req.params.id, req.body));
  } catch (err) {
    next(err);
  }
});

cityRouter.delete('/:id', validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    ok(res, await cityService.deleteCity(req.params.id));
  } catch (err) {
    next(err);
  }
});
