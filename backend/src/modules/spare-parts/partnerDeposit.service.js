import mongoose from 'mongoose';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { ServiceProviderInventoryItem } from '../service-provider/serviceProviderInventoryItem.model.js';
import { SparePartCatalog } from '../super-admin/sparePartCatalog.model.js';
import { PartnerSecurityDeposit, DEPOSIT_PRESETS } from './partnerSecurityDeposit.model.js';
import { PartnerDepositLedger } from './partnerDepositLedger.model.js';
import { PartnerDepositRequest } from './partnerDepositRequest.model.js';
import { Payment } from '../payments-wallet/payment.model.js';
import {
  createRazorpayOrder,
  verifyRazorpaySignature,
  verifyCapturedPayment,
  paymentMethodFromGateway,
  isRazorpayConfigured,
} from '../payments-wallet/paymentGateway.js';
import { PlatformSettings } from '../super-admin/platformSettings.model.js';
import { env } from '../../config/env.js';
import { sendAdHocPush } from '../notifications/notification.service.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { logAudit } from '../shared/auditLog.js';

export const MIN_SELF_SERVICE_DEPOSIT = 500;
export const MAX_SELF_SERVICE_DEPOSIT = 500000;

export async function getDepositPaymentInfo() {
  const settings = await PlatformSettings.findOne().select('depositPaymentInfo').lean().catch(() => null);
  const info = settings?.depositPaymentInfo || {};
  const minAmount = Math.max(1, round2(info.minDepositAmount ?? MIN_SELF_SERVICE_DEPOSIT));
  const rawMax = round2(info.maxDepositAmount ?? MAX_SELF_SERVICE_DEPOSIT);
  const maxAmount = Math.max(minAmount, rawMax);
  const rawPresets = Array.isArray(info.depositPresets) && info.depositPresets.length > 0
    ? info.depositPresets
    : DEPOSIT_PRESETS;
  const presets = [...new Set(rawPresets.map((n) => round2(Number(n))).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);

  return {
    upiId: info.upiId || process.env.NCC_DEPOSIT_UPI_ID || '',
    accountName: info.accountName || process.env.NCC_DEPOSIT_ACCOUNT_NAME || 'Nigam Care Company',
    bankName: info.bankName || process.env.NCC_DEPOSIT_BANK_NAME || '',
    accountNumber: info.accountNumber || process.env.NCC_DEPOSIT_ACCOUNT_NO || '',
    ifscCode: info.ifscCode || process.env.NCC_DEPOSIT_IFSC || '',
    onlineEnabled: Boolean(isRazorpayConfigured || env.nodeEnv !== 'production'),
    minAmount,
    maxAmount,
    presets: presets.length > 0 ? presets : [...DEPOSIT_PRESETS],
  };
}

export async function updateDepositPaymentInfo(input, actorId) {
  const existing = await getDepositPaymentInfo();
  const minDepositAmount = input.minAmount != null ? round2(Number(input.minAmount)) : existing.minAmount;
  const maxDepositAmount = input.maxAmount != null ? round2(Number(input.maxAmount)) : existing.maxAmount;
  if (!Number.isFinite(minDepositAmount) || minDepositAmount < 1) {
    throw new ApiError(400, 'Minimum deposit amount must be at least ₹1.');
  }
  if (!Number.isFinite(maxDepositAmount) || maxDepositAmount < minDepositAmount) {
    throw new ApiError(400, 'Maximum deposit amount must be greater than or equal to the minimum.');
  }
  let depositPresets = existing.presets;
  if (Array.isArray(input.presets)) {
    const cleaned = [...new Set(input.presets.map((n) => round2(Number(n))).filter((n) => Number.isFinite(n) && n >= minDepositAmount && n <= maxDepositAmount))].sort((a, b) => a - b);
    if (cleaned.length === 0) {
      throw new ApiError(400, `Add at least one preset amount between ₹${minDepositAmount.toLocaleString('en-IN')} and ₹${maxDepositAmount.toLocaleString('en-IN')}.`);
    }
    depositPresets = cleaned;
  }

  const settings = await PlatformSettings.findOneAndUpdate(
    {},
    {
      $set: {
        depositPaymentInfo: {
          upiId: input.upiId !== undefined ? String(input.upiId || '').trim() : existing.upiId,
          accountName: input.accountName !== undefined ? String(input.accountName || '').trim() : existing.accountName,
          bankName: input.bankName !== undefined ? String(input.bankName || '').trim() : existing.bankName,
          accountNumber: input.accountNumber !== undefined ? String(input.accountNumber || '').trim() : existing.accountNumber,
          ifscCode: input.ifscCode !== undefined ? String(input.ifscCode || '').trim().toUpperCase() : existing.ifscCode,
          minDepositAmount,
          maxDepositAmount,
          depositPresets,
        },
      },
    },
    { upsert: true, new: true },
  ).lean();

  await logAudit({
    user: actorId,
    action: `Updated NCC deposit settings (Min ₹${minDepositAmount}, Max ₹${maxDepositAmount}, Presets: ${depositPresets.join(', ')})`,
    type: 'Finance',
    entityType: 'PlatformSettings',
    entityId: settings._id,
  });

  return getDepositPaymentInfo();
}

function shapeDepositRequest(r) {
  return {
    id: String(r._id),
    partner: r.serviceProvider && typeof r.serviceProvider === 'object'
      ? {
          id: String(r.serviceProvider._id),
          name: r.serviceProvider.name,
          humanId: r.serviceProvider.humanId,
          phone: r.serviceProvider.phone,
          city: r.serviceProvider.serviceCityName || '',
        }
      : { id: String(r.serviceProvider) },
    amount: round2(r.amount),
    mode: r.mode,
    paymentMethod: r.paymentMethod,
    paymentReference: r.paymentReference || '',
    proofImageUrl: r.proofImageUrl || '',
    partnerNote: r.partnerNote || '',
    status: r.status,
    rejectionReason: r.rejectionReason || '',
    approvedLimitOverride: r.approvedLimitOverride ?? null,
    reviewedBy: r.reviewedBy && typeof r.reviewedBy === 'object' ? (r.reviewedBy.name || r.reviewedBy.email || '') : '',
    reviewedAt: r.reviewedAt || null,
    createdAt: r.createdAt,
  };
}

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Calculates real-time value of stock currently held by a partner.
 * Valuation rule (client-confirmed): ALWAYS uses Partner Supply Price
 * (never Purchase Cost). Falls back to stored item price if legacy row has no SKU match.
 */
export async function computePartnerStockValue(serviceProviderId) {
  const items = await ServiceProviderInventoryItem.find({
    serviceProvider: serviceProviderId,
    qty: { $gt: 0 },
  }).lean();
  if (!items.length) return { heldUnits: 0, heldValue: 0 };

  const skus = [...new Set(items.map((i) => i.sku).filter(Boolean))];
  const catalogRows = skus.length
    ? await SparePartCatalog.find({ $or: [{ sku: { $in: skus } }, { humanId: { $in: skus } }] })
        .select('sku humanId partnerSupplyPrice')
        .lean()
    : [];
  const supplyBySku = new Map();
  for (const row of catalogRows) {
    if (row.sku) supplyBySku.set(row.sku, Number(row.partnerSupplyPrice || 0));
    if (row.humanId && !supplyBySku.has(row.humanId)) {
      supplyBySku.set(row.humanId, Number(row.partnerSupplyPrice || 0));
    }
  }

  let heldUnits = 0;
  let heldValue = 0;
  for (const item of items) {
    const qty = Math.max(0, Number(item.qty || 0));
    const unitVal =
      Number(item.supplyPrice || 0) ||
      (item.sku ? supplyBySku.get(item.sku) : 0) ||
      Number(item.price || 0);
    heldUnits += qty;
    heldValue += qty * unitVal;
  }
  return { heldUnits, heldValue: round2(heldValue) };
}

function buildCapacityView(depositDoc, stock) {
  const depositAmount = round2(depositDoc?.depositAmount || 0);
  const approvedStockLimit = round2(depositDoc?.approvedStockLimit || 0);
  const status = depositDoc?.status || 'Not Set';
  const heldValue = round2(stock?.heldValue || 0);
  const heldUnits = stock?.heldUnits || 0;
  const canOrder = status === 'Verified' && approvedStockLimit > 0;
  const availableOrderingCapacity = canOrder ? round2(Math.max(0, approvedStockLimit - heldValue)) : 0;

  return {
    depositAmount,
    approvedStockLimit,
    status,
    paymentMethod: depositDoc?.paymentMethod || 'UPI',
    paymentReference: depositDoc?.paymentReference || '',
    verifiedAt: depositDoc?.verifiedAt || null,
    notes: depositDoc?.notes || '',
    heldUnits,
    currentStockValueHeld: heldValue,
    availableOrderingCapacity,
    canOrder,
  };
}

export async function getPartnerDepositView(serviceProviderId) {
  if (!mongoose.isValidObjectId(serviceProviderId)) throw new ApiError(400, 'Invalid partner ID');
  const provider = await ServiceProvider.findById(serviceProviderId).select('name humanId phone serviceCityName status').lean();
  if (!provider) throw new ApiError(404, 'Partner not found');

  const [deposit, stock, ledger, myRequests, paymentInfo] = await Promise.all([
    PartnerSecurityDeposit.findOne({ serviceProvider: provider._id }).lean(),
    computePartnerStockValue(provider._id),
    PartnerDepositLedger.find({ serviceProvider: provider._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .populate('actor', 'name email')
      .lean(),
    PartnerDepositRequest.find({ serviceProvider: provider._id })
      .sort({ createdAt: -1 })
      .limit(10)
      .populate('reviewedBy', 'name email')
      .lean(),
    getDepositPaymentInfo(),
  ]);

  return {
    partner: {
      id: String(provider._id),
      name: provider.name,
      humanId: provider.humanId,
      phone: provider.phone,
      city: provider.serviceCityName || '',
      status: provider.status,
    },
    ...buildCapacityView(deposit, stock),
    ledger: ledger.map((l) => ({
      id: String(l._id),
      type: l.type,
      amount: round2(l.amount),
      balanceAfter: round2(l.balanceAfter),
      limitAfter: round2(l.limitAfter),
      reference: l.reference || '',
      reason: l.reason || '',
      by: l.actor?.name || l.actor?.email || 'System',
      createdAt: l.createdAt,
    })),
    myRequests: myRequests.map(shapeDepositRequest),
    paymentInfo,
  };
}

export async function listDepositAccounts({ page, limit, search, status } = {}) {
  const query = {};
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    query.$or = [{ name: rx }, { humanId: rx }, { phone: rx }, { serviceCityName: rx }];
  }

  if (status) {
    if (status === 'Not Set') {
      const existingIds = await PartnerSecurityDeposit.distinct('serviceProvider');
      query._id = { $nin: existingIds };
    } else {
      const matchingIds = await PartnerSecurityDeposit.find({ status }).distinct('serviceProvider');
      query._id = { $in: matchingIds };
    }
  }

  const { page: pg, limit: lim, skip } = parsePagination({ page, limit: limit || 25 });
  const [providers, total, summaryAgg] = await Promise.all([
    ServiceProvider.find(query)
      .select('name humanId phone serviceCityName status')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(lim)
      .lean(),
    ServiceProvider.countDocuments(query),
    PartnerSecurityDeposit.aggregate([
      {
        $group: {
          _id: null,
          totalDeposits: { $sum: '$depositAmount' },
          totalApprovedLimit: { $sum: '$approvedStockLimit' },
          verifiedCount: { $sum: { $cond: [{ $eq: ['$status', 'Verified'] }, 1, 0] } },
          pendingCount: { $sum: { $cond: [{ $eq: ['$status', 'Pending'] }, 1, 0] } },
          frozenCount: { $sum: { $cond: [{ $eq: ['$status', 'Frozen'] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const providerIds = providers.map((p) => p._id);
  const deposits = await PartnerSecurityDeposit.find({ serviceProvider: { $in: providerIds } }).lean();
  const depositMap = new Map(deposits.map((d) => [String(d.serviceProvider), d]));

  const items = await Promise.all(
    providers.map(async (p) => {
      const stock = await computePartnerStockValue(p._id);
      return {
        partnerId: String(p._id),
        name: p.name,
        humanId: p.humanId,
        phone: p.phone,
        city: p.serviceCityName || '',
        partnerStatus: p.status,
        ...buildCapacityView(depositMap.get(String(p._id)), stock),
      };
    }),
  );

  const summary = summaryAgg[0] || {
    totalDeposits: 0,
    totalApprovedLimit: 0,
    verifiedCount: 0,
    pendingCount: 0,
    frozenCount: 0,
  };
  delete summary._id;

  return { items, meta: { ...paginationMeta({ page: pg, limit: lim, total }), summary } };
}

async function getOrCreateDeposit(serviceProviderId) {
  return PartnerSecurityDeposit.findOneAndUpdate(
    { serviceProvider: serviceProviderId },
    { $setOnInsert: { serviceProvider: serviceProviderId } },
    { upsert: true, new: true },
  );
}

export async function recordOrVerifyDeposit(serviceProviderId, input, actorId) {
  const provider = await ServiceProvider.findById(serviceProviderId).select('_id humanId name');
  if (!provider) throw new ApiError(404, 'Partner not found');

  const doc = await getOrCreateDeposit(provider._id);
  const addAmount = round2(input.amount || 0);
  if (addAmount < 0) throw new ApiError(400, 'Deposit amount cannot be negative');

  const mode = input.mode === 'set' ? 'set' : 'add';
  doc.depositAmount = mode === 'set' ? addAmount : round2(doc.depositAmount + addAmount);
  if (input.approvedStockLimit != null) {
    doc.approvedStockLimit = round2(input.approvedStockLimit);
  } else {
    doc.approvedStockLimit = doc.depositAmount;
  }
  doc.paymentMethod = input.paymentMethod || doc.paymentMethod;
  if (input.paymentReference !== undefined) doc.paymentReference = input.paymentReference;
  if (input.notes !== undefined) doc.notes = input.notes;

  const verifyNow = input.verify !== false;
  if (verifyNow) {
    doc.status = 'Verified';
    doc.verifiedBy = actorId || null;
    doc.verifiedAt = new Date();
  } else if (doc.status === 'Refunded') {
    doc.status = 'Pending';
  }
  await doc.save();

  await PartnerDepositLedger.create({
    serviceProvider: provider._id,
    deposit: doc._id,
    type: verifyNow ? 'DEPOSIT_VERIFIED' : 'DEPOSIT_RECEIVED',
    amount: addAmount,
    balanceAfter: doc.depositAmount,
    limitAfter: doc.approvedStockLimit,
    reference: input.paymentReference || '',
    reason: input.reason || (verifyNow ? 'Security deposit verified' : 'Security deposit recorded'),
    actor: actorId || null,
  });

  await logAudit({
    user: actorId,
    action: `Spare Parts Deposit: ${verifyNow ? 'verified' : 'recorded'} ₹${addAmount} for ${provider.humanId}`,
    type: 'Finance',
    entityType: 'PartnerSecurityDeposit',
    entityId: doc._id,
  });

  return getPartnerDepositView(provider._id);
}

export async function updateStockLimit(serviceProviderId, { approvedStockLimit, reason }, actorId) {
  const provider = await ServiceProvider.findById(serviceProviderId).select('_id humanId');
  if (!provider) throw new ApiError(404, 'Partner not found');

  const doc = await getOrCreateDeposit(provider._id);
  doc.approvedStockLimit = round2(Math.max(0, Number(approvedStockLimit || 0)));
  await doc.save();

  await PartnerDepositLedger.create({
    serviceProvider: provider._id,
    deposit: doc._id,
    type: 'LIMIT_UPDATED',
    amount: 0,
    balanceAfter: doc.depositAmount,
    limitAfter: doc.approvedStockLimit,
    reason: reason || 'Approved stock limit updated by Super Admin',
    actor: actorId || null,
  });

  await logAudit({
    user: actorId,
    action: `Spare Parts Stock Limit: set to ₹${doc.approvedStockLimit} for ${provider.humanId}`,
    type: 'Finance',
    entityType: 'PartnerSecurityDeposit',
    entityId: doc._id,
  });

  return getPartnerDepositView(provider._id);
}

export async function adjustOrSettleDeposit(serviceProviderId, { action, amount = 0, reason, reference = '' }, actorId) {
  const provider = await ServiceProvider.findById(serviceProviderId).select('_id humanId');
  if (!provider) throw new ApiError(404, 'Partner not found');

  const doc = await getOrCreateDeposit(provider._id);
  let delta = 0;

  if (action === 'FREEZE') {
    doc.status = 'Frozen';
  } else if (action === 'UNFREEZE') {
    doc.status = doc.verifiedAt ? 'Verified' : 'Pending';
  } else if (['LOSS_DEDUCTION', 'DAMAGE_DEDUCTION', 'EXIT_SETTLEMENT', 'REFUND'].includes(action)) {
    const deduct = round2(Math.max(0, Number(amount || 0)));
    if (deduct <= 0) throw new ApiError(400, 'Amount must be greater than 0');
    if (deduct > doc.depositAmount) throw new ApiError(400, `Amount exceeds current refundable deposit (₹${doc.depositAmount})`);
    doc.depositAmount = round2(doc.depositAmount - deduct);
    delta = -deduct;
    if (action === 'REFUND' || action === 'EXIT_SETTLEMENT') {
      if (doc.depositAmount === 0) {
        doc.status = 'Refunded';
        doc.approvedStockLimit = 0;
      }
    } else if (doc.approvedStockLimit > doc.depositAmount) {
      doc.approvedStockLimit = doc.depositAmount;
    }
  } else {
    throw new ApiError(400, 'Unsupported deposit action');
  }

  await doc.save();

  await PartnerDepositLedger.create({
    serviceProvider: provider._id,
    deposit: doc._id,
    type: action,
    amount: delta,
    balanceAfter: doc.depositAmount,
    limitAfter: doc.approvedStockLimit,
    reference,
    reason,
    actor: actorId || null,
  });

  await logAudit({
    user: actorId,
    action: `Spare Parts Deposit (${action}): ₹${Math.abs(delta)} for ${provider.humanId}`,
    type: 'Finance',
    entityType: 'PartnerSecurityDeposit',
    entityId: doc._id,
  });

  return getPartnerDepositView(provider._id);
}

/* ── Self-Service Flow A: Online Razorpay Deposit ─────────────────────────── */

export async function initiateOnlineDeposit(serviceProviderId, userId, { amount, partnerNote = '' }) {
  const provider = await ServiceProvider.findById(serviceProviderId).select('_id humanId name phone user');
  if (!provider) throw new ApiError(404, 'Partner not found');
  const { minAmount, maxAmount } = await getDepositPaymentInfo();
  const amt = round2(Number(amount || 0));
  if (!Number.isFinite(amt) || amt < minAmount) {
    throw new ApiError(400, `Minimum deposit amount is ₹${minAmount.toLocaleString('en-IN')}`);
  }
  if (amt > maxAmount) {
    throw new ApiError(400, `Maximum single online deposit is ₹${maxAmount.toLocaleString('en-IN')}`);
  }

  const request = await PartnerDepositRequest.create({
    serviceProvider: provider._id,
    amount: amt,
    mode: 'razorpay',
    paymentMethod: 'Razorpay',
    partnerNote: String(partnerNote || '').trim(),
    status: 'Pending',
  });

  const payment = await Payment.create({
    user: userId || provider.user,
    targetType: 'partner_security_deposit',
    targetId: request._id,
    amount: amt,
    method: 'UPI',
    status: 'Pending',
  });

  const order = await createRazorpayOrder({
    amount: amt,
    receipt: `dep_${String(request._id).slice(-12)}`,
    notes: {
      partnerDepositRequestId: String(request._id),
      partnerId: provider.humanId || String(provider._id),
    },
  });

  payment.gatewayRef = order.id;
  await payment.save();

  request.payment = payment._id;
  await request.save();

  return {
    requestId: String(request._id),
    amount: amt,
    razorpay: {
      orderId: order.id,
      amount: order.amount,
      currency: order.currency || 'INR',
      keyId: env.razorpay.keyId || 'rzp_test_dev_stub',
    },
  };
}

/**
 * Idempotent settlement for Flow A (called by BOTH browser verify-online and
 * Razorpay webhook / periodic reconciliation). Atomic status flip ensures the
 * refundable deposit is never double-credited.
 */
export async function settlePartnerDepositPayment(payment, razorpayPaymentId, { method } = {}) {
  const claimed = await PartnerDepositRequest.findOneAndUpdate(
    { _id: payment.targetId, status: 'Pending' },
    {
      $set: {
        status: 'Approved',
        paymentReference: razorpayPaymentId || payment.gatewayRef || '',
        reviewedAt: new Date(),
      },
    },
    { new: true },
  );

  // Mark Payment document Success either way if still Pending
  if (payment.status !== 'Success') {
    payment.status = 'Success';
    payment.razorpayPaymentId = razorpayPaymentId || payment.razorpayPaymentId;
    if (method) payment.method = method;
    await payment.save();
  }

  if (!claimed) {
    // Already settled by another caller (webhook vs browser race) — return current view safely
    const existingReq = await PartnerDepositRequest.findById(payment.targetId).select('serviceProvider').lean();
    if (!existingReq) throw new ApiError(404, 'Deposit request not found');
    return getPartnerDepositView(existingReq.serviceProvider);
  }

  const provider = await ServiceProvider.findById(claimed.serviceProvider).select('_id humanId name user');
  const doc = await getOrCreateDeposit(claimed.serviceProvider);
  const amt = round2(claimed.amount);

  doc.depositAmount = round2(doc.depositAmount + amt);
  doc.approvedStockLimit = round2(doc.approvedStockLimit + amt);
  doc.paymentMethod = 'Razorpay';
  doc.paymentReference = razorpayPaymentId || doc.paymentReference;
  // Never auto-unfreeze an account explicitly frozen by Super Admin
  if (doc.status !== 'Frozen') {
    doc.status = 'Verified';
    doc.verifiedAt = doc.verifiedAt || new Date();
  }
  await doc.save();

  await PartnerDepositLedger.create({
    serviceProvider: claimed.serviceProvider,
    deposit: doc._id,
    type: 'DEPOSIT_VERIFIED',
    amount: amt,
    balanceAfter: doc.depositAmount,
    limitAfter: doc.approvedStockLimit,
    reference: razorpayPaymentId || '',
    reason: 'Online security deposit verified via Razorpay',
    actor: null,
  });

  await logAudit({
    user: null,
    action: `Spare Parts Deposit (Razorpay): verified ₹${amt} for ${provider?.humanId || claimed.serviceProvider}`,
    type: 'Finance',
    entityType: 'PartnerSecurityDeposit',
    entityId: doc._id,
  });

  if (provider?.user) {
    await sendAdHocPush({
      recipientId: provider.user,
      title: 'Security Deposit Verified',
      body: `₹${amt.toLocaleString('en-IN')} received online. Your spare-part stock limit is now ₹${doc.approvedStockLimit.toLocaleString('en-IN')}.`,
      type: 'provider',
      cta: { label: 'View Inventory', link: '/service-provider/inventory' },
    }).catch(() => {});
  }

  return getPartnerDepositView(claimed.serviceProvider);
}

export async function verifyOnlineDeposit(serviceProviderId, requestId, { razorpayPaymentId, razorpaySignature }) {
  const request = await PartnerDepositRequest.findOne({
    _id: requestId,
    serviceProvider: serviceProviderId,
    mode: 'razorpay',
  });
  if (!request) throw new ApiError(404, 'Deposit payment request not found');
  if (request.status === 'Approved') return getPartnerDepositView(serviceProviderId);

  const payment = request.payment ? await Payment.findById(request.payment) : null;
  if (!payment || !payment.gatewayRef) {
    throw new ApiError(400, 'No payment order found for this deposit request');
  }

  const validSig = verifyRazorpaySignature({
    orderId: payment.gatewayRef,
    paymentId: razorpayPaymentId,
    signature: razorpaySignature,
  });
  if (!validSig) throw new ApiError(400, 'Invalid payment signature. Please contact NCC support if money was deducted.');

  const capture = await verifyCapturedPayment({
    orderId: payment.gatewayRef,
    paymentId: razorpayPaymentId,
    amount: payment.amount,
  });

  return settlePartnerDepositPayment(payment, razorpayPaymentId, {
    method: paymentMethodFromGateway(capture?.method),
  });
}

/* ── Self-Service Flow B: Manual UPI / Bank Transfer Proof ────────────────── */

export async function submitManualDepositProof(serviceProviderId, { amount, paymentMethod, paymentReference, proofImageUrl, partnerNote = '' }) {
  const provider = await ServiceProvider.findById(serviceProviderId).select('_id humanId name');
  if (!provider) throw new ApiError(404, 'Partner not found');

  const { minAmount, maxAmount } = await getDepositPaymentInfo();
  const amt = round2(Number(amount || 0));
  if (!Number.isFinite(amt) || amt < minAmount) {
    throw new ApiError(400, `Minimum deposit amount is ₹${minAmount.toLocaleString('en-IN')}`);
  }
  if (amt > maxAmount) {
    throw new ApiError(400, `Maximum single deposit submission is ₹${maxAmount.toLocaleString('en-IN')}`);
  }
  const ref = String(paymentReference || '').trim();
  if (ref.length < 6) throw new ApiError(400, 'Enter a valid UTR / transaction reference (at least 6 characters).');

  const duplicate = await PartnerDepositRequest.findOne({
    serviceProvider: provider._id,
    paymentReference: ref,
    status: { $in: ['Pending', 'Approved'] },
  }).lean();
  if (duplicate) {
    throw new ApiError(409, `Reference "${ref}" has already been submitted (${duplicate.status}).`);
  }

  const created = await PartnerDepositRequest.create({
    serviceProvider: provider._id,
    amount: amt,
    mode: 'manual_proof',
    paymentMethod,
    paymentReference: ref,
    proofImageUrl: String(proofImageUrl || '').trim(),
    partnerNote: String(partnerNote || '').trim(),
    status: 'Pending',
  });

  await logAudit({
    user: null,
    action: `Spare Parts Deposit Proof submitted: ₹${amt} (${paymentMethod}, Ref: ${ref}) by ${provider.humanId}`,
    type: 'Finance',
    entityType: 'PartnerDepositRequest',
    entityId: created._id,
  });

  return getPartnerDepositView(provider._id);
}

/* ── Super Admin Approval Queue for Deposit Requests ──────────────────────── */

export async function listDepositRequests({ page, limit, status = 'Pending', mode = '', search = '' } = {}) {
  const query = {};
  if (status && status !== 'All') query.status = status;
  if (mode) {
    query.mode = mode;
  } else if (status === 'Pending') {
    // By default, Pending Approvals shows actionable manual proofs only —
    // unpaid/abandoned Razorpay initiations settle automatically via gateway/webhook.
    query.mode = 'manual_proof';
  }

  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    const matchingProviders = await ServiceProvider.find({
      $or: [{ name: rx }, { humanId: rx }, { phone: rx }, { serviceCityName: rx }],
    }).distinct('_id');
    query.$or = [
      { paymentReference: rx },
      { serviceProvider: { $in: matchingProviders } },
    ];
  }

  const { page: pg, limit: lim, skip } = parsePagination({ page, limit: limit || 25 });
  const [rows, total, pendingCount] = await Promise.all([
    PartnerDepositRequest.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(lim)
      .populate('serviceProvider', 'name humanId phone serviceCityName')
      .populate('reviewedBy', 'name email')
      .lean(),
    PartnerDepositRequest.countDocuments(query),
    PartnerDepositRequest.countDocuments({ status: 'Pending', mode: 'manual_proof' }),
  ]);

  return {
    items: rows.map(shapeDepositRequest),
    meta: { ...paginationMeta({ page: pg, limit: lim, total }), pendingCount },
  };
}

export async function approveDepositRequest(requestId, { approvedStockLimit, notes = '' } = {}, actorId) {
  const claimed = await PartnerDepositRequest.findOneAndUpdate(
    { _id: requestId, status: 'Pending' },
    {
      $set: {
        status: 'Approved',
        reviewedBy: actorId || null,
        reviewedAt: new Date(),
        ...(approvedStockLimit != null ? { approvedLimitOverride: round2(Number(approvedStockLimit)) } : {}),
      },
    },
    { new: true },
  );
  if (!claimed) {
    const exists = await PartnerDepositRequest.findById(requestId).select('status').lean();
    if (!exists) throw new ApiError(404, 'Deposit request not found');
    throw new ApiError(409, `Deposit request is already ${exists.status}`);
  }

  const provider = await ServiceProvider.findById(claimed.serviceProvider).select('_id humanId name user');
  const doc = await getOrCreateDeposit(claimed.serviceProvider);
  const amt = round2(claimed.amount);

  doc.depositAmount = round2(doc.depositAmount + amt);
  doc.approvedStockLimit = approvedStockLimit != null
    ? round2(Math.max(0, Number(approvedStockLimit)))
    : round2(doc.approvedStockLimit + amt);
  doc.paymentMethod = claimed.paymentMethod;
  doc.paymentReference = claimed.paymentReference || doc.paymentReference;
  if (notes) doc.notes = notes;
  if (doc.status !== 'Frozen') {
    doc.status = 'Verified';
    doc.verifiedBy = actorId || null;
    doc.verifiedAt = doc.verifiedAt || new Date();
  }
  await doc.save();

  await PartnerDepositLedger.create({
    serviceProvider: claimed.serviceProvider,
    deposit: doc._id,
    type: 'DEPOSIT_VERIFIED',
    amount: amt,
    balanceAfter: doc.depositAmount,
    limitAfter: doc.approvedStockLimit,
    reference: claimed.paymentReference || '',
    reason: notes || `Approved ${claimed.paymentMethod} deposit proof`,
    actor: actorId || null,
  });

  await logAudit({
    user: actorId,
    action: `Spare Parts Deposit Proof approved: ₹${amt} for ${provider?.humanId || claimed.serviceProvider}`,
    type: 'Finance',
    entityType: 'PartnerSecurityDeposit',
    entityId: doc._id,
  });

  if (provider?.user) {
    await sendAdHocPush({
      recipientId: provider.user,
      title: 'Security Deposit Approved',
      body: `Your ₹${amt.toLocaleString('en-IN')} deposit (${claimed.paymentReference || claimed.paymentMethod}) has been approved. Stock limit: ₹${doc.approvedStockLimit.toLocaleString('en-IN')}.`,
      type: 'provider',
      cta: { label: 'View Inventory', link: '/service-provider/inventory' },
    }).catch(() => {});
  }

  return shapeDepositRequest(
    await PartnerDepositRequest.findById(claimed._id)
      .populate('serviceProvider', 'name humanId phone serviceCityName')
      .populate('reviewedBy', 'name email')
      .lean(),
  );
}

export async function rejectDepositRequest(requestId, { rejectionReason }, actorId) {
  const claimed = await PartnerDepositRequest.findOneAndUpdate(
    { _id: requestId, status: 'Pending' },
    {
      $set: {
        status: 'Rejected',
        rejectionReason: String(rejectionReason || '').trim(),
        reviewedBy: actorId || null,
        reviewedAt: new Date(),
      },
    },
    { new: true },
  );
  if (!claimed) {
    const exists = await PartnerDepositRequest.findById(requestId).select('status').lean();
    if (!exists) throw new ApiError(404, 'Deposit request not found');
    throw new ApiError(409, `Deposit request is already ${exists.status}`);
  }

  const provider = await ServiceProvider.findById(claimed.serviceProvider).select('_id humanId name user');
  const doc = await getOrCreateDeposit(claimed.serviceProvider);

  await PartnerDepositLedger.create({
    serviceProvider: claimed.serviceProvider,
    deposit: doc._id,
    type: 'DEPOSIT_REJECTED',
    amount: 0,
    balanceAfter: doc.depositAmount,
    limitAfter: doc.approvedStockLimit,
    reference: claimed.paymentReference || '',
    reason: `Proof rejected: ${claimed.rejectionReason}`,
    actor: actorId || null,
  });

  await logAudit({
    user: actorId,
    action: `Spare Parts Deposit Proof rejected (₹${claimed.amount}) for ${provider?.humanId || claimed.serviceProvider}`,
    type: 'Finance',
    entityType: 'PartnerDepositRequest',
    entityId: claimed._id,
  });

  if (provider?.user) {
    await sendAdHocPush({
      recipientId: provider.user,
      title: 'Security Deposit Proof Rejected',
      body: `Your ₹${Number(claimed.amount).toLocaleString('en-IN')} proof (${claimed.paymentReference || claimed.paymentMethod}) was rejected: ${claimed.rejectionReason}`,
      type: 'provider',
      cta: { label: 'Resubmit Proof', link: '/service-provider/inventory' },
    }).catch(() => {});
  }

  return shapeDepositRequest(
    await PartnerDepositRequest.findById(claimed._id)
      .populate('serviceProvider', 'name humanId phone serviceCityName')
      .populate('reviewedBy', 'name email')
      .lean(),
  );
}
