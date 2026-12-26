import { SparePartCatalog } from '../super-admin/sparePartCatalog.model.js';
import { SparePartStockMovement } from '../super-admin/sparePartStockMovement.model.js';
import { ServiceProviderInventoryItem } from '../service-provider/serviceProviderInventoryItem.model.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { PartnerStockOrder } from './partnerStockOrder.model.js';
import { PartnerStockLedger } from './partnerStockLedger.model.js';
import { getPartnerDepositView } from './partnerDeposit.service.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { logAudit } from '../shared/auditLog.js';

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const OPEN_ORDER_STATUSES = ['Pending', 'Approved', 'Packed', 'Dispatched'];
const TRANSITIONS = {
  Pending: ['Approved', 'Rejected', 'Cancelled'],
  Approved: ['Packed', 'Cancelled'],
  Packed: ['Dispatched', 'Cancelled'],
  Dispatched: ['Delivered'],
};

async function openOrdersValue(serviceProviderId) {
  const [row] = await PartnerStockOrder.aggregate([
    { $match: { serviceProvider: serviceProviderId, status: { $in: OPEN_ORDER_STATUSES } } },
    { $group: { _id: null, total: { $sum: '$totalSupplyValue' } } },
  ]);
  return round2(row?.total || 0);
}

export async function listOrderableParts({ search = '', category = '' } = {}) {
  const query = { isActive: { $ne: false }, stock: { $gt: 0 }, partnerSupplyPrice: { $gt: 0 } };
  if (category) query.$or = [{ category }, { compatibleCategories: category }];
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    const text = [{ name: rx }, { sku: rx }, { brand: rx }, { subcategory: rx }];
    if (query.$or) {
      query.$and = [{ $or: query.$or }, { $or: text }];
      delete query.$or;
    } else query.$or = text;
  }
  const parts = await SparePartCatalog.find(query).sort({ name: 1 }).limit(100);
  return parts.map((p) => {
    const json = p.toJSON();
    return {
      id: String(p._id),
      sku: p.sku || p.humanId || '',
      hsnCode: p.hsnCode || '',
      name: p.name,
      brand: p.brand || '',
      category: p.category || '',
      subcategory: p.subcategory || '',
      imageUrl: json.imageUrl || null,
      stock: p.stock,
      partnerSupplyPrice: round2(p.partnerSupplyPrice || 0),
      customerPriceExGst: round2(json.customerPriceExGst ?? json.retailPrice ?? 0),
      gstPercent: Number(p.gstPercent ?? 18),
      gstInclusive: Boolean(p.gstInclusive),
      incentivePercent: Number(p.incentivePercent || 0),
    };
  });
}

export async function getPartnerCapacitySummary(serviceProviderId) {
  const view = await getPartnerDepositView(serviceProviderId);
  const reserved = await openOrdersValue(view.partner.id ? (await ServiceProvider.findById(serviceProviderId).select('_id'))._id : serviceProviderId);
  const orderableCapacity = view.canOrder ? round2(Math.max(0, view.availableOrderingCapacity - reserved)) : 0;
  return {
    ...view,
    openOrdersValue: reserved,
    orderableCapacity,
  };
}

export async function createStockOrder(serviceProviderId, rawItems, actorId) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new ApiError(400, 'Select at least one spare part to order.');
  }
  const summary = await getPartnerCapacitySummary(serviceProviderId);
  if (!summary.canOrder) {
    throw new ApiError(403, 'Security deposit must be verified before placing spare-part orders.');
  }

  const lineItems = [];
  for (const entry of rawItems) {
    const qty = Math.floor(Number(entry.qty || 0));
    if (qty <= 0) throw new ApiError(400, 'Quantity must be at least 1.');
    const part = await SparePartCatalog.findById(entry.partId);
    if (!part || part.isActive === false) throw new ApiError(404, 'One of the selected parts is no longer available.');
    if (part.stock < qty) throw new ApiError(400, `Only ${part.stock} unit(s) of "${part.name}" available in central stock.`);
    if (!part.partnerSupplyPrice || part.partnerSupplyPrice <= 0) {
      throw new ApiError(400, `"${part.name}" does not have a Partner Supply Price configured yet.`);
    }
    const json = part.toJSON();
    const supply = round2(part.partnerSupplyPrice);
    lineItems.push({
      part: part._id,
      sku: part.sku || part.humanId || '',
      hsnCode: part.hsnCode || '',
      name: part.name,
      qty,
      partnerSupplyPrice: supply,
      customerPriceExGst: round2(json.customerPriceExGst ?? json.retailPrice ?? 0),
      gstPercent: Number(part.gstPercent ?? 18),
      gstInclusive: Boolean(part.gstInclusive),
      incentivePercent: Number(part.incentivePercent || 0),
      lineTotal: round2(supply * qty),
    });
  }

  const totalSupplyValue = round2(lineItems.reduce((sum, i) => sum + i.lineTotal, 0));
  if (totalSupplyValue > summary.orderableCapacity) {
    throw new ApiError(
      400,
      `Order value (₹${totalSupplyValue}) exceeds your available ordering capacity (₹${summary.orderableCapacity}).`,
    );
  }

  const order = await PartnerStockOrder.create({
    serviceProvider: serviceProviderId,
    items: lineItems,
    totalSupplyValue,
    status: 'Pending',
    events: [{ action: 'order.placed', actor: actorId || null, note: `Placed for ₹${totalSupplyValue}` }],
  });

  await logAudit({
    user: actorId,
    action: `Spare Parts Stock Order placed: ${order.humanId} (₹${totalSupplyValue})`,
    type: 'System',
    entityType: 'PartnerStockOrder',
    entityId: order._id,
  });

  return order;
}

export async function listPartnerStockOrders(serviceProviderId) {
  return PartnerStockOrder.find({ serviceProvider: serviceProviderId }).sort({ createdAt: -1 }).limit(100);
}

export async function listPartnerStockLedger(serviceProviderId, query = {}) {
  const { page, limit, skip } = parsePagination({ page: query.page, limit: query.limit || 25 });
  const filter = { serviceProvider: serviceProviderId };
  const [items, total] = await Promise.all([
    PartnerStockLedger.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('actor', 'name email').lean(),
    PartnerStockLedger.countDocuments(filter),
  ]);
  return {
    items: items.map((i) => ({
      id: String(i._id),
      sku: i.sku || '',
      partName: i.partName,
      type: i.type,
      qtyChange: i.qtyChange,
      qtyAfter: i.qtyAfter,
      unitSupplyPrice: round2(i.unitSupplyPrice),
      valueChange: round2(i.valueChange),
      referenceType: i.referenceType,
      referenceId: i.referenceId,
      note: i.note,
      by: i.actor?.name || i.actor?.email || 'System',
      createdAt: i.createdAt,
    })),
    meta: paginationMeta({ page, limit, total }),
  };
}

export async function listAdminStockOrders(query = {}) {
  const { page, limit, skip } = parsePagination({ page: query.page, limit: query.limit || 25 });
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.search && query.search.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    const providers = await ServiceProvider.find({ $or: [{ name: rx }, { humanId: rx }, { phone: rx }] }).select('_id').limit(200).lean();
    filter.$or = [
      { humanId: rx },
      { trackingNumber: rx },
      { 'items.sku': rx },
      { 'items.name': rx },
      ...(providers.length ? [{ serviceProvider: { $in: providers.map((p) => p._id) } }] : []),
    ];
  }

  const [orders, total, countsAgg] = await Promise.all([
    PartnerStockOrder.find(filter)
      .populate('serviceProvider', 'name humanId phone serviceCityName')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    PartnerStockOrder.countDocuments(filter),
    PartnerStockOrder.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  const counts = Object.fromEntries(countsAgg.map((c) => [c._id, c.count]));
  return { items: orders, meta: { ...paginationMeta({ page, limit, total }), counts } };
}

export async function advanceStockOrder(orderId, { status, courier, trackingNumber, note, reason }, actorId) {
  const order = await PartnerStockOrder.findById(orderId);
  if (!order) throw new ApiError(404, 'Stock order not found');

  const allowed = TRANSITIONS[order.status] || [];
  if (!allowed.includes(status)) {
    throw new ApiError(409, `Cannot move order from "${order.status}" to "${status}".`);
  }

  if (status === 'Dispatched') {
    // Deduct central warehouse stock once at dispatch time.
    for (const item of order.items) {
      const updatedPart = await SparePartCatalog.findOneAndUpdate(
        { _id: item.part, stock: { $gte: item.qty } },
        { $inc: { stock: -item.qty } },
        { new: true },
      );
      if (!updatedPart) {
        throw new ApiError(400, `Insufficient central stock for "${item.name}" (${item.sku || 'no SKU'}).`);
      }
      await SparePartStockMovement.create({
        part: updatedPart._id,
        type: 'ISSUE',
        quantity: -item.qty,
        stockAfter: updatedPart.stock,
        reason: `Dispatched to partner for stock order ${order.humanId}`,
        user: actorId || null,
      });
    }
    if (courier !== undefined) order.courier = courier;
    if (trackingNumber !== undefined) order.trackingNumber = trackingNumber;
    if (note !== undefined) order.dispatchNote = note;
  }

  if (status === 'Delivered') {
    // Credit partner's NCC-issued inventory + immutable stock ledger.
    for (const item of order.items) {
      const existing = await ServiceProviderInventoryItem.findOne({
        serviceProvider: order.serviceProvider,
        $or: [{ part: item.part }, ...(item.sku ? [{ sku: item.sku }] : [])],
      });
      let inv;
      if (existing) {
        existing.qty = Number(existing.qty || 0) + item.qty;
        existing.part = item.part;
        existing.sku = item.sku || existing.sku;
        existing.hsnCode = item.hsnCode || existing.hsnCode;
        existing.supplyPrice = item.partnerSupplyPrice;
        existing.customerPrice = item.customerPriceExGst;
        existing.price = item.customerPriceExGst;
        existing.gstPercent = item.gstPercent;
        existing.gstInclusive = item.gstInclusive;
        existing.incentivePercent = item.incentivePercent;
        inv = await existing.save();
      } else {
        inv = await ServiceProviderInventoryItem.create({
          serviceProvider: order.serviceProvider,
          part: item.part,
          name: item.name,
          sku: item.sku,
          hsnCode: item.hsnCode,
          qty: item.qty,
          price: item.customerPriceExGst,
          supplyPrice: item.partnerSupplyPrice,
          customerPrice: item.customerPriceExGst,
          gstPercent: item.gstPercent,
          gstInclusive: item.gstInclusive,
          incentivePercent: item.incentivePercent,
        });
      }
      await PartnerStockLedger.create({
        serviceProvider: order.serviceProvider,
        part: item.part,
        sku: item.sku,
        partName: item.name,
        type: 'DISPATCH_IN',
        qtyChange: item.qty,
        qtyAfter: inv.qty,
        unitSupplyPrice: item.partnerSupplyPrice,
        valueChange: round2(item.qty * item.partnerSupplyPrice),
        referenceType: 'stock_order',
        referenceId: order.humanId,
        note: `Received from ${order.humanId}`,
        actor: actorId || null,
      });
    }
  }

  if (status === 'Rejected' && reason) order.rejectionReason = reason;
  order.status = status;
  order.events.push({
    action: `order.${status.toLowerCase()}`,
    actor: actorId || null,
    note: reason || note || (trackingNumber ? `Tracking: ${trackingNumber}` : ''),
  });
  await order.save();

  await logAudit({
    user: actorId,
    action: `Spare Parts Stock Order ${order.humanId} → ${status}`,
    type: 'System',
    entityType: 'PartnerStockOrder',
    entityId: order._id,
  });

  return order.populate('serviceProvider', 'name humanId phone serviceCityName');
}
