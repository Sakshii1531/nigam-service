import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { ok, created } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import * as asmService from './asm.service.js';
import { ASM_PERMISSIONS } from './asmArea.js';
import { createAsmSchema, updateAsmSchema, transferZoneSchema, listQuerySchema, idParamSchema } from './asm.validation.js';

export const asmRouter = Router();

// An ASM's own profile — how their frontend resolves "which zone am I", the
// same way service-provider routes resolve the caller's own profile from the
// JWT. Defined ahead of the super-admin-only block below since it needs a
// different role.
asmRouter.get('/me', requireAuth, requireRole(ROLES.ASM), async (req, res, next) => {
  try {
    ok(res, await asmService.getAsmByUserId(req.user.id));
  } catch (err) {
    next(err);
  }
});

asmRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess('asm_mgmt'));

// The permission checkboxes, module by module.
asmRouter.get('/permissions', (_req, res) => ok(res, ASM_PERMISSIONS.map(({ key, module, level, description }) => ({ key, module, level, description }))));

asmRouter.get('/', validate(listQuerySchema, 'query'), async (req, res, next) => {
  try {
    ok(res, await asmService.listAsms(req.query));
  } catch (err) {
    next(err);
  }
});

asmRouter.post('/transfer-zone', validate(transferZoneSchema), async (req, res, next) => {
  try {
    ok(res, await asmService.transferZone(req.body, req.user));
  } catch (err) {
    next(err);
  }
});

asmRouter.post('/', validate(createAsmSchema), async (req, res, next) => {
  try {
    created(res, await asmService.createAsm(req.body, req.user));
  } catch (err) {
    next(err);
  }
});

asmRouter.get('/:id/history', validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    ok(res, await asmService.listAsmZoneHistory(req.params.id));
  } catch (err) {
    next(err);
  }
});

asmRouter.get('/:id', validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    ok(res, await asmService.getAsm(req.params.id));
  } catch (err) {
    next(err);
  }
});

asmRouter.put('/:id', validate(idParamSchema, 'params'), validate(updateAsmSchema), async (req, res, next) => {
  try {
    ok(res, await asmService.updateAsm(req.params.id, req.body, req.user));
  } catch (err) {
    next(err);
  }
});

asmRouter.delete('/:id', validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    ok(res, await asmService.deleteAsm(req.params.id));
  } catch (err) {
    next(err);
  }
});
