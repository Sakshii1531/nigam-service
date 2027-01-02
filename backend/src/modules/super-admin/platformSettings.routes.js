import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { ok } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import * as platformSettingsService from './platformSettings.service.js';
import { updateSettingsSchema, sidebarLayoutSchema } from './platformSettings.validation.js';

export const platformSettingsRouter = Router();

platformSettingsRouter.get('/public', async (req, res, next) => {
  try {
    ok(res, await platformSettingsService.getPublicSettings());
  } catch (err) {
    next(err);
  }
});

platformSettingsRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess(['settings', 'partner_settings', 'payouts_advance']));

platformSettingsRouter.get('/', async (req, res, next) => {
  try {
    ok(res, await platformSettingsService.getSettings());
  } catch (err) {
    next(err);
  }
});

platformSettingsRouter.put('/', validate(updateSettingsSchema), async (req, res, next) => {
  try {
    ok(res, await platformSettingsService.updateSettings(req.body, req.user.id));
  } catch (err) {
    next(err);
  }
});

// How the Super Admin sidebar is arranged (categories and the links in each).
platformSettingsRouter.get('/sidebar-layout', async (req, res, next) => {
  try {
    ok(res, await platformSettingsService.getSidebarLayout());
  } catch (err) {
    next(err);
  }
});

platformSettingsRouter.put('/sidebar-layout', validate(sidebarLayoutSchema), async (req, res, next) => {
  try {
    ok(res, await platformSettingsService.setSidebarLayout(req.body.layout, req.user.id));
  } catch (err) {
    next(err);
  }
});
