import mongoose from 'mongoose';
import { AMCSubscription } from '../warranty-amc-exchange/amcSubscription.model.js';
import { AMCVisit } from '../warranty-amc-exchange/amcVisit.model.js';
import { AMCPlan } from '../warranty-amc-exchange/amcPlan.model.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';

// Platform-wide AMC view for the super-admin console. The customer-facing
// /warranty-amc/amc/subscriptions is scoped to req.user, so the console cannot
// use it — an admin would see only their own contracts.

const EXPIRING_WINDOW_DAYS = 7;

export async function listSubscriptions({ status, page, limit, sort } = {}) {
  const query = {};
  if (status) query.status = status;

  const { skip, limit: lim, page: pg, sort: sortObj } = parsePagination({ page, limit, sort });
  const [items, total] = await Promise.all([
    AMCSubscription.find(query)
      .populate('user', 'name phone email')
      .populate('plan', 'name price')
      .sort(sortObj)
      .skip(skip)
      .limit(lim),
    AMCSubscription.countDocuments(query),
  ]);

  return { items:items.map(item => {
    const json = item.toJSON();
    return item.planSnapshot ? { ...json, plan:{ ...json.plan, ...json.planSnapshot } } : json;
  }), meta: paginationMeta({ page: pg, limit: lim, total }) };
}

/**
 * The four console tiles. Counted across every subscription rather than the
 * current page, so the figures don't change as the operator pages through.
 *
 * `totalSales` is the sum of the plan prices actually subscribed to — the
 * snapshot holds the price actually purchased. Legacy records fall back to the
 * linked plan. Unpaid checkouts are not sales or active contracts.
 */
export async function getSummary() {
  const expiringBefore = new Date();
  expiringBefore.setDate(expiringBefore.getDate() + EXPIRING_WINDOW_DAYS);

  const [salesRows, statusRows, planRows, expiringSoon] = await Promise.all([
    AMCSubscription.aggregate([
      { $match: { paid:true } },
      { $lookup: { from: 'amcplans', localField: 'plan', foreignField: '_id', as: 'planDoc' } },
      { $group: { _id: null, total: { $sum: { $ifNull: ['$planSnapshot.total', { $ifNull: ['$planSnapshot.price', { $ifNull: [{ $first: '$planDoc.price' }, 0] }] }] } } } },
    ]),
    AMCSubscription.aggregate([{ $match:{ paid:true } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    AMCSubscription.aggregate([
      { $match: { paid:true } },
      { $lookup: { from: 'amcplans', localField: 'plan', foreignField: '_id', as: 'planDoc' } },
      { $group: { _id: { $ifNull: ['$planSnapshot.name', { $first: '$planDoc.name' }] }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 1 },
    ]),
    AMCSubscription.countDocuments({ paid:true, status: { $ne: 'Expired' }, expiryDate: { $lte: expiringBefore, $gte: new Date() } }),
  ]);

  const byStatus = Object.fromEntries(statusRows.map((r) => [r._id, r.count]));

  return {
    totalSales: salesRows[0]?.total || 0,
    activeContracts: byStatus.Active || 0,
    // Null rather than a placeholder name when nothing has been sold yet.
    mostSoldPlan: planRows[0]?._id || null,
    expiringSoon,
    expiringWindowDays: EXPIRING_WINDOW_DAYS,
  };
}

// ── Phase 5: Complete 14-Metric AMC Dashboard, Reports & CSV Export ──────────

const DAY_MS = 24 * 60 * 60 * 1000;
const escRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Neutralize spreadsheet formula injection and escape RFC-4180 CSV cells. */
export function csvCell(value) {
  const raw = value == null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Build MongoDB match filters for paid AMC subscriptions from query params. */
export function buildSubscriptionFilter({ from, to, city, pincode, planId } = {}) {
  const match = { paid: true };
  if (from || to) {
    const range = {};
    if (from) {
      const d = new Date(from);
      if (!Number.isNaN(d.getTime())) range.$gte = d;
    }
    if (to) {
      const d = new Date(to);
      if (!Number.isNaN(d.getTime())) {
        // Include entire end date when passed as YYYY-MM-DD.
        if (String(to).length <= 10) d.setUTCHours(23, 59, 59, 999);
        range.$lte = d;
      }
    }
    if (Object.keys(range).length) {
      match.$and = [...(match.$and || []), { $or: [{ paidAt: range }, { paidAt: null, createdAt: range }] }];
    }
  }
  if (city && String(city).trim()) {
    const rx = new RegExp(`^${escRegex(String(city).trim())}$`, 'i');
    match.$and = [...(match.$and || []), { $or: [{ serviceCity: rx }, { 'address.city': rx }] }];
  }
  if (pincode && String(pincode).trim()) {
    const pin = String(pincode).replace(/\D/g, '').slice(0, 6);
    if (pin) match.$and = [...(match.$and || []), { $or: [{ pincode: pin }, { 'address.pincode': pin }] }];
  }
  if (planId && mongoose.isValidObjectId(planId)) {
    match.plan = new mongoose.Types.ObjectId(String(planId));
  }
  return match;
}

const REVENUE_EXPR = {
  $ifNull: [
    '$planSnapshot.total',
    { $ifNull: ['$planSnapshot.price', { $ifNull: [{ $first: '$planDoc.price' }, 0] }] },
  ],
};

/**
 * Computes all 14 AMC v2 KPIs & breakdowns using real MongoDB aggregations.
 */
export async function buildAmcReport(filters = {}) {
  const now = new Date();
  const in7 = new Date(now.getTime() + 7 * DAY_MS);
  const in15 = new Date(now.getTime() + 15 * DAY_MS);
  const in30 = new Date(now.getTime() + 30 * DAY_MS);

  const subMatch = buildSubscriptionFilter(filters);
  const hasSubFilters = Boolean(filters.from || filters.to || filters.city || filters.pincode || filters.planId);

  const [
    subSummaryRows,
    packageSales,
    citySales,
    pincodeSales,
    plansList,
    filteredSubIds,
  ] = await Promise.all([
    AMCSubscription.aggregate([
      { $match: subMatch },
      { $lookup: { from: 'amcplans', localField: 'plan', foreignField: '_id', as: 'planDoc' } },
      { $addFields: { _rev: REVENUE_EXPR } },
      {
        $group: {
          _id: null,
          totalSubscriptions: { $sum: 1 },
          activeSubscriptions: { $sum: { $cond: [{ $in: ['$status', ['Active', 'Expiring Soon']] }, 1, 0] } },
          expiredSubscriptions: { $sum: { $cond: [{ $eq: ['$status', 'Expired'] }, 1, 0] } },
          expiringIn30Days: {
            $sum: {
              $cond: [
                { $and: [{ $in: ['$status', ['Active', 'Expiring Soon']] }, { $gte: ['$expiryDate', now] }, { $lte: ['$expiryDate', in30] }] },
                1, 0,
              ],
            },
          },
          expiringIn15Days: {
            $sum: {
              $cond: [
                { $and: [{ $in: ['$status', ['Active', 'Expiring Soon']] }, { $gte: ['$expiryDate', now] }, { $lte: ['$expiryDate', in15] }] },
                1, 0,
              ],
            },
          },
          expiringIn7Days: {
            $sum: {
              $cond: [
                { $and: [{ $in: ['$status', ['Active', 'Expiring Soon']] }, { $gte: ['$expiryDate', now] }, { $lte: ['$expiryDate', in7] }] },
                1, 0,
              ],
            },
          },
          totalRevenue: { $sum: '$_rev' },
          renewalRevenue: { $sum: { $cond: [{ $eq: ['$isRenewal', true] }, '$_rev', 0] } },
          renewalCount: { $sum: { $cond: [{ $eq: ['$isRenewal', true] }, 1, 0] } },
        },
      },
    ]),
    AMCSubscription.aggregate([
      { $match: subMatch },
      { $lookup: { from: 'amcplans', localField: 'plan', foreignField: '_id', as: 'planDoc' } },
      { $addFields: { _rev: REVENUE_EXPR, _name: { $ifNull: ['$planSnapshot.name', { $first: '$planDoc.name' }] } } },
      { $group: { _id: { $ifNull: ['$_name', 'Unknown Plan'] }, count: { $sum: 1 }, revenue: { $sum: '$_rev' }, renewals: { $sum: { $cond: [{ $eq: ['$isRenewal', true] }, 1, 0] } } } },
      { $sort: { revenue: -1, count: -1 } },
      { $limit: 50 },
    ]),
    AMCSubscription.aggregate([
      { $match: subMatch },
      { $lookup: { from: 'amcplans', localField: 'plan', foreignField: '_id', as: 'planDoc' } },
      { $addFields: { _rev: REVENUE_EXPR, _cityRaw: { $trim: { input: { $ifNull: ['$serviceCity', { $ifNull: ['$address.city', ''] }] } } } } },
      { $group: { _id: { $cond: [{ $eq: ['$_cityRaw', ''] }, 'unspecified', { $toLower: '$_cityRaw' }] }, label: { $first: { $cond: [{ $eq: ['$_cityRaw', ''] }, 'Unspecified', '$_cityRaw'] } }, count: { $sum: 1 }, revenue: { $sum: '$_rev' } } },
      { $project: { _id: '$label', count: 1, revenue: 1 } },
      { $sort: { revenue: -1, count: -1 } },
      { $limit: 50 },
    ]),
    AMCSubscription.aggregate([
      { $match: subMatch },
      { $lookup: { from: 'amcplans', localField: 'plan', foreignField: '_id', as: 'planDoc' } },
      { $addFields: { _rev: REVENUE_EXPR, _pin: { $ifNull: ['$pincode', { $ifNull: ['$address.pincode', 'Unspecified'] }] } } },
      { $group: { _id: { $cond: [{ $eq: ['$_pin', ''] }, 'Unspecified', '$_pin'] }, count: { $sum: 1 }, revenue: { $sum: '$_rev' } } },
      { $sort: { revenue: -1, count: -1 } },
      { $limit: 50 },
    ]),
    AMCPlan.find().select('_id name').sort({ name: 1 }).lean(),
    hasSubFilters ? AMCSubscription.find(subMatch).select('_id').lean() : Promise.resolve(null),
  ]);

  const visitMatch = hasSubFilters
    ? { subscription: { $in: (filteredSubIds || []).map((s) => s._id) } }
    : {};

  const [visitSummaryRows, partnerRows] = await Promise.all([
    AMCVisit.aggregate([
      { $match: visitMatch },
      {
        $group: {
          _id: null,
          upcomingJobs: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'Scheduled'] }, { $gte: ['$scheduledDate', now] }] }, 1, 0] } },
          pendingJobs: { $sum: { $cond: [{ $in: ['$status', ['Ticket Pending', 'Assigned', 'Pending Approval']] }, 1, 0] } },
          completedJobs: { $sum: { $cond: [{ $eq: ['$status', 'Completed'] }, 1, 0] } },
          totalPartnerPayout: {
            $sum: { $cond: [{ $in: ['$payoutStatus', ['Approved', 'Paid']] }, { $ifNull: ['$partnerPayoutAmount', 0] }, 0] },
          },
          pendingPartnerPayout: {
            $sum: { $cond: [{ $in: ['$payoutStatus', ['Pending Approval', 'On Hold']] }, { $ifNull: ['$partnerPayoutAmount', 0] }, 0] },
          },
        },
      },
    ]),
    AMCVisit.aggregate([
      { $match: { ...visitMatch, serviceProvider: { $ne: null } } },
      { $lookup: { from: 'serviceproviders', localField: 'serviceProvider', foreignField: '_id', as: 'sp' } },
      {
        $group: {
          _id: '$serviceProvider',
          name: { $first: { $ifNull: [{ $first: '$sp.name' }, 'Partner'] } },
          phone: { $first: { $ifNull: [{ $first: '$sp.phone' }, ''] } },
          totalJobs: { $sum: 1 },
          completedJobs: { $sum: { $cond: [{ $eq: ['$status', 'Completed'] }, 1, 0] } },
          pendingJobs: { $sum: { $cond: [{ $in: ['$status', ['Ticket Pending', 'Assigned', 'Pending Approval']] }, 1, 0] } },
          approvedPayout: { $sum: { $cond: [{ $in: ['$payoutStatus', ['Approved', 'Paid']] }, { $ifNull: ['$partnerPayoutAmount', 0] }, 0] } },
          pendingPayout: { $sum: { $cond: [{ $in: ['$payoutStatus', ['Pending Approval', 'On Hold']] }, { $ifNull: ['$partnerPayoutAmount', 0] }, 0] } },
        },
      },
      { $sort: { completedJobs: -1, totalJobs: -1 } },
      { $limit: 50 },
    ]),
  ]);

  const s = subSummaryRows[0] || {};
  const v = visitSummaryRows[0] || {};
  const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;

  return {
    kpis: {
      totalSubscriptions: s.totalSubscriptions || 0,
      activeSubscriptions: s.activeSubscriptions || 0,
      expiringIn30Days: s.expiringIn30Days || 0,
      expiringIn15Days: s.expiringIn15Days || 0,
      expiringIn7Days: s.expiringIn7Days || 0,
      totalRevenue: round2(s.totalRevenue),
      upcomingJobs: v.upcomingJobs || 0,
      pendingJobs: v.pendingJobs || 0,
      completedJobs: v.completedJobs || 0,
      totalPartnerPayout: round2(v.totalPartnerPayout),
      pendingPartnerPayout: round2(v.pendingPartnerPayout),
      expiredSubscriptions: s.expiredSubscriptions || 0,
      renewalRevenue: round2(s.renewalRevenue),
      renewalCount: s.renewalCount || 0,
    },
    packageSales: packageSales.map((r) => ({ name: r._id, count: r.count, renewals: r.renewals, revenue: round2(r.revenue) })),
    citySales: citySales.map((r) => ({ city: r._id, count: r.count, revenue: round2(r.revenue) })),
    pincodeSales: pincodeSales.map((r) => ({ pincode: r._id, count: r.count, revenue: round2(r.revenue) })),
    partnerJobs: partnerRows.map((r) => ({
      id: String(r._id),
      name: r.name,
      phone: r.phone,
      totalJobs: r.totalJobs,
      completedJobs: r.completedJobs,
      pendingJobs: r.pendingJobs,
      approvedPayout: round2(r.approvedPayout),
      pendingPayout: round2(r.pendingPayout),
    })),
    plans: plansList.map((p) => ({ id: String(p._id), name: p.name })),
    generatedAt: now.toISOString(),
  };
}

/** Generates a formula-safe CSV export of filtered paid AMC subscriptions. */
export async function exportAmcReportCsv(filters = {}) {
  const subMatch = buildSubscriptionFilter(filters);
  const subs = await AMCSubscription.find(subMatch)
    .populate('user', 'name phone')
    .populate('plan', 'name price')
    .sort({ paidAt: -1, createdAt: -1 })
    .limit(5000)
    .lean();

  const headers = [
    'AMC Number',
    'Paid Date',
    'Customer Name',
    'Customer Phone',
    'Plan Name',
    'Plan Type',
    'Brand',
    'Appliance',
    'Units',
    'City',
    'PIN Code',
    'Status',
    'Is Renewal',
    'Amount (INR)',
    'Visits Completed',
    'Visits Total',
    'Start Date',
    'Expiry Date',
  ];

  const fmtDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
  const lines = [headers.map(csvCell).join(',')];

  for (const s of subs) {
    const amount = s.planSnapshot?.total ?? s.planSnapshot?.price ?? s.plan?.price ?? 0;
    const completed = Math.max(0, Number(s.visitsTotal || 0) - Number(s.visitsRemaining || 0));
    lines.push([
      s.humanId || String(s._id),
      fmtDate(s.paidAt || s.createdAt),
      s.contact?.name || s.user?.name || '',
      s.contact?.phone || s.user?.phone || '',
      s.planSnapshot?.name || s.plan?.name || '',
      s.planSnapshot?.planType || 'single',
      s.brand || '',
      s.applianceCategory || '',
      s.units || 1,
      s.serviceCity || s.address?.city || '',
      s.pincode || s.address?.pincode || '',
      s.status || '',
      s.isRenewal ? 'Yes' : 'No',
      amount,
      completed,
      s.visitsTotal || 0,
      fmtDate(s.startDate),
      fmtDate(s.expiryDate),
    ].map(csvCell).join(','));
  }

  return lines.join('\r\n');
}
