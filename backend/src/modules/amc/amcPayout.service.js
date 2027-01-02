// AMC v2 — Phase 3: Unified Wallet + Admin Approval Gate for AMC Visit Payouts.
//
// Option B (Unified Wallet):
//   - AMC v2 visits do NOT auto-credit EarningsTally on job completion.
//   - Instead, completion moves the AMCVisit to status='Pending Approval' and
//     payoutStatus='Pending Approval' (without decrementing visitsRemaining yet).
//   - Super Admin reviews completion + before/after photos and chooses:
//       • Approve → atomically marks visit Completed/Approved, decrements
//                   visitsRemaining once, credits EarningsTally once, and writes
//                   one unique PartnerWalletTransaction (dedupeKey: amc_visit:<visitId>).
//       • Hold    → marks payoutStatus='On Hold' with reason; ₹0 credited;
//                   visitsRemaining untouched; can be approved later.
//   - Double-click / concurrent approve safety is guaranteed BOTH by the atomic
//     findOneAndUpdate status transition AND by the unique sparse dedupeKey index.
import mongoose from 'mongoose';
import { AMCVisit } from '../warranty-amc-exchange/amcVisit.model.js';
import { AMCSubscription } from '../warranty-amc-exchange/amcSubscription.model.js';
import { EarningsTally } from '../service-provider/earningsTally.model.js';
import { PartnerWalletTransaction } from '../spare-parts/partnerWalletTransaction.model.js';
import { Job } from '../service-provider/job.model.js';
import { logAudit } from '../shared/auditLog.js';
import { storeUploadedFile } from '../shared/fileUpload.js';
import { emit as emitNotification } from '../notifications/notification.service.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { ApiError } from '../../middleware/errorHandler.js';

export const PAYOUT_FILTER_STATUSES = ['Pending Approval', 'Approved', 'On Hold', 'All'];

function formatVisitRow(v) {
  const sub = v.subscription;
  const sr = v.serviceRequest;
  const sp = v.serviceProvider;
  const cust = sub?.user;
  return {
    id: String(v._id),
    subscriptionId: sub ? String(sub._id) : null,
    amcNumber: sub?.humanId || '—',
    planName: sub?.planSnapshot?.name || 'AMC Plan',
    customer: {
      name: sub?.contact?.name || cust?.name || 'Customer',
      phone: sub?.contact?.phone || cust?.phone || '',
    },
    appliance: `${sub?.brand || ''} ${v.categoryKey || sub?.applianceCategory || 'Appliance'}`.trim(),
    itemKey: v.itemKey || 'main',
    visitNumber: v.visitNumber,
    visitType: v.visitType || 'scheduled',
    scheduledDate: v.scheduledDate || null,
    serviceRequestNumber: sr?.humanId || null,
    partner: sp ? { id: String(sp._id), name: sp.name || 'Partner', phone: sp.phone || '' } : null,
    status: v.status,
    partnerPayoutAmount: Number(v.partnerPayoutAmount || 0),
    payoutStatus: v.payoutStatus,
    payoutApprovedAt: v.payoutApprovedAt || null,
    payoutReference: v.payoutReference || null,
    payoutNote: v.payoutNote || '',
    beforePhotos: Array.isArray(v.beforePhotos) ? v.beforePhotos : [],
    afterPhotos: Array.isArray(v.afterPhotos) ? v.afterPhotos : [],
    notes: v.notes || '',
    updatedAt: v.updatedAt,
  };
}

/** Super Admin paginated list of AMC visit payouts + status counts. */
export async function listAmcPayouts({ status = 'Pending Approval', search = '', page, limit } = {}) {
  const baseFilter = {
    payoutStatus: { $in: ['Pending Approval', 'Approved', 'On Hold'] },
  };
  const query = status && status !== 'All'
    ? { payoutStatus: status }
    : baseFilter;

  const { skip, limit: lim, page: pg } = parsePagination({ page, limit, sort: '-updatedAt' });

  const [countRows, rawItems, total] = await Promise.all([
    AMCVisit.aggregate([
      { $match: baseFilter },
      { $group: { _id: '$payoutStatus', count: { $sum: 1 }, amount: { $sum: '$partnerPayoutAmount' } } },
    ]),
    AMCVisit.find(query)
      .populate({ path: 'subscription', select: 'humanId planSnapshot brand applianceCategory contact user', populate: { path: 'user', select: 'name phone' } })
      .populate({ path: 'serviceRequest', select: 'humanId category' })
      .populate({ path: 'serviceProvider', select: 'name phone' })
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(lim)
      .lean(),
    AMCVisit.countDocuments(query),
  ]);

  let items = rawItems.map(formatVisitRow);
  const q = String(search || '').trim().toLowerCase();
  if (q) {
    items = items.filter((r) =>
      [r.amcNumber, r.planName, r.customer.name, r.customer.phone, r.partner?.name, r.serviceRequestNumber, r.appliance]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q)),
    );
  }

  const counts = {};
  const totals = {};
  for (const row of countRows) {
    counts[row._id] = row.count;
    totals[row._id] = Math.round((row.amount || 0) * 100) / 100;
  }

  return {
    items,
    meta: {
      ...paginationMeta({ page: pg, limit: lim, total }),
      counts,
      totals,
    },
  };
}

/**
 * Super Admin approves (credits Unified Partner Wallet once) or holds an AMC visit payout.
 */
export async function decideAmcPayout(visitId, { action, note = '' }, actor) {
  if (!mongoose.isValidObjectId(visitId)) throw new ApiError(400, 'Invalid visit id');
  const trimmedNote = String(note || '').trim();

  if (action === 'hold') {
    if (!trimmedNote) throw new ApiError(400, 'Enter a reason before putting a payout on hold');
    const held = await AMCVisit.findOneAndUpdate(
      { _id: visitId, payoutStatus: 'Pending Approval' },
      { $set: { payoutStatus: 'On Hold', payoutNote: trimmedNote } },
      { new: true },
    )
      .populate({ path: 'subscription', select: 'humanId planSnapshot brand applianceCategory contact user', populate: { path: 'user', select: 'name phone' } })
      .populate({ path: 'serviceRequest', select: 'humanId category' })
      .populate({ path: 'serviceProvider', select: 'name phone user' });
    if (!held) throw new ApiError(409, 'Only Pending Approval payouts can be put on hold');

    await logAudit({
      user: actor.id,
      action: `AMC visit ${held._id} payout held: ${trimmedNote}`,
      type: 'Finance',
      entityType: 'AMCVisit',
      entityId: held._id,
    });
    if (held.serviceProvider?.user) {
      await emitNotification('payout.update', {
        user: held.serviceProvider.user,
        id: String(held._id),
        title: 'AMC visit payout on hold',
        message: `Your AMC visit payout for ${held.subscription?.humanId || 'AMC'} is on hold: ${trimmedNote}`,
        dedupeKey: `amc_visit:${held._id}:hold:${Date.now()}`,
      }).catch(() => {});
    }
    return formatVisitRow(held.toObject());
  }

  if (action !== 'approve') throw new ApiError(400, 'Invalid payout action');

  const now = new Date();
  const dedupeKey = `amc_visit:${visitId}`;

  // Step 1: Atomic status gate — only ONE concurrent request can ever pass.
  const claimed = await AMCVisit.findOneAndUpdate(
    { _id: visitId, payoutStatus: { $in: ['Pending Approval', 'On Hold'] } },
    {
      $set: {
        status: 'Completed',
        payoutStatus: 'Approved',
        payoutApprovedAt: now,
        payoutApprovedBy: actor.id,
        payoutReference: dedupeKey,
        ...(trimmedNote ? { payoutNote: trimmedNote } : {}),
      },
    },
    { new: true },
  );
  if (!claimed) {
    throw new ApiError(409, 'This AMC visit payout has already been approved or is not awaiting review');
  }

  const amount = Math.round((Number(claimed.partnerPayoutAmount || 0) + Number.EPSILON) * 100) / 100;
  let walletCredited = false;

  try {
    // Step 2: Credit Partner Unified Wallet (EarningsTally) once & record unique ledger row.
    if (amount > 0 && claimed.serviceProvider) {
      const existingTxn = await PartnerWalletTransaction.findOne({ dedupeKey }).lean();
      if (!existingTxn) {
        const updatedTally = await EarningsTally.findOneAndUpdate(
          { serviceProvider: claimed.serviceProvider },
          { $inc: { total: amount, today: amount } },
          { upsert: true, new: true },
        );
        try {
          await PartnerWalletTransaction.create({
            serviceProvider: claimed.serviceProvider,
            type: 'AMC_PAYOUT',
            job: claimed.job || null,
            referenceId: dedupeKey,
            dedupeKey,
            amount,
            balanceAfter: updatedTally?.total || amount,
            description: `Approved AMC visit #${claimed.visitNumber} (${claimed.categoryKey || claimed.itemKey || 'AMC'})`,
          });
          walletCredited = true;
        } catch (err) {
          // Unique dedupeKey collision — compensate the tally increment immediately.
          await EarningsTally.findOneAndUpdate(
            { serviceProvider: claimed.serviceProvider },
            { $inc: { total: -amount, today: -amount } },
          ).catch(() => {});
          if (err?.code !== 11000) throw err;
        }
      }
    }

    // Step 3: Decrement visitsRemaining only once upon approval (plus per-item combo counter).
    if (claimed.subscription) {
      await AMCSubscription.findOneAndUpdate(
        { _id: claimed.subscription, visitsRemaining: { $gt: 0 } },
        { $inc: { visitsRemaining: -1, visitNumber: 1 } },
      );
      if (claimed.itemKey) {
        await AMCSubscription.updateOne(
          { _id: claimed.subscription, appliances: { $elemMatch: { itemKey: claimed.itemKey, visitsRemaining: { $gt: 0 } } } },
          { $inc: { 'appliances.$.visitsRemaining': -1 } },
        );
      }
    }
  } catch (err) {
    // Best-effort rollback of the visit claim if wallet credit throws unexpectedly.
    if (!walletCredited) {
      await AMCVisit.updateOne(
        { _id: visitId, payoutStatus: 'Approved' },
        { $set: { status: 'Pending Approval', payoutStatus: 'Pending Approval', payoutApprovedAt: null, payoutApprovedBy: null, payoutReference: null } },
      ).catch(() => {});
    }
    throw err;
  }

  const populated = await AMCVisit.findById(visitId)
    .populate({ path: 'subscription', select: 'humanId planSnapshot brand applianceCategory contact user', populate: { path: 'user', select: 'name phone' } })
    .populate({ path: 'serviceRequest', select: 'humanId category' })
    .populate({ path: 'serviceProvider', select: 'name phone user' })
    .lean();

  await logAudit({
    user: actor.id,
    action: `Approved AMC visit payout ₹${amount} for ${populated?.subscription?.humanId || claimed.subscription} (visit #${claimed.visitNumber}) — credited to partner wallet`,
    type: 'Finance',
    entityType: 'AMCVisit',
    entityId: claimed._id,
    meta: { amount, dedupeKey, walletCredited },
  });

  if (populated?.serviceProvider?.user) {
    await emitNotification('payout.update', {
      user: populated.serviceProvider.user,
      id: String(claimed._id),
      title: `₹${amount} credited to your wallet`,
      message: `Your AMC visit #${claimed.visitNumber} (${populated.subscription?.humanId || 'AMC'}) was approved and ₹${amount} has been added to your withdrawable balance.`,
      dedupeKey: `${dedupeKey}:approved`,
    }).catch(() => {});
  }

  return formatVisitRow(populated);
}

/**
 * Partner uploads optional Before / After completion photos & remarks for an AMC visit job.
 */
export async function saveVisitProof(serviceProviderId, jobId, { notes = '' }, files = {}) {
  if (!mongoose.isValidObjectId(jobId)) throw new ApiError(400, 'Invalid job id');
  const job = await Job.findById(jobId).populate('serviceRequest', 'amcSubscription category');
  if (!job) throw new ApiError(404, 'Job not found');
  if (String(job.serviceProvider) !== String(serviceProviderId)) {
    throw new ApiError(403, 'Not authorized to upload proof for this job');
  }
  const subId = job.amc?.amcSubscription || job.serviceRequest?.amcSubscription;
  if (job.type !== 'AMC Visit' || !subId) {
    throw new ApiError(400, 'Proof photos apply only to AMC Visit jobs');
  }

  const before = await Promise.all((files.beforePhotos || []).map((f) => storeUploadedFile(f)));
  const after = await Promise.all((files.afterPhotos || []).map((f) => storeUploadedFile(f)));
  const trimmedNotes = String(notes || '').trim();

  if (!before.length && !after.length && !trimmedNotes) {
    throw new ApiError(400, 'Attach at least one before/after photo or add a remark');
  }

  let visit = await AMCVisit.findOne({ serviceRequest: job.serviceRequest?._id || job.serviceRequest });
  if (!visit) {
    visit = await AMCVisit.findOneAndUpdate(
      { subscription: subId, visitNumber: job.amc?.visitNumber || 1, itemKey: 'main' },
      {
        $setOnInsert: {
          subscription: subId,
          itemKey: 'main',
          categoryKey: job.serviceRequest?.category || null,
          visitNumber: job.amc?.visitNumber || 1,
          visitType: 'scheduled',
          status: 'Assigned',
        },
        $set: {
          serviceRequest: job.serviceRequest?._id || job.serviceRequest,
          job: job._id,
          serviceProvider: serviceProviderId,
        },
      },
      { upsert: true, new: true },
    );
  }

  const update = {};
  if (before.length) update.$push = { ...(update.$push || {}), beforePhotos: { $each: before } };
  if (after.length) update.$push = { ...(update.$push || {}), afterPhotos: { $each: after } };
  if (trimmedNotes) update.$set = { notes: trimmedNotes };

  const updated = await AMCVisit.findByIdAndUpdate(visit._id, update, { new: true }).lean();
  return {
    visitId: String(updated._id),
    beforePhotos: updated.beforePhotos || [],
    afterPhotos: updated.afterPhotos || [],
    notes: updated.notes || '',
  };
}
