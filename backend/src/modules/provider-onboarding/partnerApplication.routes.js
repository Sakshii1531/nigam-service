import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { attachServiceProvider } from '../../middleware/serviceProvider.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../utils/respond.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { upload } from '../shared/fileUpload.js';
import { PARTNER_PAGE_KEYS } from '../super-admin/adminPermissions.js';
import { DOCUMENTS } from './partnerApplication.js';
import * as svc from './partnerApplication.service.js';
import * as police from './policeVerification.service.js';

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
const personName = z.string().trim().min(2, 'Enter your full name').max(120).regex(/^[A-Za-z .'-]+$/, 'Use letters only in your name');
const gender = z.enum(['Male', 'Female', 'Other', 'Prefer not to say'], { message: 'Choose your gender' });
// Joining needs only the mobile number, checked by OTP. A known number signs in.
partnerRegistrationRouter.post('/mobile/otp', ...(isTest ? [] : [otpLimit]), check(z.object({ phone }).strict()), wrap(async (req, res) => ok(res, await svc.sendMobileOtp(req.body))));
partnerRegistrationRouter.post('/mobile/verify', ...(isTest ? [] : [startLimit]), check(z.object({ phone, code }).strict()), wrap(async (req, res) => ok(res, await svc.verifyMobileOtp(req.body))));
// Older app versions sent basic details with the verified mobile; all of it is optional now.
const startSchema = z.object({
  name: personName.optional(),
  fatherName: z.string().trim().max(120).optional().or(z.literal('')),
  dob: pastDate.optional(), gender: gender.optional(),
  phone, phoneProof: z.string().min(10).max(200),
  email: z.string().trim().email('Enter a valid email address').optional().or(z.literal('')),
  cityId: oid.optional(), district: text(100).optional(), state: text(100).optional(), pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code').optional(),
  categories: z.array(z.string().min(1)).max(30).optional().default([]),
  skills: z.array(text(80)).max(40).optional().default([]),
  password: z.string().min(8, 'Use at least 8 characters').max(100).optional(),
}).strict();
partnerRegistrationRouter.post('/start', ...(isTest ? [] : [startLimit]), check(startSchema), wrap(async (req, res) => ok(res, await svc.startApplication(req.body), {}, 201)));
// The old one-page form.
partnerRegistrationRouter.post('/', (_req, _res, next) => next(new ApiError(410, 'Registration has moved. Please update the app and register again.')));

// ── The applicant's own application (signed in) ─────────────────────────────
export const partnerApplicationRouter = Router();
partnerApplicationRouter.use(requireAuth, requireRole('service_provider'), attachServiceProvider);
const address = z.object({ house: text().optional().default(''), street: text().optional().default(''), village: text().optional().default(''), district: required('district'), city: required('city or town'), state: required('state'), pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code'), landmark: text().optional().default('') }).strict();
const stepSchemas = {
  1: z.object({ name: personName, fatherName: z.string().trim().max(120).optional().or(z.literal('')), dob: pastDate, gender }).strict(),
  2: z.object({ currentAddress: address, sameAsCurrent: z.boolean(), permanentAddress: address.optional(), workingAddress: address.optional(), cityId: z.union([oid, z.literal('not-listed'), z.null()]), addressProofType: required('the address proof type', 80) }).strict().refine(v => v.sameAsCurrent || v.permanentAddress, { message: 'Enter your permanent address', path: ['permanentAddress'] }),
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
    productSkills: z.array(text(80)).max(40).default([]), brands: z.array(text(60)).max(40).default([]),
    bank: z.object({ holderName: required('the account holder name', 120), bankName: required('the bank name', 120), ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC, e.g. SBIN0001234'), accountNumber: z.string().trim().regex(/^\d{9,18}$/, 'Enter a valid account number').optional().or(z.literal('')) }).strict(),
    emergencyContact: z.object({ name: required('an emergency contact name', 120), relation: required('the relation', 60), phone }).strict(),
    references: z.array(z.object({ name: required('the reference name', 120), phone, relation: text(60).optional().default('') }).strict()).min(1, 'Add at least one reference').max(3),
  }).strict(),
  5: z.object({ consents: z.object({ agreement: z.boolean(), terms: z.boolean(), privacy: z.boolean(), declaration: z.boolean() }).strict() }).strict(),
};
partnerApplicationRouter.get('/', wrap(async (req, res) => ok(res, await svc.getOwnApplication(req.serviceProvider.id))));
function parseStep(req) {
  const step = Number(req.params.step), schema = stepSchemas[step];
  if (!schema) throw new ApiError(404, 'Unknown step');
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message || 'Validation failed', parsed.error.issues);
  return [step, parsed.data];
}
partnerApplicationRouter.patch('/steps/:step', wrap(async (req, res) => { const [step, body] = parseStep(req); ok(res, await svc.saveStep(req.serviceProvider.id, req.user, step, body)); }));
const docKey = (req, _res, next) => (DOCUMENTS[req.params.key] ? next() : next(new ApiError(404, 'Unknown document')));
partnerApplicationRouter.post('/documents/:key', docKey, upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'front', maxCount: 1 }, { name: 'back', maxCount: 1 }]), wrap(async (req, res) => ok(res, await svc.uploadDocument(req.serviceProvider.id, req.user, req.params.key, req.files))));
partnerApplicationRouter.get('/documents/:key/:side', docKey, wrap(async (req, res) => { res.set('Cache-Control', 'no-store'); ok(res, await svc.ownDocumentLink(req.serviceProvider.id, req.params.key, req.params.side)); }));
// Lives outside NCC's cities: save the address and ask to be told when NCC starts there.
partnerApplicationRouter.post('/city-interest', check(z.object({ currentAddress: address }).strict()), wrap(async (req, res) => ok(res, await svc.waitForCity(req.serviceProvider.id, req.user, req.body))));
partnerApplicationRouter.post('/submit', wrap(async (req, res) => ok(res, await svc.submitApplication(req.serviceProvider.id, req.user))));
const ownContact = z.object({ channel: z.enum(['mobile', 'email']), value: z.string().trim().email().optional() }).strict();
partnerApplicationRouter.post('/contact/send', ...(isTest ? [] : [otpLimit]), check(ownContact), wrap(async (req, res) => ok(res, await svc.sendOwnContactOtp(req.serviceProvider, req.body))));
partnerApplicationRouter.post('/contact/verify', ...(isTest ? [] : [startLimit]), check(ownContact.extend({ code })), wrap(async (req, res) => ok(res, await svc.confirmOwnContact(req.serviceProvider, req.user, req.body))));

// Police verification, every 2 months, once the partner is active.
partnerApplicationRouter.get('/police', wrap(async (req, res) => ok(res, await police.ownPolice(req.serviceProvider.id))));
partnerApplicationRouter.post('/police', upload.single('file'), wrap(async (req, res) => ok(res, await police.uploadPolice(req.serviceProvider, req.file), {}, 201)));
partnerApplicationRouter.get('/police/:submission', check(z.object({ submission: oid }), 'params'), wrap(async (req, res) => { res.set('Cache-Control', 'no-store'); ok(res, await police.ownPoliceFile(req.serviceProvider.id, req.params.submission)); }));

// ── Super Admin / Area Service Manager / Staff ──────────────────────────────
export const servicePartnersRouter = Router();
servicePartnersRouter.use(requireAuth, requireRole('super_admin', 'sub_admin', 'asm', 'onboarding_executive'), (req, res, next) => {
  if (req.user.role === 'asm' && !(req.user.permissions || []).includes('techs:view')) {
    return next(new ApiError(403, 'Missing permission: techs:view'));
  }
  return requireAdminAccess(PARTNER_PAGE_KEYS)(req, res, next);
});
// Onboarding executives help with E-KYC only: no exports, verification or decisions.
const officers = requireRole('super_admin', 'sub_admin', 'asm');
const listQuery = z.object({
  status: z.enum(['all', 'pending', 'active', 'inactive', 'rejected', 'incomplete']).optional(),
  assignee: text(30).optional(), followUp: z.enum(['due']).optional(), police: z.enum(['overdue', 'check', 'soon', 'all']).optional(),
  search: text(100).optional(), name: text(100).optional(), partnerId: text(40).optional(), applicationId: text(40).optional(), mobile: text(15).optional(), email: text(120).optional(),
  city: text(100).optional(), district: text(100).optional(), state: text(100).optional(), pincode: text(6).optional(), category: text(30).optional(), brand: text(30).optional(), asm: text(30).optional(), stage: text(60).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sort: z.enum(['newest', 'oldest', 'name']).optional(), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  format: z.enum(['xlsx', 'csv']).optional(),
}).strict();
servicePartnersRouter.get('/', validate(listQuery, 'query'), wrap(async (req, res) => { const { items, meta } = await svc.listPartners(req.user, req.query); ok(res, items, meta); }));
servicePartnersRouter.get('/summary', wrap(async (req, res) => ok(res, await svc.partnerSummary(req.user))));
servicePartnersRouter.get('/export', officers, validate(listQuery, 'query'), wrap(async (req, res) => {
  const { format = 'xlsx', ...filters } = req.query;
  const file = await svc.exportPartners(req.user, filters, format);
  res.set({ 'Content-Type': file.contentType, 'Content-Disposition': `attachment; filename="${file.filename}"`, 'Cache-Control': 'no-store', 'X-Record-Count': String(file.count), 'Access-Control-Expose-Headers': 'Content-Disposition, X-Record-Count' });
  res.send(file.buffer);
}));
servicePartnersRouter.get('/ekyc/assignees', wrap(async (_req, res) => ok(res, await svc.ekycAssignees())));
const helps = (req, res, next) => {
  if (req.user.role === 'asm' && !(req.user.permissions || []).includes('techs:manage')) {
    return next(new ApiError(403, 'Missing permission: techs:manage'));
  }
  return requireAdminAccess(PARTNER_PAGE_KEYS, { action: 'manage' })(req, res, next);
};
servicePartnersRouter.post('/ekyc/request', helps, check(z.object({ ids: z.array(oid).min(1).max(500), message: text(500).optional() }).strict()), wrap(async (req, res) => ok(res, await svc.requestEkyc(req.body.ids, req.user, req.body.message))));
servicePartnersRouter.post('/police/remind', officers, helps, check(z.object({ ids: z.array(oid).min(1).max(500), message: text(500).optional() }).strict()), wrap(async (req, res) => ok(res, await police.remindPolice(req.body.ids, req.user, req.body.message))));
servicePartnersRouter.use('/:id', validate(z.object({ id: oid }).passthrough(), 'params'));
servicePartnersRouter.post('/:id/ekyc/request', helps, check(z.object({ message: text(500).optional() }).strict()), wrap(async (req, res) => { await svc.requestEkyc([req.params.id], req.user, req.body.message); ok(res, await svc.adminProfile(req.params.id, req.user)); }));
servicePartnersRouter.post('/:id/ekyc/assign', helps, check(z.object({ userId: oid.nullable() }).strict()), wrap(async (req, res) => ok(res, await svc.assignEkyc(req.params.id, req.user, req.body.userId))));
servicePartnersRouter.post('/:id/ekyc/follow-ups', helps, check(z.object({ outcome: z.enum(svc.FOLLOW_UP_OUTCOMES, { message: 'Choose what happened' }), note: text(1000).optional(), nextAt: z.coerce.date().optional().nullable() }).strict()), wrap(async (req, res) => ok(res, await svc.addFollowUp(req.params.id, req.user, req.body))));
// Assisted E-KYC: the same steps the partner sees, filled in by staff.
servicePartnersRouter.get('/:id/ekyc', wrap(async (req, res) => ok(res, await svc.assistedView(req.params.id, req.user))));
servicePartnersRouter.patch('/:id/ekyc/steps/:step', helps, wrap(async (req, res) => { const [step, body] = parseStep(req); ok(res, await svc.assistedSaveStep(req.params.id, req.user, step, body)); }));
servicePartnersRouter.post('/:id/ekyc/documents/:key', helps, docKey, upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'front', maxCount: 1 }, { name: 'back', maxCount: 1 }]), wrap(async (req, res) => ok(res, await svc.assistedUpload(req.params.id, req.user, req.params.key, req.files))));
servicePartnersRouter.get('/:id/ekyc/documents/:key/:side', docKey, wrap(async (req, res) => { res.set('Cache-Control', 'no-store'); ok(res, await svc.assistedDocumentLink(req.params.id, req.user, req.params.key, req.params.side)); }));
servicePartnersRouter.post('/:id/ekyc/submit', helps, wrap(async (req, res) => ok(res, await svc.assistedSubmit(req.params.id, req.user))));
servicePartnersRouter.post('/:id/ekyc/contact/send', helps, check(ownContact), wrap(async (req, res) => ok(res, await svc.assistedContactSend(req.params.id, req.user, req.body))));
servicePartnersRouter.post('/:id/ekyc/contact/verify', helps, check(ownContact.extend({ code })), wrap(async (req, res) => ok(res, await svc.assistedContactVerify(req.params.id, req.user, req.body))));
servicePartnersRouter.get('/:id', wrap(async (req, res) => ok(res, await svc.adminProfile(req.params.id, req.user))));
servicePartnersRouter.get('/:id/documents/:key/:side', docKey, wrap(async (req, res) => { res.set('Cache-Control', 'no-store'); ok(res, await svc.adminDocumentLink(req.params.id, req.user, req.params.key, req.params.side)); }));
const manage = [officers, helps];
const revision = z.number().int().min(0).optional();
const reason = z.string().trim().min(3, 'Write a short reason').max(2000);
servicePartnersRouter.post('/:id/documents/:key', manage, docKey, check(z.object({
  revision, action: z.enum(['under_review', 'verify', 'reject', 'reupload', 'not_applicable', 'remark']),
  remarks: text(2000).optional(), partnerMessage: text(1000).optional(),
  authenticity: z.enum(['Genuine', 'Suspicious', 'Not checked']).optional(), source: text(200).optional(),
  details: z.object({ holderName: text(120).optional(), dob: z.coerce.date().optional().nullable(), vehicleClass: text(60).optional(), issueDate: z.coerce.date().optional().nullable(), expiryDate: z.coerce.date().optional().nullable(), issuingAuthority: text(120).optional(), proofType: text(80).optional() }).strict().optional(),
}).strict()), wrap(async (req, res) => ok(res, await svc.reviewDocument(req.params.id, req.user, req.params.key, req.body))));
const submission = check(z.object({ id: oid, submission: oid }), 'params');
servicePartnersRouter.get('/:id/police/:submission', officers, submission, wrap(async (req, res) => { res.set('Cache-Control', 'no-store'); ok(res, await police.adminPoliceFile(req.params.id, req.user, req.params.submission)); }));
servicePartnersRouter.post('/:id/police/:submission', manage, submission, check(z.object({ action: z.enum(['accept', 'reupload']), message: text(1000).optional() }).strict()), wrap(async (req, res) => { await police.reviewPolice(req.params.id, req.user, req.params.submission, req.body); ok(res, await svc.adminProfile(req.params.id, req.user)); }));
servicePartnersRouter.post('/:id/checks/:key', manage, check(z.object({ revision, action: z.enum(['verify', 'reject']), note: text(1000).optional() }).strict()), wrap(async (req, res) => ok(res, await svc.reviewCheck(req.params.id, req.user, req.params.key, req.body))));
servicePartnersRouter.post('/:id/skills', manage, check(z.object({ revision, categoryDecisions: z.array(z.object({ category: oid, approved: z.boolean(), reason: z.string().trim().min(2, 'Give a reason for each category').max(500) }).strict()).min(1) }).strict()), wrap(async (req, res) => ok(res, await svc.reviewSkills(req.params.id, req.user, req.body))));
servicePartnersRouter.post('/:id/categories', requireRole('super_admin', 'sub_admin'), requireAdminAccess(PARTNER_PAGE_KEYS, { action: 'manage' }), check(z.object({ revision, categories: z.array(oid).min(1, 'Keep at least one service category').max(50), note: text(500).optional() }).strict()), wrap(async (req, res) => ok(res, await svc.setCategories(req.params.id, req.user, req.body))));
servicePartnersRouter.post('/:id/interview', manage, check(z.object({ revision, interviewAt: z.coerce.date().optional(), notes: text(4000).optional() }).strict().refine(v => v.interviewAt || v.notes, 'Enter an interview time or notes')), wrap(async (req, res) => ok(res, await svc.recordInterview(req.params.id, req.user, req.body))));
servicePartnersRouter.post('/:id/decision', manage, check(z.object({ revision, action: z.enum(['request_correction', 'recommend', 'approve', 'reject']), reason, approvedCategories: z.array(oid).optional() }).strict()), wrap(async (req, res) => ok(res, await svc.decideApplication(req.params.id, req.user, req.body))));

// ── Onboarding executive accounts (Super Admin) ─────────────────────────────
export const onboardingExecutivesRouter = Router();
onboardingExecutivesRouter.use(requireAuth, requireRole('super_admin', 'sub_admin'), requireAdminAccess('sp_onboarding'));
onboardingExecutivesRouter.get('/', wrap(async (_req, res) => ok(res, await svc.listExecutives())));
onboardingExecutivesRouter.post('/', check(z.object({ name: z.string().trim().min(2, 'Enter a name').max(120), email: z.string().trim().email('Enter a valid email'), phone: phone.optional().or(z.literal('')), password: z.string().min(8, 'Use at least 8 characters').max(100) }).strict()), wrap(async (req, res) => ok(res, await svc.createExecutive(req.user, { ...req.body, phone: req.body.phone || undefined }), {}, 201)));
onboardingExecutivesRouter.patch('/:id', validate(z.object({ id: oid }), 'params'), check(z.object({ status: z.enum(['Active', 'Suspended']) }).strict()), wrap(async (req, res) => ok(res, await svc.setExecutiveStatus(req.user, req.params.id, req.body.status))));
