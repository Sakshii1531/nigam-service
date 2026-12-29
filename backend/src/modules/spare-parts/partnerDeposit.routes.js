import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import { DEPOSIT_METHODS } from './partnerSecurityDeposit.model.js';
import * as service from './partnerDeposit.service.js';

const providerIdParam = z.object({ providerId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid partner id') });
const requestIdParam = z.object({ requestId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid request id') });

const safeProofUrl = z
  .string()
  .trim()
  .min(1, 'Upload payment screenshot')
  .max(1000)
  .refine(
    (v) => /^(https?:\/\/|\/uploads\/)/i.test(v),
    'Proof image must be an uploaded file or http(s) URL',
  );

const initiateOnlineSchema = z.object({
  amount: z.coerce.number().positive('Enter a valid deposit amount'),
  partnerNote: z.string().trim().max(300).optional(),
});

const verifyOnlineSchema = z.object({
  razorpayPaymentId: z.string().trim().min(1, 'Missing payment id'),
  razorpaySignature: z.string().trim().min(1, 'Missing payment signature'),
});

const submitProofSchema = z.object({
  amount: z.coerce.number().positive('Enter a valid deposit amount'),
  paymentMethod: z.enum(['UPI', 'Bank Transfer']),
  paymentReference: z.string().trim().min(6, 'Enter UTR / Reference (min 6 characters)').max(120),
  proofImageUrl: safeProofUrl,
  partnerNote: z.string().trim().max(300).optional(),
});

const approveRequestSchema = z.object({
  approvedStockLimit: z.coerce.number().min(0).optional(),
  notes: z.string().trim().max(300).optional(),
});

const rejectRequestSchema = z.object({
  rejectionReason: z.string().trim().min(3, 'Enter a rejection reason').max(300),
});

const paymentInfoSchema = z.object({
  upiId: z.string().trim().max(120).optional(),
  accountName: z.string().trim().max(120).optional(),
  bankName: z.string().trim().max(120).optional(),
  accountNumber: z.string().trim().max(60).optional(),
  ifscCode: z.string().trim().max(20).optional(),
  minAmount: z.coerce.number().min(1).optional(),
  maxAmount: z.coerce.number().min(1).optional(),
  presets: z.array(z.coerce.number().positive()).max(10).optional(),
});

const recordDepositSchema = z.object({
  amount: z.coerce.number().min(0),
  mode: z.enum(['add', 'set']).optional(),
  approvedStockLimit: z.coerce.number().min(0).optional(),
  paymentMethod: z.enum(DEPOSIT_METHODS).optional(),
  paymentReference: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
  reason: z.string().trim().max(300).optional(),
  verify: z.boolean().optional(),
});

const updateLimitSchema = z.object({
  approvedStockLimit: z.coerce.number().min(0),
  reason: z.string().trim().min(3, 'Enter a reason').max(300),
});

const adjustDepositSchema = z.object({
  action: z.enum(['LOSS_DEDUCTION', 'DAMAGE_DEDUCTION', 'EXIT_SETTLEMENT', 'REFUND', 'FREEZE', 'UNFREEZE']),
  amount: z.coerce.number().min(0).optional(),
  reason: z.string().trim().min(3, 'Enter a reason').max(300),
  reference: z.string().trim().max(120).optional(),
});

const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    next(err);
  }
};

export const adminPartnerDepositRouter = Router();
adminPartnerDepositRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess('inv_deposits'));

adminPartnerDepositRouter.get('/payment-info', wrap(async (_req, res) => {
  ok(res, await service.getDepositPaymentInfo());
}));

adminPartnerDepositRouter.put('/payment-info', validate(paymentInfoSchema), wrap(async (req, res) => {
  ok(res, await service.updateDepositPaymentInfo(req.body, req.user.id));
}));

adminPartnerDepositRouter.get('/requests', wrap(async (req, res) => {
  const { items, meta } = await service.listDepositRequests(req.query);
  ok(res, items, meta);
}));

adminPartnerDepositRouter.post('/requests/:requestId/approve', validate(requestIdParam, 'params'), validate(approveRequestSchema), wrap(async (req, res) => {
  ok(res, await service.approveDepositRequest(req.params.requestId, req.body, req.user.id));
}));

adminPartnerDepositRouter.post('/requests/:requestId/reject', validate(requestIdParam, 'params'), validate(rejectRequestSchema), wrap(async (req, res) => {
  ok(res, await service.rejectDepositRequest(req.params.requestId, req.body, req.user.id));
}));

adminPartnerDepositRouter.get('/', wrap(async (req, res) => {
  const { items, meta } = await service.listDepositAccounts(req.query);
  ok(res, items, meta);
}));

adminPartnerDepositRouter.get('/:providerId', validate(providerIdParam, 'params'), wrap(async (req, res) => {
  ok(res, await service.getPartnerDepositView(req.params.providerId));
}));

adminPartnerDepositRouter.post('/:providerId/deposit', validate(providerIdParam, 'params'), validate(recordDepositSchema), wrap(async (req, res) => {
  ok(res, await service.recordOrVerifyDeposit(req.params.providerId, req.body, req.user.id));
}));

adminPartnerDepositRouter.patch('/:providerId/limit', validate(providerIdParam, 'params'), validate(updateLimitSchema), wrap(async (req, res) => {
  ok(res, await service.updateStockLimit(req.params.providerId, req.body, req.user.id));
}));

adminPartnerDepositRouter.post('/:providerId/adjust', validate(providerIdParam, 'params'), validate(adjustDepositSchema), wrap(async (req, res) => {
  ok(res, await service.adjustOrSettleDeposit(req.params.providerId, req.body, req.user.id));
}));

export const providerDepositRouter = Router();
providerDepositRouter.get('/', wrap(async (req, res) => {
  ok(res, await service.getPartnerDepositView(req.serviceProvider._id));
}));

providerDepositRouter.post('/initiate-online', validate(initiateOnlineSchema), wrap(async (req, res) => {
  ok(res, await service.initiateOnlineDeposit(req.serviceProvider._id, req.user?.id, req.body));
}));

providerDepositRouter.post('/requests/:requestId/verify-online', validate(requestIdParam, 'params'), validate(verifyOnlineSchema), wrap(async (req, res) => {
  ok(res, await service.verifyOnlineDeposit(req.serviceProvider._id, req.params.requestId, req.body));
}));

providerDepositRouter.post('/submit-proof', validate(submitProofSchema), wrap(async (req, res) => {
  ok(res, await service.submitManualDepositProof(req.serviceProvider._id, req.body));
}));
