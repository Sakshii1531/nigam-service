import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { attachServiceProvider } from '../../middleware/serviceProvider.js';
import { validate } from '../../middleware/validate.js';
import { ok, created } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import { ASSESSMENT_STATUSES } from './skillAssessment.model.js';
import * as service from './skillCertification.service.js';

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const idParam = validate(z.object({ id: objectId }), 'params');
const wrap = (fn, send = ok) => async (req, res, next) => { try { send(res, await fn(req)); } catch (err) { next(err); } };

export const skillCertificationRouter = Router();
skillCertificationRouter.use(requireAuth, requireRole(ROLES.SERVICE_PROVIDER), attachServiceProvider);
skillCertificationRouter.get('/', wrap((req) => service.partnerOverview(req.serviceProvider)));
skillCertificationRouter.post('/categories/:id/start', idParam, wrap((req) => service.startAttempt(req.serviceProvider, req.params.id)));
skillCertificationRouter.get('/attempts/:id', idParam, wrap((req) => service.getAttempt(req.serviceProvider, req.params.id)));
skillCertificationRouter.post('/attempts/:id/submit', idParam,
  validate(z.object({ answers: z.array(z.number().int().min(0).max(5)).min(1).max(100) }).strict()),
  wrap((req) => service.submitAttempt(req.serviceProvider, req.params.id, req.body.answers)));

const assessmentSchema = z.object({
  enabled: z.boolean(),
  totalQuestions: z.number().int().min(1).max(100),
  marksPerQuestion: z.number().min(1).max(100),
  passPercent: z.number().int().min(1).max(100),
  retakeAllowed: z.boolean(),
  retakeAfterHours: z.number().int().min(0).max(8760),
  maxAttempts: z.number().int().min(0).max(100),
}).strict();

// The options and the correct answer are always saved together, so the answer
// can never point at an option that no longer exists.
const questionSchema = z.object({
  text: z.string().trim().min(3).max(1000),
  options: z.array(z.string().trim().min(1).max(300)).min(2).max(6),
  correctIndex: z.number().int().min(0),
}).strict()
  .refine((q) => q.correctIndex < q.options.length, { message: 'Choose which option is correct', path: ['correctIndex'] })
  .refine((q) => new Set(q.options.map((o) => o.toLowerCase())).size === q.options.length, { message: 'Each option must be different', path: ['options'] });

export const adminSkillCertificationRouter = Router();
adminSkillCertificationRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess('partner_skills'));
adminSkillCertificationRouter.get('/categories', wrap(() => service.adminCategories()));
adminSkillCertificationRouter.put('/categories/:id/assessment', idParam, validate(assessmentSchema), wrap((req) => service.updateAssessment(req.params.id, req.body, req.user.id)));
adminSkillCertificationRouter.get('/categories/:id/questions', idParam, wrap((req) => service.listQuestions(req.params.id)));
adminSkillCertificationRouter.post('/categories/:id/questions', idParam, validate(questionSchema), wrap((req) => service.createQuestion(req.params.id, req.body, req.user.id), created));
adminSkillCertificationRouter.put('/questions/:id', idParam, validate(questionSchema), wrap((req) => service.updateQuestion(req.params.id, req.body, req.user.id)));
adminSkillCertificationRouter.patch('/questions/:id', idParam, validate(z.object({ isArchived: z.boolean() }).strict()), wrap((req) => service.updateQuestion(req.params.id, req.body, req.user.id)));
adminSkillCertificationRouter.get('/results', validate(z.object({
  status: z.enum(ASSESSMENT_STATUSES.filter((s) => s !== 'In Progress')).optional(),
  skill: objectId.optional(),
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}), 'query'), wrap((req) => service.listResults(req.query)));
adminSkillCertificationRouter.post('/results/:id/approve', idParam, wrap((req) => service.approve(req.params.id, req.user.id)));
adminSkillCertificationRouter.post('/results/:id/reject', idParam,
  validate(z.object({ reason: z.string().trim().min(5, 'Give the partner a reason').max(500) }).strict()),
  wrap((req) => service.reject(req.params.id, req.body.reason, req.user.id)));
