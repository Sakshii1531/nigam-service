import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole, requireAsmPermission, requireAdminAccess } from '../../middleware/auth.js';
import { ok } from '../../utils/respond.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { ROLES } from '../../config/constants.js';
import * as adminServiceProviderService from './adminServiceProvider.service.js';
import { areaOfUser } from './asmArea.js';
import { resolveStaffArea } from './staffScope.js';
import { PARTNER_PAGE_KEYS } from './adminPermissions.js';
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
adminServiceProviderRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN, ROLES.ASM), requireAdminAccess(PARTNER_PAGE_KEYS));

/**
 * An ASM's calls get pinned to their own zone; a super-admin's don't. Resolves
 * once per request rather than in the service layer so a bad/missing ASM
 * profile 404s here, before any query runs. Returns { ids, names }: every city
 * in their area (base city and zones), names too so a provider whose `city`
 * ref never resolved still matches by their typed city name.
 */
export async function scopeCityForCaller(req) {
  if (req.user.role === ROLES.ASM) {
    const area = await areaOfUser(req.user.id);
    if (!area) throw new ApiError(404, 'ASM profile not found for this account');
    return { ids: area.ids, names: area.names };
  }
  if (req.user.role === ROLES.SUB_ADMIN) {
    const area = await resolveStaffArea(req.user);
    if (!area) return undefined;
    return { ids: area.ids, names: area.names };
  }
  return undefined;
}

adminServiceProviderRouter.get('/', requireAsmPermission('techs:view'), validate(listServiceProvidersQuerySchema, 'query'), async (req, res, next) => {
  try {
    const scopedCity = await scopeCityForCaller(req);
    const query = scopedCity ? { ...req.query, area: scopedCity } : req.query;
    const { items, meta } = await adminServiceProviderService.listServiceProviders(query);
    ok(res, items, meta);
  } catch (err) {
    next(err);
  }
});

adminServiceProviderRouter.post(
  '/',
  requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN),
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
  requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN),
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
  requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN),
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
  requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN),
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      ok(res, await adminServiceProviderService.deleteServiceProvider(req.params.id));
    } catch (err) {
      next(err);
    }
  },
);
