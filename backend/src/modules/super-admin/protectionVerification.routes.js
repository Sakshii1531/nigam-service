import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import { ACTIVATION_STATUSES, streamFile } from '../warranty-amc-exchange/protectionActivation.js';
import * as service from './protectionVerification.service.js';

const kind = z.enum(['amc', 'extended-warranty']);
const target = validate(z.object({ kind, id: z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id') }).passthrough(), 'params');
const handle = (fn) => async (req, res, next) => { try { const data = await fn(req, res); if (data !== undefined) ok(res, data); } catch (e) { next(e); } };

export const protectionVerificationRouter = Router();
protectionVerificationRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess(['shield_verify', 'shield_plans']));

protectionVerificationRouter.get('/summary', handle(() => service.summary()));
protectionVerificationRouter.get('/', validate(z.object({
  kind, status: z.enum([...ACTIVATION_STATUSES, 'Refund to decide']).optional(), search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(50).optional(),
}), 'query'), async (req, res, next) => {
  try { const { items, meta } = await service.list(req.query); ok(res, items, meta); } catch (e) { next(e); }
});
protectionVerificationRouter.get('/:kind/:id', target, handle((req) => service.detail(req.params.kind, req.params.id)));
protectionVerificationRouter.get('/:kind/:id/documents/:fileId', target, handle(async (req, res) => {
  await streamFile(res, await service.document(req.params.kind, req.params.id, req.params.fileId));
}));
protectionVerificationRouter.post('/:kind/:id/decision', target, validate(z.object({
  action: z.enum(['approve', 'reject', 'request-info']), note: z.string().trim().max(1000).optional(),
}).strict()), handle((req) => service.decide(req.params.kind, req.params.id, req.body, req.user.id)));
protectionVerificationRouter.post('/:kind/:id/refund', target, validate(z.object({
  action: z.enum(['refund', 'no-refund']), note: z.string().trim().max(1000).optional(),
}).strict()), handle((req) => service.decideRefund(req.params.kind, req.params.id, req.body, req.user.id)));
