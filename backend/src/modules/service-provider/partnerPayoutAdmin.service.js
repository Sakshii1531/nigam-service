// Partner Wallet Withdrawals — Admin Settings, Queue, Manual Bank/UPI Settlement,
// Reject-with-Automatic-Wallet-Refund & Bank-Upload-Ready CSV Export.
//
// Safety guarantees:
//   - Only payoutType in ['Quick', 'Invoice'] appear in the withdrawal queue
//     ('Visit' rows are earning credits, not withdrawal requests).
//   - Settle & Reject both use atomic findOneAndUpdate({ status: 'Pending' }) so
//     double-clicking or concurrent admin tabs can never double-settle or double-refund.
//   - Reject refunds EarningsTally.total ONCE and inserts a unique
//     PartnerWalletTransaction (dedupeKey: payout_refund:<payoutId>).
//   - B2B2C settled Invoice rows remain untouched (identified by absence of accountSnapshot
//     and transactionId starting differently; we also expose source='wallet' | 'b2b2c').
import mongoose from 'mongoose';
import { Payout } from './payout.model.js';
import { EarningsTally } from './earningsTally.model.js';
import { PartnerWalletTransaction } from '../spare-parts/partnerWalletTransaction.model.js';
import { PlatformSettings } from '../super-admin/platformSettings.model.js';
import { logAudit } from '../shared/auditLog.js';
import { emit as emitNotification } from '../notifications/notification.service.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { ApiError } from '../../middleware/errorHandler.js';

export const DEFAULT_PARTNER_PAYOUT_SETTINGS = Object.freeze({
  minWithdrawalAmount: 2000,
  quickPayoutEnabled: false,
  quickPayoutFeePercent: 2,
});

const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;

export function maskAccountNumber(acc = '') {
  const clean = String(acc || '').replace(/\s+/g, '');
  if (!clean) return '';
  if (clean.length <= 4) return clean;
  return `•••• ${clean.slice(-4)}`;
}

/** Read admin-configured Partner Wallet Withdrawal settings with safe defaults. */
export async function getPartnerPayoutSettings() {
  const doc = await PlatformSettings.findOne().select('partnerPayouts').lean();
  const cfg = doc?.partnerPayouts || {};
  const minRaw = cfg.minWithdrawalAmount;
  return {
    minWithdrawalAmount: minRaw != null && Number.isFinite(Number(minRaw)) && Number(minRaw) >= 0
      ? round2(minRaw)
      : DEFAULT_PARTNER_PAYOUT_SETTINGS.minWithdrawalAmount,
    quickPayoutEnabled: cfg.quickPayoutEnabled === true,
    quickPayoutFeePercent: cfg.quickPayoutFeePercent != null && Number.isFinite(Number(cfg.quickPayoutFeePercent))
      ? Math.min(20, Math.max(0, round2(cfg.quickPayoutFeePercent)))
      : DEFAULT_PARTNER_PAYOUT_SETTINGS.quickPayoutFeePercent,
  };
}

/** Save admin-configured Partner Wallet Withdrawal settings. */
export async function updatePartnerPayoutSettings(input, actor) {
  const minWithdrawalAmount = round2(input?.minWithdrawalAmount ?? DEFAULT_PARTNER_PAYOUT_SETTINGS.minWithdrawalAmount);
  if (!Number.isFinite(minWithdrawalAmount) || minWithdrawalAmount < 0 || minWithdrawalAmount > 500000) {
    throw new ApiError(400, 'Minimum withdrawal must be between ₹0 and ₹5,00,000');
  }
  const quickPayoutEnabled = Boolean(input?.quickPayoutEnabled);
  const quickPayoutFeePercent = round2(input?.quickPayoutFeePercent ?? DEFAULT_PARTNER_PAYOUT_SETTINGS.quickPayoutFeePercent);
  if (!Number.isFinite(quickPayoutFeePercent) || quickPayoutFeePercent < 0 || quickPayoutFeePercent > 20) {
    throw new ApiError(400, 'Quick payout fee must be between 0% and 20%');
  }

  await PlatformSettings.findOneAndUpdate(
    {},
    { $set: { partnerPayouts: { minWithdrawalAmount, quickPayoutEnabled, quickPayoutFeePercent } } },
    { upsert: true, new: true },
  );

  await logAudit({
    user: actor.id,
    action: `Updated Partner Payout settings: min ₹${minWithdrawalAmount}, Quick payout ${quickPayoutEnabled ? 'ON' : 'OFF'} (${quickPayoutFeePercent}% fee)`,
    type: 'Finance',
    entityType: 'PlatformSettings',
  });

  return { minWithdrawalAmount, quickPayoutEnabled, quickPayoutFeePercent };
}

function csvCell(value) {
  const raw = value == null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatAdminPayout(p) {
  const sp = p.serviceProvider;
  const snap = p.accountSnapshot || null;
  const isB2b2cSettlement = !snap && p.payoutType === 'Invoice' && p.status === 'Settled' && p.job == null && !String(p.transactionId || '').startsWith('PAYOUT-');
  return {
    id: String(p._id),
    partner: sp ? { id: String(sp._id), humanId: sp.humanId || '', name: sp.name || 'Partner', phone: sp.phone || '' } : null,
    payoutType: p.payoutType,
    status: p.status,
    provider: p.provider || 'manual',
    baseAmount: round2(p.baseAmount),
    platformFee: round2(p.platformFee),
    netAmount: round2(p.netAmount),
    creditedTo: p.creditedTo || snap?.detail || '',
    accountSnapshot: snap ? {
      type: snap.type,
      name: snap.name || '',
      holderName: snap.holderName || '',
      accountNo: snap.accountNo || '',
      ifsc: snap.ifsc || '',
      upiId: snap.upiId || '',
      detail: snap.detail || '',
    } : null,
    transactionId: p.transactionId || '',
    note: p.note || '',
    rejectedReason: p.rejectedReason || '',
    processedAt: p.processedAt || null,
    source: isB2b2cSettlement ? 'b2b2c_or_legacy' : 'wallet',
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function buildFilter({ status, payoutType, from, to } = {}) {
  const filter = { payoutType: { $in: ['Quick', 'Invoice'] } };
  if (payoutType && ['Quick', 'Invoice'].includes(payoutType)) filter.payoutType = payoutType;
  if (status && ['Pending', 'Settled', 'Rejected'].includes(status)) filter.status = status;
  if (from || to) {
    const range = {};
    if (from) { const d = new Date(from); if (!Number.isNaN(d.getTime())) range.$gte = d; }
    if (to) {
      const d = new Date(to);
      if (!Number.isNaN(d.getTime())) {
        if (String(to).length <= 10) d.setUTCHours(23, 59, 59, 999);
        range.$lte = d;
      }
    }
    if (Object.keys(range).length) filter.createdAt = range;
  }
  return filter;
}

/** Super Admin paginated list of Partner Wallet Withdrawal requests + KPI counts. */
export async function listAdminPayouts({ status = 'Pending', payoutType, from, to, search = '', page, limit } = {}) {
  const baseMatch = { payoutType: { $in: ['Quick', 'Invoice'] } };
  const query = buildFilter({ status: status === 'All' ? undefined : status, payoutType, from, to });
  const { skip, limit: lim, page: pg } = parsePagination({ page, limit, sort: '-createdAt' });

  const [countRows, rawItems, total] = await Promise.all([
    Payout.aggregate([
      { $match: baseMatch },
      { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$netAmount' } } },
    ]),
    Payout.find(query)
      .populate({ path: 'serviceProvider', select: 'name phone humanId' })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(lim)
      .lean(),
    Payout.countDocuments(query),
  ]);

  let items = rawItems.map(formatAdminPayout);
  const q = String(search || '').trim().toLowerCase();
  if (q) {
    items = items.filter((r) => [
      r.partner?.name, r.partner?.phone, r.partner?.humanId,
      r.transactionId, r.creditedTo, r.accountSnapshot?.holderName, r.accountSnapshot?.upiId, r.id,
    ].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)));
  }

  const counts = {};
  const totals = {};
  for (const row of countRows) {
    counts[row._id] = row.count;
    totals[row._id] = round2(row.amount);
  }

  return {
    items,
    meta: { ...paginationMeta({ page: pg, limit: lim, total }), counts, totals },
  };
}

/** Super Admin marks a Pending withdrawal as Settled with a real Bank/UPI UTR reference. */
export async function settleAdminPayout(payoutId, { reference, note = '' }, actor) {
  if (!mongoose.isValidObjectId(payoutId)) throw new ApiError(400, 'Invalid payout id');
  const utr = String(reference || '').trim();
  if (utr.length < 3) throw new ApiError(400, 'Enter a valid bank / UPI UTR reference (min 3 characters)');
  const cleanNote = String(note || '').trim();

  const updated = await Payout.findOneAndUpdate(
    { _id: payoutId, status: 'Pending', payoutType: { $in: ['Quick', 'Invoice'] } },
    {
      $set: {
        status: 'Settled',
        transactionId: utr,
        provider: 'manual',
        processedAt: new Date(),
        processedBy: actor.id,
        ...(cleanNote ? { note: cleanNote } : {}),
      },
    },
    { new: true },
  ).populate({ path: 'serviceProvider', select: 'name phone humanId user' }).lean();

  if (!updated) throw new ApiError(409, 'This payout request is no longer Pending or was already processed');

  await logAudit({
    user: actor.id,
    action: `Settled partner payout ₹${updated.netAmount} for ${updated.serviceProvider?.name || updated.serviceProvider} (UTR: ${utr})`,
    type: 'Finance',
    entityType: 'Payout',
    entityId: updated._id,
    meta: { reference: utr, netAmount: updated.netAmount, baseAmount: updated.baseAmount },
  });

  if (updated.serviceProvider?.user) {
    await emitNotification('payout.update', {
      user: updated.serviceProvider.user,
      id: String(updated._id),
      title: `₹${round2(updated.netAmount)} paid to your account`,
      message: `Your withdrawal of ₹${round2(updated.netAmount)} has been transferred to ${updated.creditedTo || 'your payout account'}. Ref: ${utr}.`,
      dedupeKey: `payout:${updated._id}:settled`,
    }).catch(() => {});
  }

  return formatAdminPayout(updated);
}

/**
 * Super Admin rejects a Pending withdrawal and AUTOMATICALLY refunds baseAmount
 * back to the partner's EarningsTally wallet (strictly once via unique dedupeKey).
 */
export async function rejectAdminPayout(payoutId, { reason }, actor) {
  if (!mongoose.isValidObjectId(payoutId)) throw new ApiError(400, 'Invalid payout id');
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) throw new ApiError(400, 'Enter a reason before rejecting this payout');

  const updated = await Payout.findOneAndUpdate(
    { _id: payoutId, status: 'Pending', payoutType: { $in: ['Quick', 'Invoice'] } },
    {
      $set: {
        status: 'Rejected',
        rejectedReason: cleanReason,
        processedAt: new Date(),
        processedBy: actor.id,
      },
    },
    { new: true },
  ).populate({ path: 'serviceProvider', select: 'name phone humanId user' });

  if (!updated) throw new ApiError(409, 'This payout request is no longer Pending or was already processed');

  const refundAmount = round2(updated.baseAmount);
  const spId = updated.serviceProvider?._id || updated.serviceProvider;
  const dedupeKey = `payout_refund:${updated._id}`;

  if (refundAmount > 0 && spId) {
    const existingTxn = await PartnerWalletTransaction.findOne({ dedupeKey }).lean();
    if (!existingTxn) {
      const tally = await EarningsTally.findOneAndUpdate(
        { serviceProvider: spId },
        { $inc: { total: refundAmount } },
        { upsert: true, new: true },
      );
      try {
        await PartnerWalletTransaction.create({
          serviceProvider: spId,
          type: 'WITHDRAWAL_REFUND',
          referenceId: dedupeKey,
          dedupeKey,
          amount: refundAmount,
          balanceAfter: tally?.total || refundAmount,
          description: `Withdrawal rejected & refunded: ${cleanReason}`,
        });
      } catch (err) {
        await EarningsTally.findOneAndUpdate({ serviceProvider: spId }, { $inc: { total: -refundAmount } }).catch(() => {});
        if (err?.code !== 11000) throw err;
      }
    }
  }

  await logAudit({
    user: actor.id,
    action: `Rejected partner payout ₹${refundAmount} for ${updated.serviceProvider?.name || spId} (refunded to wallet): ${cleanReason}`,
    type: 'Finance',
    entityType: 'Payout',
    entityId: updated._id,
    reason: cleanReason,
  });

  if (updated.serviceProvider?.user) {
    await emitNotification('payout.update', {
      user: updated.serviceProvider.user,
      id: String(updated._id),
      title: `Withdrawal rejected — ₹${refundAmount} refunded`,
      message: `Your withdrawal request was rejected (${cleanReason}). ₹${refundAmount} has been refunded to your wallet balance.`,
      dedupeKey: `payout:${updated._id}:rejected`,
    }).catch(() => {});
  }

  return formatAdminPayout(updated.toObject());
}

/** Formula-safe CSV export for bulk bank upload / finance reconciliation. */
export async function exportAdminPayoutsCsv(filters = {}) {
  const query = buildFilter({
    status: filters.status === 'All' ? undefined : filters.status,
    payoutType: filters.payoutType,
    from: filters.from,
    to: filters.to,
  });
  const rows = await Payout.find(query)
    .populate({ path: 'serviceProvider', select: 'name phone humanId' })
    .sort({ createdAt: -1 })
    .limit(5000)
    .lean();

  const headers = [
    'Payout ID',
    'Requested Date',
    'Partner ID',
    'Partner Name',
    'Partner Phone',
    'Type',
    'Status',
    'Method',
    'Account Holder',
    'Bank Name',
    'Account Number',
    'IFSC',
    'UPI ID',
    'Base Amount (INR)',
    'Fee (INR)',
    'Net Payable (INR)',
    'UTR / Reference',
    'Reason / Note',
  ];

  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    const snap = r.accountSnapshot || {};
    lines.push([
      String(r._id),
      r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : '',
      r.serviceProvider?.humanId || '',
      r.serviceProvider?.name || '',
      r.serviceProvider?.phone || '',
      r.payoutType || '',
      r.status || '',
      snap.type || '',
      snap.holderName || '',
      snap.name || '',
      snap.accountNo || r.creditedTo || '',
      snap.ifsc || '',
      snap.upiId || '',
      round2(r.baseAmount),
      round2(r.platformFee),
      round2(r.netAmount),
      r.transactionId || '',
      r.rejectedReason || r.note || '',
    ].map(csvCell).join(','));
  }
  return lines.join('\r\n');
}
