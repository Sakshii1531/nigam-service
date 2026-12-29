import { SparePartCatalog, INCENTIVE_SLABS } from './sparePartCatalog.model.js';
import { SparePartSubcategory } from './sparePartSubcategory.model.js';
import { SparePartStockMovement } from './sparePartStockMovement.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';

// Super Admin → Inventory Management (docs/master-catalogue Phase 21). Every
// change to a part's stock writes a SparePartStockMovement, so the detail
// page can show exactly how the current number came about.

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function listSpareParts({ page, limit, sort, search, category, subcategory, incentivePercent, brand, stock, status } = {}) {
  const query = {};
  const extraAnd = [];
  if (category) extraAnd.push({ $or: [{ category }, { compatibleCategories: category }] });
  if (subcategory) query.subcategory = subcategory;
  if (incentivePercent !== undefined && incentivePercent !== '') {
    if (incentivePercent === 'custom') {
      // Legacy docs omit incentivePercent (defaulting to 10% in schema), so require
      // an explicit stored value outside preset slabs.
      query.incentivePercent = { $exists: true, $ne: null, $nin: INCENTIVE_SLABS };
    } else if (Number(incentivePercent) === 10) {
      extraAnd.push({
        $or: [
          { incentivePercent: 10 },
          { incentivePercent: { $exists: false } },
          { incentivePercent: null },
        ],
      });
    } else {
      query.incentivePercent = Number(incentivePercent);
    }
  }
  if (brand) query.brand = new RegExp(`^${escapeRegex(brand)}$`, 'i');
  if (status) query.isActive = status === 'active';
  if (stock === 'out') query.stock = { $lte: 0 };
  if (stock === 'in') query.$expr = { $gt: ['$stock', { $ifNull: ['$reorderThreshold', 5] }] };
  if (stock === 'low') query.$expr = { $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', { $ifNull: ['$reorderThreshold', 5] }] }] };
  if (search) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    extraAnd.push({ $or: [{ name: rx }, { sku: rx }, { code: rx }, { hsnCode: rx }, { brand: rx }, { subcategory: rx }, { humanId: rx }, { compatibleModels: rx }] });
  }
  if (extraAnd.length === 1) Object.assign(query, extraAnd[0]);
  else if (extraAnd.length > 1) query.$and = extraAnd;
  const { skip, limit: lim, page: pg, sort: sortObj } = parsePagination({ page, limit, sort });
  const [items, total, summary] = await Promise.all([
    SparePartCatalog.find(query).sort(sortObj).skip(skip).limit(lim),
    SparePartCatalog.countDocuments(query),
    inventorySummary(),
  ]);
  return { items, meta: { ...paginationMeta({ page: pg, limit: lim, total }), summary } };
}

/** Whole-catalogue figures for the Inventory header cards. */
async function inventorySummary() {
  const [row] = await SparePartCatalog.aggregate([
    {
      $group: {
        _id: null,
        parts: { $sum: 1 },
        units: { $sum: { $max: ['$stock', 0] } },
        stockValue: { $sum: { $multiply: ['$costPrice', { $max: ['$stock', 0] }] } },
        outOfStock: { $sum: { $cond: [{ $lte: ['$stock', 0] }, 1, 0] } },
        lowStock: {
          $sum: { $cond: [{ $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', { $ifNull: ['$reorderThreshold', 5] }] }] }, 1, 0] },
        },
      },
    },
  ]);
  const { _id, ...rest } = row || { parts: 0, units: 0, stockValue: 0, outOfStock: 0, lowStock: 0 };
  return rest;
}

async function findOr404(id) {
  const part = await SparePartCatalog.findById(id);
  if (!part) throw new ApiError(404, 'Spare part not found');
  return part;
}

function recordMovement(part, { type, quantity, reason, userId }) {
  return SparePartStockMovement.create({ part: part._id, type, quantity, stockAfter: part.stock, reason, user: userId || null });
}

const mapMovement = (m) => ({
  id: String(m._id),
  type: m.type,
  quantity: m.quantity,
  stockAfter: m.stockAfter,
  reason: m.reason,
  by: m.user?.name || m.user?.email || null,
  createdAt: m.createdAt,
});

export async function listSparePartMovements(id, query = {}) {
  await findOr404(id);
  const { page, limit, skip } = parsePagination({ page: query.page, limit: query.limit || 25 });
  const [rows, total] = await Promise.all([
    SparePartStockMovement.find({ part: id }).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('user', 'name email').lean(),
    SparePartStockMovement.countDocuments({ part: id }),
  ]);
  return { items: rows.map(mapMovement), meta: paginationMeta({ page, limit, total }) };
}

export async function getSparePart(id, query = {}) {
  const part = await findOr404(id);
  const { page, limit, skip } = parsePagination({ page: query.page, limit: query.limit || 25 });
  const [movements, total] = await Promise.all([
    SparePartStockMovement.find({ part: part._id }).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('user', 'name email').lean(),
    SparePartStockMovement.countDocuments({ part: part._id }),
  ]);
  return {
    ...part.toJSON(),
    movements: movements.map(mapMovement),
    movementsMeta: paginationMeta({ page, limit, total }),
  };
}

function skuPrefixFromCategory(category) {
  const cleaned = String(category || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim();
  if (!cleaned) return 'PART';
  const firstWord = cleaned.split(/\s+/)[0] || 'PART';
  return firstWord.slice(0, 6);
}

async function generateUniqueSku(category, attemptOffset = 0) {
  const prefix = `NCC-${skuPrefixFromCategory(category)}-`;
  const regex = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`);
  const existing = await SparePartCatalog.find({ sku: regex }).select('sku').lean();
  let maxSeq = 0;
  for (const doc of existing) {
    const match = String(doc.sku || '').match(regex);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextSeq = maxSeq + 1 + attemptOffset;
  return `${prefix}${String(nextSeq).padStart(3, '0')}`;
}

export async function createSparePart(data, userId) {
  const payload = { ...data };
  let part;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    payload.sku = await generateUniqueSku(payload.category, attempt);
    try {
      part = await SparePartCatalog.create(payload);
      break;
    } catch (err) {
      if (err?.code === 11000 && err?.keyPattern?.sku && attempt < 4) {
        continue;
      }
      throw err;
    }
  }
  if (part.stock > 0) await recordMovement(part, { type: 'OPENING', quantity: part.stock, reason: 'Opening stock', userId });
  return part;
}

const EDITABLE_FIELDS = [
  'name', 'brand', 'code', 'category', 'subcategory', 'compatibleCategories', 'compatibleBrands', 'compatibleModels',
  'description', 'images', 'specifications', 'unit', 'warrantyMonths', 'costPrice', 'markupPercent',
  'partnerSupplyPrice', 'customerPrice', 'gstPercent', 'gstInclusive', 'incentivePercent',
  'hsnCode', 'stock', 'reorderThreshold', 'supplier', 'leadTimeDays', 'storageLocation', 'isActive',
];

export async function updateSparePart(id, updates, userId) {
  const part = await findOr404(id);
  const before = part.stock;
  const payload = { ...updates };
  for (const field of EDITABLE_FIELDS) {
    if (payload[field] !== undefined) part[field] = payload[field];
  }
  if (!part.sku) {
    part.sku = await generateUniqueSku(part.category);
  }
  await part.save();
  if (part.stock !== before) {
    await recordMovement(part, { type: 'ADJUSTMENT', quantity: part.stock - before, reason: updates.stockReason || 'Edited in the part form', userId });
  }
  return part;
}

// ── Subcategories (Main Category → Subcategory → Part) ──────────────────────

export async function listSubcategories({ category, activeOnly } = {}) {
  const query = {};
  if (category) query.category = category;
  if (activeOnly === 'true' || activeOnly === true) query.isActive = true;
  return SparePartSubcategory.find(query).sort({ category: 1, sortOrder: 1, name: 1 }).lean();
}

export async function createSubcategory(data) {
  try {
    return await SparePartSubcategory.create(data);
  } catch (err) {
    if (err?.code === 11000) throw new ApiError(409, `Subcategory "${data.name}" already exists under ${data.category}.`);
    throw err;
  }
}

export async function updateSubcategory(subId, updates) {
  const doc = await SparePartSubcategory.findById(subId);
  if (!doc) throw new ApiError(404, 'Subcategory not found');
  Object.assign(doc, updates);
  try {
    await doc.save();
  } catch (err) {
    if (err?.code === 11000) throw new ApiError(409, `Subcategory "${doc.name}" already exists under ${doc.category}.`);
    throw err;
  }
  return doc;
}

export async function deleteSubcategory(subId) {
  const doc = await SparePartSubcategory.findById(subId);
  if (!doc) throw new ApiError(404, 'Subcategory not found');
  await doc.deleteOne();
  return { deleted: true, id: String(doc._id) };
}

/** Restock (+), issue (−) or adjust (±) with a reason — the stock history's main source. */
export async function changeStock(id, { type, quantity, reason }, userId) {
  const delta = type === 'ISSUE' ? -quantity : quantity;
  // Atomic, and never below zero.
  const part = await SparePartCatalog.findOneAndUpdate(
    { _id: id, ...(delta < 0 ? { stock: { $gte: -delta } } : {}) },
    { $inc: { stock: delta } },
    { new: true },
  );
  if (!part) {
    await findOr404(id);
    throw new ApiError(400, 'Not enough stock for that');
  }
  await recordMovement(part, { type, quantity: delta, reason, userId });
  return getSparePart(id);
}

export async function deleteSparePart(id) {
  const part = await findOr404(id);
  await part.deleteOne();
  await SparePartStockMovement.deleteMany({ part: part._id });
}
