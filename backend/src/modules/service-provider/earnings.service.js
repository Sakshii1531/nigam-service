import mongoose from 'mongoose';
import { EarningsTally } from './earningsTally.model.js';
import { Payout } from './payout.model.js';
import { Job } from './job.model.js';
import { PlatformSettings } from '../super-admin/platformSettings.model.js';
import { ServiceProvider } from './serviceProvider.model.js';
import { PartnerWalletTransaction } from '../spare-parts/partnerWalletTransaction.model.js';
import { AMCVisit } from '../warranty-amc-exchange/amcVisit.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { partnerB2b2cSummary } from '../partner-warranty/b2b2cPayout.service.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { getPartnerPayoutSettings, maskAccountNumber } from './partnerPayoutAdmin.service.js';
import { initiateAutomatedPayout } from './payoutGateway.service.js';
import { emit as emitNotification, emitToAdmins } from '../notifications/notification.service.js';

const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;

export async function getEarningsSummary(serviceProviderId) {
  return EarningsTally.findOneAndUpdate(
    { serviceProvider: serviceProviderId },
    { $setOnInsert: { serviceProvider: serviceProviderId } },
    { upsert: true, new: true },
  );
}

/** Returns admin-configured withdrawal limits + partner's masked default payout account. */
export async function getPartnerPayoutConfig(serviceProviderId) {
  const [settings, sp] = await Promise.all([
    getPartnerPayoutSettings(),
    ServiceProvider.findById(serviceProviderId).select('payoutMethods').lean(),
  ]);
  const methods = sp?.payoutMethods || [];
  const primary = methods.find((m) => m.isPrimary) || methods[0] || null;
  return {
    ...settings,
    primaryAccount: primary ? {
      type: primary.type,
      name: primary.name || '',
      holderName: primary.holderName || '',
      ifsc: primary.ifsc || '',
      upiId: primary.upiId || '',
      detail: primary.detail || (primary.type === 'upi' ? primary.upiId : ''),
    } : null,
  };
}

function buildAccountSnapshotFromOverride(override) {
  if (override.type === 'upi') {
    const upiId = String(override.upiId || '').trim();
    if (!upiId || !upiId.includes('@')) throw new ApiError(400, 'Enter a valid UPI ID (e.g. name@upi)');
    return {
      type: 'upi',
      name: String(override.bankName || 'UPI').trim() || 'UPI',
      holderName: String(override.holderName || '').trim(),
      accountNo: '',
      ifsc: '',
      upiId,
      detail: upiId,
    };
  }
  const holderName = String(override.holderName || '').trim();
  const bankName = String(override.bankName || 'Bank Account').trim() || 'Bank Account';
  const accountNo = String(override.accountNo || '').replace(/\s+/g, '');
  const ifsc = String(override.ifsc || '').trim().toUpperCase();
  if (holderName.length < 2) throw new ApiError(400, 'Enter the account holder name');
  if (!/^\d{6,20}$/.test(accountNo)) throw new ApiError(400, 'Enter a valid bank account number (6–20 digits)');
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw new ApiError(400, 'Enter a valid 11-character IFSC code');
  return {
    type: 'bank',
    name: bankName,
    holderName,
    accountNo,
    ifsc,
    upiId: '',
    detail: `${bankName} ${maskAccountNumber(accountNo)}`,
  };
}

/**
 * Debits EarningsTally.total atomically then creates a PENDING Payout record
 * with a frozen accountSnapshot (no fake 'Settled' on Quick payouts).
 * Admin settles via Super Admin → Finance → Partner Payouts (with real UTR),
 * or rejects to automatically refund EarningsTally.total.
 */
export async function requestPayout(serviceProviderId, { amount, payoutType = 'Invoice', idempotencyKey, accountOverride }) {
  const settings = await getPartnerPayoutSettings();
  const resolvedType = payoutType === 'Quick' ? 'Quick' : 'Invoice';

  if (resolvedType === 'Quick' && !settings.quickPayoutEnabled) {
    throw new ApiError(400, 'Instant Quick payout is currently disabled. Please use standard Bank / UPI withdrawal.');
  }

  const reqAmount = round2(amount);
  if (!Number.isFinite(reqAmount) || reqAmount <= 0) {
    throw new ApiError(400, 'Enter a valid withdrawal amount');
  }
  if (settings.minWithdrawalAmount > 0 && reqAmount < settings.minWithdrawalAmount) {
    throw new ApiError(400, `Minimum withdrawal amount is ₹${settings.minWithdrawalAmount.toLocaleString('en-IN')}`);
  }

  if (idempotencyKey) {
    const existing = await Payout.findOne({ serviceProvider: serviceProviderId, idempotencyKey });
    if (existing) return existing;
  }

  // Explicitly select payoutMethods.accountNo so we can freeze the full account number for NCC Finance.
  const serviceProvider = await ServiceProvider.findById(serviceProviderId).select('+payoutMethods.accountNo');
  if (!serviceProvider) throw new ApiError(404, 'Service Provider not found');

  let accountSnapshot;
  if (accountOverride) {
    accountSnapshot = buildAccountSnapshotFromOverride(accountOverride);
    if (accountOverride.saveAsDefault) {
      serviceProvider.payoutMethods.forEach((m) => { m.isPrimary = false; });
      serviceProvider.payoutMethods.push({
        type: accountSnapshot.type,
        name: accountSnapshot.name,
        holderName: accountSnapshot.holderName,
        accountNo: accountSnapshot.accountNo,
        ifsc: accountSnapshot.ifsc,
        upiId: accountSnapshot.upiId,
        detail: accountSnapshot.detail,
        isPrimary: true,
      });
      await serviceProvider.save();
    }
  } else {
    const primaryMethod = serviceProvider.payoutMethods.find((m) => m.isPrimary) || serviceProvider.payoutMethods[0];
    if (!primaryMethod) throw new ApiError(400, 'No payout method on file — add your Bank or UPI details before withdrawing');
    accountSnapshot = {
      type: primaryMethod.type || 'bank',
      name: primaryMethod.name || '',
      holderName: primaryMethod.holderName || '',
      accountNo: primaryMethod.accountNo || '',
      ifsc: primaryMethod.ifsc || '',
      upiId: primaryMethod.upiId || '',
      detail: primaryMethod.detail || (primaryMethod.type === 'upi' ? primaryMethod.upiId : maskAccountNumber(primaryMethod.accountNo)),
    };
  }

  const platformFee = resolvedType === 'Quick' ? Math.round((reqAmount * settings.quickPayoutFeePercent) / 100) : 0;
  const netAmount = round2(reqAmount - platformFee);

  const updatedTally = await EarningsTally.findOneAndUpdate(
    { serviceProvider: serviceProviderId, total: { $gte: reqAmount } },
    { $inc: { total: -reqAmount } },
    { new: true },
  );
  if (!updatedTally) throw new ApiError(400, 'Insufficient earnings balance for this withdrawal amount');

  let payout;
  try {
    payout = await Payout.create({
      serviceProvider: serviceProviderId,
      baseAmount: reqAmount,
      platformFee,
      netAmount,
      payoutType: resolvedType,
      status: 'Pending',
      provider: 'manual',
      creditedTo: accountSnapshot.detail,
      accountSnapshot,
      transactionId: '',
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    await PartnerWalletTransaction.create({
      serviceProvider: serviceProviderId,
      type: 'WITHDRAWAL_REQUEST',
      referenceId: `payout:${payout._id}`,
      dedupeKey: `payout_req:${payout._id}`,
      amount: -reqAmount,
      balanceAfter: updatedTally.total,
      description: `Withdrawal request of ₹${reqAmount} to ${accountSnapshot.detail || 'saved account'}`,
    });
  } catch (err) {
    await EarningsTally.findOneAndUpdate({ serviceProvider: serviceProviderId }, { $inc: { total: reqAmount } }).catch(() => {});
    if (err?.code === 11000 && idempotencyKey) {
      const existing = await Payout.findOne({ serviceProvider: serviceProviderId, idempotencyKey });
      if (existing) return existing;
    }
    throw err;
  }

  // Adapter hook (manual no-op today; RazorpayX tomorrow).
  await initiateAutomatedPayout(payout).catch(() => {});

  if (serviceProvider.user) {
    await emitNotification('payout.update', {
      user: serviceProvider.user,
      id: String(payout._id),
      title: `Withdrawal request submitted (₹${netAmount})`,
      message: `Your withdrawal of ₹${netAmount} to ${accountSnapshot.detail || 'your payout account'} is under review by NCC Finance.`,
      dedupeKey: `payout:${payout._id}:requested`,
    }).catch(() => {});
  }

  await emitToAdmins('payout.admin', {
    id: String(payout._id),
    title: `Withdrawal request: ₹${netAmount}`,
    message: `${serviceProvider.name || 'A partner'} requested a withdrawal of ₹${reqAmount}${platformFee > 0 ? ` (net ₹${netAmount})` : ''} to ${accountSnapshot.detail || 'their payout account'}.`,
    cta: { label: 'Review Payouts', route: '/super-admin/partner-payouts' },
  }).catch(() => {});

  return payout;
}

export async function listPayouts(serviceProviderId, { status, page, limit, sort } = {}) {
  const query = { serviceProvider: serviceProviderId };
  if (status) query.status = status;

  const { skip, limit: lim, page: pg, sort: sortObj } = parsePagination({ page, limit, sort });
  const [items, total] = await Promise.all([
    Payout.find(query).select('-accountSnapshot.accountNo').sort(sortObj).skip(skip).limit(lim),
    Payout.countDocuments(query),
  ]);
  return { items, meta: paginationMeta({ page: pg, limit: lim, total }) };
}

/**
 * Per-job earnings history for the service provider app's Recent Earnings screen.
 *
 * The EarningsTally is only a running total, so the individual lines come from
 * the jobs themselves — billing.serviceProviderEarnings is what the service provider was
 * credited for each completed job. Jobs that earned nothing (fully covered AMC
 * visits with no chargeable work) are still listed: the service provider did the
 * visit, and hiding it would look like missing history.
 */
export async function listRecentEarnings(serviceProviderId, { page, limit } = {}) {
  const query = { serviceProvider: serviceProviderId, activeStep: 'completed' };
  const { skip, limit: lim, page: pg } = parsePagination({ page, limit, sort: '-updatedAt' });

  const [jobs, total] = await Promise.all([
    Job.find(query)
      .populate({ path: 'serviceRequest', select: 'category description humanId' })
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(lim),
    Job.countDocuments(query),
  ]);

  const jobIds = jobs.map((j) => j._id);
  const [incentiveRows, amcVisits] = jobIds.length
    ? await Promise.all([
        PartnerWalletTransaction.aggregate([
          { $match: { serviceProvider: new mongoose.Types.ObjectId(serviceProviderId), job: { $in: jobIds }, type: 'SPARE_PARTS_INCENTIVE' } },
          { $group: { _id: '$job', total: { $sum: '$amount' } } },
        ]),
        AMCVisit.find({ job: { $in: jobIds } }).select('job payoutStatus partnerPayoutAmount').lean(),
      ])
    : [[], []];
  const incentiveByJob = new Map(incentiveRows.map((r) => [String(r._id), Number(r.total || 0)]));
  const amcVisitByJob = new Map(amcVisits.map((v) => [String(v.job), v]));

  const items = jobs.map((job) => {
    const servicePayout = Number(job.billingEstimate?.serviceProviderEarnings || 0);
    const sparePartsIncentive = incentiveByJob.get(String(job._id)) || 0;
    const amcVisit = amcVisitByJob.get(String(job._id)) || null;
    return {
      id: job.id,
      title: job.serviceRequest?.category
        ? `${job.serviceRequest.category} — ${job.type}`
        : job.type,
      reference: job.serviceRequest?.humanId || null,
      type: job.type,
      servicePayout,
      sparePartsIncentive,
      amount: Math.round((servicePayout + sparePartsIncentive) * 100) / 100,
      paymentMethod: job.paymentMethod || null,
      completedAt: job.updatedAt,
      // B2B2C: paid by NCC's manual settlement, not from the balance.
      isB2B2C: Boolean(job.warrantyClaim),
      settlementStatus: job.warrantyClaim ? job.settlement?.status || 'unsettled' : null,
      // AMC v2: unified wallet credit gated by Super Admin approval.
      isAmcVisit: job.type === 'AMC Visit',
      amcPayoutStatus: amcVisit?.payoutStatus && amcVisit.payoutStatus !== 'Not Due' ? amcVisit.payoutStatus : null,
    };
  });

  return { items, meta: paginationMeta({ page: pg, limit: lim, total }) };
}

/**
 * The service provider app's Analytics screen: performance over a rolling window, plus
 * the same window immediately before it for the change figures.
 *
 * Completion rate is jobs reaching 'completed' as a share of jobs assigned in
 * the window. The category split comes from each job's ServiceRequest, which is
 * where the appliance category actually lives.
 */
export async function getServiceProviderAnalytics(serviceProviderId, { days = 30 } = {}) {
  // UTC throughout — the daily buckets below are keyed by toISOString(), so a
  // local-time window would drop the current day whenever the two dates differ.
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  start.setUTCHours(0, 0, 0, 0);

  const prevEnd = new Date(start);
  prevEnd.setUTCMilliseconds(-1);
  const prevStart = new Date(prevEnd);
  prevStart.setUTCDate(prevStart.getUTCDate() - (days - 1));
  prevStart.setUTCHours(0, 0, 0, 0);

  async function windowStats(from, to) {
    const [jobs, incentiveTxns] = await Promise.all([
      Job.find({ serviceProvider: serviceProviderId, createdAt: { $gte: from, $lte: to } })
        .populate({ path: 'serviceRequest', select: 'category' }),
      PartnerWalletTransaction.find({
        serviceProvider: new mongoose.Types.ObjectId(serviceProviderId),
        type: 'SPARE_PARTS_INCENTIVE',
        createdAt: { $gte: from, $lte: to },
      }).select('amount createdAt').lean(),
    ]);

    const completed = jobs.filter((j) => j.activeStep === 'completed');
    const incentiveTotal = incentiveTxns.reduce((sum, t) => sum + Number(t.amount || 0), 0);
    return {
      earnings: completed.reduce((sum, j) => sum + (j.billingEstimate?.serviceProviderEarnings || 0), 0) + incentiveTotal,
      completedCount: completed.length,
      assignedCount: jobs.length,
      completionRate: jobs.length ? Math.round((completed.length / jobs.length) * 100) : null,
      completedJobs: completed,
      incentiveTxns,
    };
  }

  const [current, previous, serviceProvider] = await Promise.all([
    windowStats(start, end),
    windowStats(prevStart, prevEnd),
    ServiceProvider.findById(serviceProviderId).select('rating weeklyTargetAmount'),
  ]);

  // Category mix over completed jobs in the window.
  const counts = {};
  for (const job of current.completedJobs) {
    const key = job.serviceRequest?.category || 'Other';
    counts[key] = (counts[key] || 0) + 1;
  }
  const totalCategorised = Object.values(counts).reduce((a, b) => a + b, 0);
  const byCategory = Object.entries(counts)
    .map(([label, count]) => ({ label, count, percent: Math.round((count / totalCategorised) * 100) }))
    .sort((a, b) => b.count - a.count);

  // Null rather than 0% when there is no baseline to compare against.
  const delta = (now, before) => (before > 0 ? Number((((now - before) / before) * 100).toFixed(1)) : null);

  // Daily earnings across the window, for the Income Trends chart. Days with no
  // completed job are present with zero so the bars line up with the calendar.
  const dailyMap = {};
  for (const job of current.completedJobs) {
    const key = new Date(job.updatedAt).toISOString().slice(0, 10);
    dailyMap[key] = (dailyMap[key] || 0) + (job.billingEstimate?.serviceProviderEarnings || 0);
  }
  for (const txn of current.incentiveTxns || []) {
    const key = new Date(txn.createdAt).toISOString().slice(0, 10);
    dailyMap[key] = (dailyMap[key] || 0) + Number(txn.amount || 0);
  }
  const daily = [];
  for (let i = 0; i < days; i += 1) {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    const key = d.toISOString().slice(0, 10);
    daily.push({ date: key, amount: dailyMap[key] || 0 });
  }

  return {
    days,
    daily,
    weeklyTargetAmount: serviceProvider?.weeklyTargetAmount || 0,
    earnings: current.earnings,
    earningsChangePercent: delta(current.earnings, previous.earnings),
    completedCount: current.completedCount,
    completedChangePercent: delta(current.completedCount, previous.completedCount),
    completionRate: current.completionRate,
    previousCompletionRate: previous.completionRate,
    rating: serviceProvider?.rating || 0,
    byCategory,
  };
}

/**
 * The figures the service provider's Profile and Earnings screens show.
 *
 * `available` is the withdrawable balance (EarningsTally.total, which payouts
 * debit). `lifetimeEarned` adds back everything already paid out, since the
 * tally alone under-reports what the service provider has actually earned.
 *
 * The Quick/Invoice split is by job type rather than by Payout rows: it covers
 * work that has been completed but not yet withdrawn, which is what the two
 * cards on those screens are describing.
 */
function startOfTodayIst(now = new Date()) {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  istNow.setUTCHours(0, 0, 0, 0);
  return new Date(istNow.getTime() - istOffsetMs);
}

export async function getEarningsBreakdown(serviceProviderId) {
  const [tally, paidOutRows, jobs, incentiveAgg] = await Promise.all([
    getEarningsSummary(serviceProviderId),
    Payout.aggregate([
      { $match: { serviceProvider: new mongoose.Types.ObjectId(String(serviceProviderId)), status: 'Settled' } },
      { $group: { _id: null, base: { $sum: '$baseAmount' }, net: { $sum: '$netAmount' } } },
    ]),
    Job.find({ serviceProvider: serviceProviderId, activeStep: 'completed' }).select('type billingEstimate warrantyClaim updatedAt'),
    PartnerWalletTransaction.aggregate([
      { $match: { serviceProvider: new mongoose.Types.ObjectId(String(serviceProviderId)), type: 'SPARE_PARTS_INCENTIVE' } },
      { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
  ]);

  // Partner warranty (B2B2C) jobs are their own bucket, settled manually by
  // NCC and not part of `available` (docs/partner-warranty Phase 11).
  const b2b2c = await partnerB2b2cSummary(serviceProviderId);
  const sparePartsIncentive = Number(incentiveAgg[0]?.total || 0);

  const todayStart = startOfTodayIst();
  let todayEarnings = 0;
  let completedToday = 0;
  const split = { quick: { amount: 0, jobs: 0 }, invoice: { amount: 0, jobs: 0 } };
  for (const job of jobs) {
    if (job.warrantyClaim) continue;
    const jobEarn = job.billingEstimate?.serviceProviderEarnings || 0;
    const bucket = job.type === 'NCC Paid Service' ? split.quick : split.invoice;
    bucket.amount += jobEarn;
    bucket.jobs += 1;
    if (job.updatedAt && new Date(job.updatedAt) >= todayStart) {
      todayEarnings += jobEarn;
      completedToday += 1;
    }
  }
  todayEarnings = Math.round(todayEarnings * 100) / 100;
  split.quick.amount = Math.round((split.quick.amount + sparePartsIncentive) * 100) / 100;

  const holder = await ServiceProvider.findById(serviceProviderId).select('cashCollected cashRemitted').lean();
  const cashInHand = Math.max(0, Math.round(((holder?.cashCollected || 0) - (holder?.cashRemitted || 0)) * 100) / 100);

  const withdrawn = paidOutRows[0]?.base || 0;
  const paidOut = paidOutRows[0]?.net || 0;
  return {
    available: tally.total,
    today: todayEarnings,
    completedToday,
    completedTotal: tally.completedTotal,
    paidOut,
    // Settled B2B2C money is already in `withdrawn` (as a settled Invoice payout).
    lifetimeEarned: tally.total + withdrawn + b2b2c.pending.amount,
    split,
    sparePartsIncentive,
    b2b2c,
    // Customer cash the partner is holding that still has to be handed to NCC.
    cashInHand,
  };
}

/**
 * Credits the configured visit fee for a job the service provider travelled to but
 * could not complete (customer cancelled, or was not available).
 *
 * Idempotent per job: the EarningsTally is the running balance and a second
 * call would silently pay twice, so the Payout row for this job is the guard.
 * Returns { credited: false } rather than throwing when the fee is disabled —
 * a zero fee is a valid configuration, not an error.
 */
export async function creditVisitFee(serviceProviderId, jobId) {
  const job = await Job.findById(jobId);
  if (!job) throw new ApiError(404, 'Job not found');
  if (String(job.serviceProvider) !== String(serviceProviderId)) {
    throw new ApiError(403, 'Not authorized to access this job');
  }
  if (job.activeStep === 'completed') {
    throw new ApiError(409, 'This job was completed — its earnings are billed through the invoice');
  }

  const settings = await PlatformSettings.findOne();
  const amount = settings?.visitFeeAmount ?? 150;
  if (amount <= 0) return { credited: false, amount: 0 };

  const existing = await Payout.findOne({ serviceProvider: serviceProviderId, job: jobId, payoutType: 'Visit' });
  if (existing) return { credited: false, amount: existing.netAmount, alreadyCredited: true };

  const payout = await Payout.create({
    serviceProvider: serviceProviderId,
    job: jobId,
    baseAmount: amount,
    platformFee: 0,
    netAmount: amount,
    payoutType: 'Visit',
    status: 'Pending',
  });

  await EarningsTally.findOneAndUpdate(
    { serviceProvider: serviceProviderId },
    { $inc: { total: amount, today: amount } },
    { upsert: true, new: true },
  );

  return { credited: true, amount, payoutId: payout.id };
}
