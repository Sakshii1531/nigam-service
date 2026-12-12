import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole, requireAsmPermission } from '../../middleware/auth.js';
import { ok } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import * as adminServiceProviderService from './adminServiceProvider.service.js';
import { getAsmByUserId } from './asm.service.js';
import * as cityChangeService from '../service-provider/cityChange.service.js';
import {
  changeServiceProviderCitySchema,
  createServiceProviderSchema,
  listServiceProvidersQuerySchema,
  updateServiceProviderStatusSchema,
  idParamSchema,
  cashRemittanceSchema,
} from './adminServiceProvider.validation.js';

export const adminServiceProviderRouter = Router();
// ASM as well as super-admin: an ASM manages the service providers in their
// own zone (verify/approve/suspend, view documents) — the same actions
// super-admin already had, just scoped. Delete stays super-admin-only below.
adminServiceProviderRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.ASM));

/**
 * An ASM's calls get pinned to their own zone; a super-admin's don't. Resolves
 * once per request rather than in the service layer so a bad/missing ASM
 * profile 404s here, before any query runs. Returns { id, name } — the name
 * is needed too, not just the id, so the service layer can fall back to
 * matching a provider's free-text serviceCityName when their `city` ref
 * never resolved at registration (see adminServiceProvider.service.js's
 * cityMatch/findOr404).
 */
export async function scopeCityForCaller(req) {
  if (req.user.role !== ROLES.ASM) return undefined;
  const asm = await getAsmByUserId(req.user.id);
  // getAsmByUserId returns a toJSON()'d plain object (asm.service.js's
  // attachPermissions) — populated refs go through the same transform, so
  // it's city.id here, not city._id.
  return { id: String(asm.city.id || asm.city._id || asm.city), name: asm.city.name };
}

adminServiceProviderRouter.get('/', requireAsmPermission('techs:view'), validate(listServiceProvidersQuerySchema, 'query'), async (req, res, next) => {
  try {
    const scopedCity = await scopeCityForCaller(req);
    const query = scopedCity ? { ...req.query, city: scopedCity.id } : req.query;
    const { items, meta } = await adminServiceProviderService.listServiceProviders(query);
    ok(res, items, meta);
  } catch (err) {
    next(err);
  }
});

adminServiceProviderRouter.post(
  '/',
  requireRole(ROLES.SUPER_ADMIN),
  validate(createServiceProviderSchema),
  async (req, res, next) => {
    try {
      ok(res, await adminServiceProviderService.createServiceProvider(req.body, req.user.id), {}, 201);
    } catch (err) {
      next(err);
    }
  },
);

adminServiceProviderRouter.get('/:id', requireAsmPermission('techs:view'), validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    const scopedCity = await scopeCityForCaller(req);
    ok(res, await adminServiceProviderService.getServiceProvider(req.params.id, scopedCity));
  } catch (err) {
    next(err);
  }
});

adminServiceProviderRouter.patch(
  '/:id/status',
  requireAsmPermission('techs:manage'),
  validate(idParamSchema, 'params'),
  validate(updateServiceProviderStatusSchema),
  async (req, res, next) => {
    try {
      const scopedCity = await scopeCityForCaller(req);
      ok(res, await adminServiceProviderService.updateServiceProviderStatus(req.params.id, req.body.status, scopedCity, req.user.id));
    } catch (err) {
      next(err);
    }
  },
);

// Direct change — super-admin only. An ASM goes through the request queue
// (city-change-requests), since a move can take a provider out of their zone.
adminServiceProviderRouter.patch(
  '/:id/city',
  requireRole(ROLES.SUPER_ADMIN),
  validate(idParamSchema, 'params'),
  validate(changeServiceProviderCitySchema),
  async (req, res, next) => {
    try {
      ok(res, await cityChangeService.changeCityDirectly(req.params.id, { ...req.body, adminId: req.user.id }));
    } catch (err) {
      next(err);
    }
  },
);

/**
 * Records that a partner handed over cash they collected from customers.
 * Super-admin only — it adjusts how much company money the partner holds.
 */
adminServiceProviderRouter.post(
  '/:id/cash-remittance',
  requireRole(ROLES.SUPER_ADMIN),
  validate(idParamSchema, 'params'),
  validate(cashRemittanceSchema),
  async (req, res, next) => {
    try {
      ok(res, await adminServiceProviderService.recordCashRemittance(req.params.id, req.body, req.user?.id || req.user?._id));
    } catch (err) {
      next(err);
    }
  },
);

adminServiceProviderRouter.delete(
  '/:id',
  requireRole(ROLES.SUPER_ADMIN),
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      ok(res, await adminServiceProviderService.deleteServiceProvider(req.params.id));
    } catch (err) {
      next(err);
    }
  },
);
