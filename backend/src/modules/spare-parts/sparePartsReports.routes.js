import { Router } from 'express';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { ok } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { SparePartCatalog } from '../super-admin/sparePartCatalog.model.js';
import { ServiceProviderInventoryItem } from '../service-provider/serviceProviderInventoryItem.model.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { PartnerSecurityDeposit } from './partnerSecurityDeposit.model.js';
import { PartnerStockOrder } from './partnerStockOrder.model.js';
import { PartnerStockLedger } from './partnerStockLedger.model.js';
import { PartnerWalletTransaction } from './partnerWalletTransaction.model.js';

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    next(err);
  }
};

export const adminSparePartsReportsRouter = Router();
adminSparePartsReportsRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess('inv_reports'));

adminSparePartsReportsRouter.get('/summary', wrap(async (_req, res) => {
  const [
    centralAgg,
    depositAgg,
    heldItems,
    orderStatusAgg,
    walletAgg,
    recentLedger,
  ] = await Promise.all([
    SparePartCatalog.aggregate([
      {
        $group: {
          _id: null,
          totalSkus: { $sum: 1 },
          totalUnits: { $sum: { $max: ['$stock', 0] } },
          costValue: { $sum: { $multiply: ['$costPrice', { $max: ['$stock', 0] }] } },
          supplyValue: { $sum: { $multiply: [{ $ifNull: ['$partnerSupplyPrice', 0] }, { $max: ['$stock', 0] }] } },
        },
      },
    ]),
    PartnerSecurityDeposit.aggregate([
      {
        $group: {
          _id: null,
          totalDeposits: { $sum: '$depositAmount' },
          totalApprovedLimit: { $sum: '$approvedStockLimit' },
          verifiedAccounts: { $sum: { $cond: [{ $eq: ['$status', 'Verified'] }, 1, 0] } },
        },
      },
    ]),
    ServiceProviderInventoryItem.find({ qty: { $gt: 0 } }).select('qty supplyPrice price').lean(),
    PartnerStockOrder.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 }, value: { $sum: '$totalSupplyValue' } } },
    ]),
    PartnerWalletTransaction.aggregate([
      { $group: { _id: '$type', count: { $sum: 1 }, total: { $sum: '$amount' } } },
    ]),
    PartnerStockLedger.find({})
      .sort({ createdAt: -1 })
      .limit(20)
      .populate('serviceProvider', 'name humanId')
      .lean(),
  ]);

  const partnerHeldUnits = heldItems.reduce((s, i) => s + Number(i.qty || 0), 0);
  const partnerHeldValue = round2(heldItems.reduce((s, i) => s + Number(i.qty || 0) * Number(i.supplyPrice || i.price || 0), 0));
  const walletByType = Object.fromEntries(walletAgg.map((w) => [w._id, { count: w.count, total: round2(w.total) }]));
  const ordersByStatus = Object.fromEntries(orderStatusAgg.map((o) => [o._id, { count: o.count, value: round2(o.value) }]));

  ok(res, {
    central: {
      totalSkus: centralAgg[0]?.totalSkus || 0,
      totalUnits: centralAgg[0]?.totalUnits || 0,
      costValue: round2(centralAgg[0]?.costValue || 0),
      supplyValue: round2(centralAgg[0]?.supplyValue || 0),
    },
    deposits: {
      totalDeposits: round2(depositAgg[0]?.totalDeposits || 0),
      totalApprovedLimit: round2(depositAgg[0]?.totalApprovedLimit || 0),
      verifiedAccounts: depositAgg[0]?.verifiedAccounts || 0,
    },
    partnerStock: {
      heldUnits: partnerHeldUnits,
      heldSupplyValue: partnerHeldValue,
    },
    ordersByStatus,
    wallet: {
      servicePayout: walletByType.SERVICE_PAYOUT || { count: 0, total: 0 },
      sparePartsIncentive: walletByType.SPARE_PARTS_INCENTIVE || { count: 0, total: 0 },
    },
    recentLedger: recentLedger.map((l) => ({
      id: String(l._id),
      partnerName: l.serviceProvider?.name || 'Partner',
      partnerId: l.serviceProvider?.humanId || '',
      partName: l.partName,
      sku: l.sku || '',
      type: l.type,
      qtyChange: l.qtyChange,
      qtyAfter: l.qtyAfter,
      valueChange: round2(l.valueChange),
      referenceId: l.referenceId || '',
      createdAt: l.createdAt,
    })),
  });
}));

adminSparePartsReportsRouter.get('/wallet-transactions', wrap(async (req, res) => {
  const { page, limit, skip } = parsePagination({ page: req.query.page, limit: req.query.limit || 25 });
  const filter = {};
  if (req.query.type && ['SERVICE_PAYOUT', 'SPARE_PARTS_INCENTIVE'].includes(req.query.type)) {
    filter.type = req.query.type;
  }
  if (req.query.search && req.query.search.trim()) {
    const rx = new RegExp(escapeRegex(req.query.search.trim()), 'i');
    const partners = await ServiceProvider.find({ $or: [{ name: rx }, { humanId: rx }, { phone: rx }] }).select('_id').limit(200).lean();
    filter.$or = [
      { referenceId: rx },
      { sku: rx },
      { partName: rx },
      ...(partners.length ? [{ serviceProvider: { $in: partners.map((p) => p._id) } }] : []),
    ];
  }
  const [rows, total] = await Promise.all([
    PartnerWalletTransaction.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('serviceProvider', 'name humanId phone')
      .lean(),
    PartnerWalletTransaction.countDocuments(filter),
  ]);
  ok(
    res,
    rows.map((r) => ({
      id: String(r._id),
      type: r.type,
      partnerName: r.serviceProvider?.name || 'Partner',
      partnerId: r.serviceProvider?.humanId || '',
      referenceId: r.referenceId || '',
      sku: r.sku || '',
      partName: r.partName || '',
      baseAmountExGst: round2(r.baseAmountExGst),
      incentivePercent: Number(r.incentivePercent || 0),
      amount: round2(r.amount),
      balanceAfter: round2(r.balanceAfter),
      description: r.description || '',
      createdAt: r.createdAt,
    })),
    paginationMeta({ page, limit, total }),
  );
}));

export const providerWalletTxnRouter = Router();

providerWalletTxnRouter.get('/', wrap(async (req, res) => {
  const { page, limit, skip } = parsePagination({ page: req.query.page, limit: req.query.limit || 25 });
  const filter = { serviceProvider: req.serviceProvider._id };
  if (req.query.type && ['SERVICE_PAYOUT', 'SPARE_PARTS_INCENTIVE'].includes(req.query.type)) {
    filter.type = req.query.type;
  }
  const [rows, total] = await Promise.all([
    PartnerWalletTransaction.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    PartnerWalletTransaction.countDocuments(filter),
  ]);
  ok(
    res,
    rows.map((r) => ({
      id: String(r._id),
      type: r.type,
      referenceId: r.referenceId || '',
      sku: r.sku || '',
      partName: r.partName || '',
      baseAmountExGst: round2(r.baseAmountExGst),
      incentivePercent: Number(r.incentivePercent || 0),
      amount: round2(r.amount),
      balanceAfter: round2(r.balanceAfter),
      description: r.description || '',
      createdAt: r.createdAt,
    })),
    paginationMeta({ page, limit, total }),
  );
}));
