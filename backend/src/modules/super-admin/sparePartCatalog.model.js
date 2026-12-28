import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
import { ID_PREFIXES } from '../../config/constants.js';

// Platform-wide spare-part pricing catalog (cost + markup model), distinct from a
// given service provider's own ServiceProviderInventoryItem stock. Detailed
// in docs/master-catalogue Phase 21: pictures, description, what it fits,
// specifications, warranty, storage bin and a stock-movement history
// (SparePartStockMovement).

export const PART_UNITS = Object.freeze(['piece', 'set', 'pair', 'metre', 'litre', 'kg', 'roll']);
export const INCENTIVE_SLABS = Object.freeze([10, 15, 20, 25, 30]);

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

const sparePartCatalogSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    brand: String,
    // Strictly separate database fields: unique internal SKU vs manufacturer part code vs HSN code.
    sku: { type: String, trim: true, uppercase: true, sparse: true, unique: true },
    code: String, // manufacturer part number
    // Main appliance (a Master Catalogue category key) — what a partner's job
    // on that appliance lists this part under.
    category: String,
    // Optional subcategory under the main appliance (e.g. "Split AC" under "AC").
    subcategory: { type: String, trim: true, default: '', index: true },
    // Other appliances / brands / models the part also fits.
    compatibleCategories: { type: [String], default: [] },
    compatibleBrands: { type: [String], default: [] },
    compatibleModels: { type: [String], default: [] },
    description: { type: String, default: '' },
    images: { type: [String], default: [] },
    specifications: {
      type: [new mongoose.Schema({ label: { type: String, required: true }, value: { type: String, required: true } }, { _id: false })],
      default: [],
    },
    unit: { type: String, enum: PART_UNITS, default: 'piece' },
    warrantyMonths: { type: Number, default: 0 },
    costPrice: { type: Number, required: true }, // NCC internal purchase cost only
    markupPercent: { type: Number, default: 0 },
    // Partner Supply Price — used to calculate Partner Stock Limit & held stock value.
    partnerSupplyPrice: { type: Number, default: 0, min: 0 },
    // Customer Price / MRP (both are the same per client spec). When null on legacy rows,
    // falls back to costPrice + markupPercent so existing parts keep working unchanged.
    customerPrice: { type: Number, default: null, min: 0 },
    gstPercent: { type: Number, default: 18 },
    gstInclusive: { type: Boolean, default: false },
    // Partner incentive (%) — preset slabs or any custom 0–100% value, calculated
    // strictly on Customer Selling Price (Ex-GST).
    incentivePercent: { type: Number, min: 0, max: 100, default: 10 },
    hsnCode: { type: String, trim: true },
    stock: { type: Number, default: 0 },
    // Re-order controls. The console rendered a fixed "Authorized Distributor:
    // Nigam Spares Ltd / 2-3 business days" block for every part; these are the
    // fields that make that panel say something true, per part.
    reorderThreshold: { type: Number, default: 5 },
    supplier: String,
    leadTimeDays: Number,
    storageLocation: { type: String, default: '' }, // warehouse bin / rack, e.g. "Rack B-3"
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

// retailPrice stays the single source for existing callers: uses explicit
// customerPrice (= MRP) when set, otherwise falls back to legacy cost + markup.
sparePartCatalogSchema.virtual('retailPrice').get(function retailPrice() {
  if (this.customerPrice != null && this.customerPrice > 0) return round2(this.customerPrice);
  return round2(this.costPrice + (this.costPrice * this.markupPercent) / 100);
});
sparePartCatalogSchema.virtual('customerPriceExGst').get(function customerPriceExGst() {
  const base = this.retailPrice;
  const rate = Math.max(0, Number(this.gstPercent ?? 18));
  return this.gstInclusive ? round2(base / (1 + rate / 100)) : round2(base);
});
sparePartCatalogSchema.virtual('customerPriceIncGst').get(function customerPriceIncGst() {
  const base = this.retailPrice;
  const rate = Math.max(0, Number(this.gstPercent ?? 18));
  return this.gstInclusive ? round2(base) : round2(base * (1 + rate / 100));
});
sparePartCatalogSchema.virtual('incentiveAmount').get(function incentiveAmount() {
  const pct = Number(this.incentivePercent || 0);
  return round2((this.customerPriceExGst * pct) / 100);
});
sparePartCatalogSchema.virtual('marginPerUnit').get(function marginPerUnit() {
  return round2(this.customerPriceExGst - Number(this.costPrice || 0));
});
sparePartCatalogSchema.virtual('stockValue').get(function stockValue() {
  return this.costPrice * Math.max(0, this.stock);
});
sparePartCatalogSchema.virtual('imageUrl').get(function imageUrl() {
  return this.images?.[0] || null;
});
sparePartCatalogSchema.virtual('status').get(function status() {
  if (this.stock <= 0) return 'Out of Stock';
  if (this.stock <= (this.reorderThreshold ?? 5)) return 'Low Stock';
  return 'In Stock';
});

applyStandardPlugins(sparePartCatalogSchema, { prefix: ID_PREFIXES.SKU });

export const SparePartCatalog = mongoose.models.SparePartCatalog || mongoose.model('SparePartCatalog', sparePartCatalogSchema);
