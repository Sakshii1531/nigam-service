import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, requirePermission, requireRole } from '../../middleware/auth.js';
import { attachServiceProvider } from '../../middleware/serviceProvider.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { created, ok } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import { getGrowthConfig } from './growthConfig.model.js';
import { BENEFIT_CATEGORIES, CLAIM_TYPES, CONDITION_TYPES, FREQUENCIES, VALUE_TYPES } from './partnerBenefit.model.js';
import { CLAIM_STATUSES } from './benefitClaim.model.js';
import { GROWTH_EVENT_KINDS } from './growthEvent.model.js';
import * as growth from './partnerGrowth.service.js';
import * as claims from './claims.service.js';
import * as admin from './growthAdmin.service.js';

// Claim documents only: the shared uploader also takes 50 MB videos.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 10 } });

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const idParam = validate(z.object({ id: objectId }), 'params');
const documentParam = validate(z.object({ id: objectId, documentId: objectId }), 'params');
const text = (max) => z.string().trim().max(max);
const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a colour');
const lines = z.array(text(200).min(1)).max(20).default([]);

// ─── Partner app: /api/v1/service-provider/growth ─────────────────────────

export const partnerGrowthRouter = Router();
partnerGrowthRouter.use(requireAuth, requireRole(ROLES.SERVICE_PROVIDER), attachServiceProvider);

partnerGrowthRouter.get('/', wrap(async (req, res) => ok(res, await growth.getGrowth(req.serviceProvider._id))));
partnerGrowthRouter.get('/claims', wrap(async (req, res) => ok(res, await claims.listPartnerClaims(req.serviceProvider._id))));

// These two arrive as form data, so every field is text.
const applySchema = z.object({
  note: text(1000).default(''),
  requestedAmount: z.coerce.number().min(0).max(10000000).default(0),
  acceptTerms: z.enum(['true', 'false']).transform((v) => v === 'true'),
});
partnerGrowthRouter.post('/benefits/:id/claims', idParam, upload.array('documents', 10), validate(applySchema), wrap(async (req, res) =>
  created(res, await claims.submitClaim(req.serviceProvider._id, req.params.id, req.body, req.files || [], req.user.id))));
partnerGrowthRouter.post('/claims/:id/respond', idParam, upload.array('documents', 10), validate(z.object({ note: text(1000).default('') })), wrap(async (req, res) =>
  ok(res, await claims.resubmitClaim(req.serviceProvider._id, req.params.id, req.body, req.files || [], req.user.id))));
partnerGrowthRouter.get('/claims/:id/documents/:documentId', documentParam, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  ok(res, await claims.claimDocument({ claimId: req.params.id, documentId: req.params.documentId, partnerId: req.serviceProvider._id }));
}));

// ─── Super admin: /api/v1/super-admin/partner-growth ──────────────────────

export const adminPartnerGrowthRouter = Router();
adminPartnerGrowthRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN));
const manage = requirePermission('welfare:manage');
const anyOf = (...keys) => (req, res, next) =>
  next(keys.some((k) => req.user.permissions.includes(k)) ? undefined : new ApiError(403, `Missing permission: ${keys.join(' or ')}`));
const anyWelfare = anyOf('welfare:manage', 'welfare:review', 'welfare:finance');
const claimsTeam = anyOf('welfare:review', 'welfare:finance');

const rankSchema = z.object({
  key: text(60).optional(),
  abbr: text(12).min(1),
  name: text(60).min(1),
  minJobs: z.number().int().min(0).max(10000000),
  minRating: z.number().min(0).max(5).default(0),
  color,
  icon: text(30).default('shield'),
  description: text(600).default(''),
  perks: lines,
  requirements: lines,
  responsibilities: lines,
  isActive: z.boolean(),
}).strict();
const milestoneSchema = z.object({
  key: text(60).optional(),
  years: z.number().int().min(1).max(60),
  title: text(60).min(1),
  color,
  description: text(600).default(''),
  isActive: z.boolean(),
}).strict();
const configSchema = z.object({
  revision: z.number().int().min(1),
  ranks: z.array(rankSchema).min(1).max(20),
  milestones: z.array(milestoneSchema).max(20),
  settings: z.object({
    jobMilestones: z.array(z.number().int().min(1).max(10000000)).max(30),
    expiryNoticeDays: z.number().int().min(1).max(90),
    anniversaryReportDays: z.number().int().min(1).max(365),
    separateFinanceApprover: z.boolean(),
  }).strict(),
}).strict();

adminPartnerGrowthRouter.get('/config', anyWelfare, wrap(async (req, res) => ok(res, await getGrowthConfig())));
adminPartnerGrowthRouter.put('/config', manage, validate(configSchema), wrap(async (req, res) => ok(res, await admin.updateConfig(req.body, req.user.id))));
adminPartnerGrowthRouter.get('/options', anyWelfare, wrap(async (req, res) => ok(res, {
  ...(await admin.formOptions()),
  benefitCategories: BENEFIT_CATEGORIES, frequencies: FREQUENCIES, claimTypes: CLAIM_TYPES, valueTypes: VALUE_TYPES, claimStatuses: CLAIM_STATUSES,
})));

const money = z.number().min(0).max(1000000000);
const date = z.coerce.date().nullable().default(null);
const benefitFields = {
  kind: z.enum(['benefit', 'scheme']),
  name: text(80).min(1),
  category: z.enum(BENEFIT_CATEGORIES),
  description: text(1000).default(''),
  icon: text(30).default('gift'),
  valueType: z.enum(VALUE_TYPES),
  amount: money,
  currency: z.literal('INR').default('INR'),
  valueText: text(60).default(''),
  frequency: z.enum(FREQUENCIES),
  customDays: z.number().int().min(1).max(3650).nullable().default(null),
  eligibility: z.object({
    logic: z.enum(['AND', 'OR']),
    groups: z.array(z.object({
      logic: z.enum(['AND', 'OR']),
      conditions: z.array(z.object({
        type: z.enum(CONDITION_TYPES),
        value: z.union([z.number().min(0), text(80).min(1), z.array(text(80).min(1)).min(1).max(50)]),
      }).strict()).min(1).max(10),
    }).strict()).max(5),
  }).strict(),
  otherConditions: text(1000).default(''),
  startDate: date,
  endDate: date,
  budget: money.nullable().default(null),
  perPartnerCap: money.nullable().default(null),
  claimRequired: z.boolean(),
  claimType: z.enum(CLAIM_TYPES),
  requiredDocuments: z.array(text(100).min(1)).max(10).default([]),
  financeApproval: z.boolean(),
  autoUnlock: z.boolean(),
  visibility: z.enum(['all', 'eligible']),
  terms: text(8000).default(''),
};
const version = z.number().int().min(1);

adminPartnerGrowthRouter.get('/benefits', anyWelfare, validate(z.object({ kind: z.enum(['benefit', 'scheme']).optional(), status: text(20).optional(), category: text(600).optional() }), 'query'), wrap(async (req, res) => ok(res, await admin.listBenefits(req.query))));
adminPartnerGrowthRouter.post('/benefits', manage, validate(z.object(benefitFields).strict()), wrap(async (req, res) => created(res, await admin.createBenefit(req.body, req.user.id))));
adminPartnerGrowthRouter.post('/benefits/examples', manage, wrap(async (req, res) => ok(res, await admin.addExamples(req.user.id))));
adminPartnerGrowthRouter.put('/benefits/:id', manage, idParam, validate(z.object({ ...benefitFields, version }).strict()), wrap(async (req, res) => ok(res, await admin.updateBenefit(req.params.id, req.body, req.user.id))));
adminPartnerGrowthRouter.post('/benefits/:id/status', manage, idParam, validate(z.object({ status: z.enum(['Active', 'Paused', 'Expired']), version }).strict()), wrap(async (req, res) => ok(res, await admin.setBenefitStatus(req.params.id, req.body, req.user.id))));
adminPartnerGrowthRouter.post('/benefits/:id/preview', manage, idParam, validate(z.object({
  rankKey: text(60).optional(),
  jobs: z.number().int().min(0),
  years: z.number().int().min(0).max(60),
  rating: z.number().min(0).max(5),
  category: text(80).default(''),
  city: text(80).default(''),
  active: z.boolean(),
}).strict()), wrap(async (req, res) => ok(res, await admin.previewBenefit(req.params.id, req.body))));
adminPartnerGrowthRouter.post('/benefits/:id/unlock', manage, idParam, validate(z.object({ partner: text(40).min(1) }).strict()), wrap(async (req, res) => ok(res, await admin.unlockBenefit(req.params.id, req.body.partner, req.user.id))));

adminPartnerGrowthRouter.get('/claims', claimsTeam, validate(z.object({
  status: text(40).optional(),
  search: text(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}), 'query'), wrap(async (req, res) => ok(res, await claims.listClaims(req.query))));
adminPartnerGrowthRouter.get('/claims/:id', claimsTeam, idParam, wrap(async (req, res) => ok(res, await claims.getClaim(req.params.id))));
adminPartnerGrowthRouter.get('/claims/:id/documents/:documentId', claimsTeam, documentParam, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  ok(res, await claims.claimDocument({ claimId: req.params.id, documentId: req.params.documentId, adminId: req.user.id }));
}));
adminPartnerGrowthRouter.post('/claims/:id/actions', claimsTeam, idParam, validate(z.object({
  action: z.enum(['check', 'review', 'request_info', 'approve', 'reject', 'fulfil', 'close']),
  message: text(1000).default(''),
  amount: money.optional(),
  method: text(40).optional(),
  reference: text(100).optional(),
}).strict()), wrap(async (req, res) => ok(res, await claims.actOnClaim(req.params.id, req.body, req.user))));

adminPartnerGrowthRouter.post('/jobs/:jobId/eligibility', manage, validate(z.object({ jobId: text(40).min(1) }), 'params'), validate(z.object({ disqualified: z.boolean(), reason: text(500).min(3, 'Give a reason') }).strict()), wrap(async (req, res) => ok(res, await admin.setJobDisqualified(req.params.jobId, req.body, req.user.id))));
adminPartnerGrowthRouter.post('/recognition', manage, validate(z.object({
  partner: text(40).min(1),
  kind: z.enum(['award', 'recognition', 'certification']),
  title: text(80).min(1),
  detail: text(500).default(''),
  hallOfFame: z.boolean().default(false),
  requestId: z.string().uuid(),
}).strict()), wrap(async (req, res) => created(res, await admin.addRecognition(req.body, req.user.id))));
adminPartnerGrowthRouter.get('/history', anyWelfare, validate(z.object({
  partner: text(40).optional(),
  kinds: text(200).refine((v) => v.split('|').every((k) => GROWTH_EVENT_KINDS.includes(k)), 'Unknown history type').optional(),
  limit: z.coerce.number().int().min(1).max(300).default(100),
}), 'query'), wrap(async (req, res) => ok(res, await admin.listHistory(req.query))));
adminPartnerGrowthRouter.get('/reports', anyWelfare, wrap(async (req, res) => ok(res, await admin.report())));
