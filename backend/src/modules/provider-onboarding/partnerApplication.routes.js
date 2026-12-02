import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { requireAuth, requireRole, requireAsmPermission } from '../../middleware/auth.js';
import { attachServiceProvider } from '../../middleware/serviceProvider.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../utils/respond.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { upload } from '../shared/fileUpload.js';
import { DOCUMENTS } from './partnerApplication.js';
import * as svc from './partnerApplication.service.js';

const wrap = fn => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
const oid = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID');
const text = (max = 200) => z.string().trim().max(max);
const required = (label, max = 200) => z.string().trim().min(1, `Enter ${label}`).max(max);
const phone = z.string().trim().regex(/^\d{10}$/, 'Enter a 10-digit mobile number');
const pastDate = z.coerce.date().refine(d => d < new Date(), 'Enter a date in the past');
const isTest = process.env.NODE_ENV === 'test';
// Like validate(), but the applicant sees the actual problem, not 'Validation failed'.
const check = (schema, source = 'body') => (req, _res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) return next(new ApiError(400, result.error.issues[0]?.message || 'Validation failed', result.error.flatten()));
  req[source] = result.data;
  next();
};

// ── Public: step 1 creates the account ──────────────────────────────────────
export const partnerRegistrationRouter = Router();
const otpLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { data: null, error: { message: 'Too many codes requested. Please wait a few minutes.' }, meta: {} } });
const startLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { data: null, error: { message: 'Too many attempts. Please wait a few minutes.' }, meta: {} } });
const contact = z.discriminatedUnion('channel', [
  z.object({ channel: z.literal('mobile'), value: phone }).strict(),
  z.object({ channel: z.literal('email'), value: z.string().trim().email('Enter a valid email address') }).strict(),
]);
const code = z.string().trim().regex(/^\d{4,8}$/, 'Enter the code you received');
partnerRegistrationRouter.post('/otp', ...(isTest ? [] : [otpLimit]), check(contact), wrap(async (req, res) => ok(res, await svc.sendContactOtp(req.body))));
partnerRegistrationRouter.post('/otp/verify', ...(isTest ? [] : [startLimit]), check(z.object({ channel: z.enum(['mobile', 'email']), value: z.string().trim().min(3).max(200), code }).strict()), wrap(async (req, res) => ok(res, await svc.verifyContactOtp(req.body))));
const startSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(120).regex(/^[A-Za-z .'-]+$/, 'Use letters only in your name'),
  fatherName: z.string().trim().min(2, "Enter your father's name").max(120),
  dob: pastDate, gender: z.enum(['Male', 'Female', 'Other', 'Prefer not to say']),
  phone, phoneProof: z.string().min(10).max(200),
  email: z.string().trim().email('Enter a valid email address'), emailProof: z.string().min(10).max(200),
  password: z.string().min(8, 'Use at least 8 characters').max(100),
});
partnerRegistrationRouter.post('/start', ...(isTest ? [] : [startLimit]), upload.fields([{ name: 'selfie', maxCount: 1 }]), wrap(async (req, res) => {
  const parsed = startSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message || 'Validation failed', parsed.error.issues);
  ok(res, await svc.startApplication(parsed.data, req.files?.selfie?.[0]), {}, 201);
}));
// The old one-page form. Applications now go through the five steps above.
partnerRegistrationRouter.post('/', (_req, _res, next) => next(new ApiError(410, 'Registration has moved to the new 5-step form. Please update the app and start again.')));

// ── The applicant's own application (signed in) ─────────────────────────────
export const partnerApplicationRouter = Router();
partnerApplicationRouter.use(requireAuth, requireRole('service_provider'), attachServiceProvider);
const address = z.object({ house: required('house or flat number'), street: required('street or locality'), village: text().optional().default(''), district: required('district'), city: required('city or town'), state: required('state'), pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code'), landmark: text().optional().default('') }).strict();
const stepSchemas = {
  1: z.object({ name: startSchema.shape.name, fatherName: startSchema.shape.fatherName, dob: pastDate, gender: startSchema.shape.gender }).strict(),
  2: z.object({ currentAddress: address, sameAsCurrent: z.boolean(), permanentAddress: address.optional(), cityId: oid, addressProofType: required('the address proof type', 80) }).strict().refine(v => v.sameAsCurrent || v.permanentAddress, { message: 'Enter your permanent address', path: ['permanentAddress'] }),
  3: z.object({
    aadhaarLast4: z.string().regex(/^\d{4}$/, 'Enter only the last 4 digits of your Aadhaar'),
    panNumber: z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid PAN, e.g. ABCDE1234F'),
    fieldRole: z.boolean(),
    licence: z.object({ number: text(30).optional().default(''), vehicleClass: text(60).optional().default(''), issueDate: z.coerce.date().optional().nullable(), expiryDate: z.coerce.date().optional().nullable(), issuingAuthority: text(120).optional().default('') }).strict().optional(),
  }).strict().superRefine((v, ctx) => {
    if (!v.fieldRole) return;
    const l = v.licence || {};
    if (!/^[A-Z0-9-]{8,20}$/i.test((l.number || '').replace(/\s/g, ''))) ctx.addIssue({ code: 'custom', path: ['licence', 'number'], message: 'Enter your driving licence number' });
    if (!l.vehicleClass) ctx.addIssue({ code: 'custom', path: ['licence', 'vehicleClass'], message: 'Enter the vehicle class on your licence' });
    if (!l.expiryDate) ctx.addIssue({ code: 'custom', path: ['licence', 'expiryDate'], message: 'Enter the licence expiry date' });
  }),
  4: z.object({
    experienceYears: z.coerce.number().min(0).max(60), previousCompany: text(150).optional().default(''), qualification: required('your technical qualification', 150), certifications: text(500).optional().default(''),
    categories: z.array(z.string().min(1)).min(1, 'Choose at least one service category').max(30),
    productSkills: z.array(text(80)).max(40).default([]), brands: z.array(text(60)).max(40).default([]), languages: z.array(text(40)).min(1, 'Choose at least one language').max(15),
    bank: z.object({ holderName: required('the account holder name', 120), bankName: required('the bank name', 120), ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC, e.g. SBIN0001234'), accountNumber: z.string().trim().regex(/^\d{9,18}$/, 'Enter a valid account number').optional().or(z.literal('')) }).strict(),
    emergencyContact: z.object({ name: required('an emergency contact name', 120), relation: required('the relation', 60), phone }).strict(),
    references: z.array(z.object({ name: required('the reference name', 120), phone, relation: text(60).optional().default('') }).strict()).min(1, 'Add at least one reference').max(3),
  }).strict(),
  5: z.object({ consents: z.object({ agreement: z.boolean(), terms: z.boolean(), privacy: z.boolean(), declaration: z.boolean() }).strict() }).strict(),
};
partnerApplicationRouter.get('/', wrap(async (req, res) => ok(res, await svc.getOwnApplication(req.serviceProvider.id))));
partnerApplicationRouter.patch('/steps/:step', wrap(async (req, res) => {
  const step = Number(req.params.step), schema = stepSchemas[step];
  if (!schema) throw new ApiError(404, 'Unknown step');
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message || 'Validation failed', parsed.error.issues);
  ok(res, await svc.saveStep(req.serviceProvider.id, req.user, step, parsed.data));
}));
const docKey = (req, _res, next) => (DOCUMENTS[req.params.key] ? next() : next(new ApiError(404, 'Unknown document')));
partnerApplicationRouter.post('/documents/:key', docKey, upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'front', maxCount: 1 }, { name: 'back', maxCount: 1 }]), wrap(async (req, res) => ok(res, await svc.uploadDocument(req.serviceProvider.id, req.user, req.params.key, req.files))));
partnerApplicationRouter.get('/documents/:key/:side', docKey, wrap(async (req, res) => { res.set('Cache-Control', 'no-store'); ok(res, await svc.ownDocumentLink(req.serviceProvider.id, req.params.key, req.params.side)); }));
partnerApplicationRouter.post('/submit', wrap(async (req, res) => ok(res, await svc.submitApplication(req.serviceProvider.id, req.user))));
const ownContact = z.object({ channel: z.enum(['mobile', 'email']), value: z.string().trim().email().optional() }).strict();
partnerApplicationRouter.post('/contact/send', ...(isTest ? [] : [otpLimit]), check(ownContact), wrap(async (req, res) => ok(res, await svc.sendOwnContactOtp(req.serviceProvider, req.body))));
partnerApplicationRouter.post('/contact/verify', ...(isTest ? [] : [startLimit]), check(ownContact.extend({ code })), wrap(async (req, res) => ok(res, await svc.confirmOwnContact(req.serviceProvider, req.user, req.body))));

// ── Super Admin / Area Service Manager ──────────────────────────────────────
export const servicePartnersRouter = Router();
servicePartnersRouter.use(requireAuth, requireRole('super_admin', 'asm'), requireAsmPermission('techs:view'));
const listQuery = z.object({
  status: z.enum(['all', 'pending', 'active', 'inactive', 'rejected', 'incomplete']).optional(),
  search: text(100).optional(), name: text(100).optional(), partnerId: text(40).optional(), applicationId: text(40).optional(), mobile: text(15).optional(), email: text(120).optional(),
  city: text(100).optional(), district: text(100).optional(), state: text(100).optional(), pincode: text(6).optional(), category: text(30).optional(), asm: text(30).optional(), stage: text(60).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sort: z.enum(['newest', 'oldest', 'name']).optional(), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  format: z.enum(['xlsx', 'csv']).optional(),
}).strict();
servicePartnersRouter.get('/', validate(listQuery, 'query'), wrap(async (req, res) => { const { items, meta } = await svc.listPartners(req.user, req.query); ok(res, items, meta); }));
servicePartnersRouter.get('/summary', wrap(async (req, res) => ok(res, await svc.partnerSummary(req.user))));
servicePartnersRouter.get('/export', validate(listQuery, 'query'), wrap(async (req, res) => {
  const { format = 'xlsx', ...filters } = req.query;
  const file = await svc.exportPartners(req.user, filters, format);
  res.set({ 'Content-Type': file.contentType, 'Content-Disposition': `attachment; filename="${file.filename}"`, 'Cache-Control': 'no-store', 'X-Record-Count': String(file.count), 'Access-Control-Expose-Headers': 'Content-Disposition, X-Record-Count' });
  res.send(file.buffer);
}));
servicePartnersRouter.use('/:id', validate(z.object({ id: oid }).passthrough(), 'params'));
servicePartnersRouter.get('/:id', wrap(async (req, res) => ok(res, await svc.adminProfile(req.params.id, req.user))));
servicePartnersRouter.get('/:id/documents/:key/:side', docKey, wrap(async (req, res) => { res.set('Cache-Control', 'no-store'); ok(res, await svc.adminDocumentLink(req.params.id, req.user, req.params.key, req.params.side)); }));
const manage = requireAsmPermission('techs:manage');
const revision = z.number().int().min(0).optional();
const reason = z.string().trim().min(3, 'Write a short reason').max(2000);
servicePartnersRouter.post('/:id/documents/:key', manage, docKey, check(z.object({
  revision, action: z.enum(['under_review', 'verify', 'reject', 'reupload', 'not_applicable', 'remark']),
  remarks: text(2000).optional(), partnerMessage: text(1000).optional(),
  authenticity: z.enum(['Genuine', 'Suspicious', 'Not checked']).optional(), source: text(200).optional(),
  details: z.object({ holderName: text(120).optional(), dob: z.coerce.date().optional().nullable(), vehicleClass: text(60).optional(), issueDate: z.coerce.date().optional().nullable(), expiryDate: z.coerce.date().optional().nullable(), issuingAuthority: text(120).optional(), proofType: text(80).optional() }).strict().optional(),
}).strict()), wrap(async (req, res) => ok(res, await svc.reviewDocument(req.params.id, req.user, req.params.key, req.body))));
servicePartnersRouter.post('/:id/checks/:key', manage, check(z.object({ revision, action: z.enum(['verify', 'reject']), note: text(1000).optional() }).strict()), wrap(async (req, res) => ok(res, await svc.reviewCheck(req.params.id, req.user, req.params.key, req.body))));
servicePartnersRouter.post('/:id/skills', manage, check(z.object({ revision, categoryDecisions: z.array(z.object({ category: oid, approved: z.boolean(), reason: z.string().trim().min(2, 'Give a reason for each category').max(500) }).strict()).min(1) }).strict()), wrap(async (req, res) => ok(res, await svc.reviewSkills(req.params.id, req.user, req.body))));
servicePartnersRouter.post('/:id/interview', manage, check(z.object({ revision, interviewAt: z.coerce.date().optional(), notes: text(4000).optional() }).strict().refine(v => v.interviewAt || v.notes, 'Enter an interview time or notes')), wrap(async (req, res) => ok(res, await svc.recordInterview(req.params.id, req.user, req.body))));
servicePartnersRouter.post('/:id/decision', manage, check(z.object({ revision, action: z.enum(['request_correction', 'recommend', 'approve', 'reject']), reason, approvedCategories: z.array(oid).optional() }).strict()), wrap(async (req, res) => ok(res, await svc.decideApplication(req.params.id, req.user, req.body))));
