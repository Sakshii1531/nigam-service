import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

export const STOCK_ORDER_STATUSES = Object.freeze([
  'Pending',
  'Approved',
  'Packed',
  'Dispatched',
  'Delivered',
  'Rejected',
  'Cancelled',
]);

const stockOrderItemSchema = new mongoose.Schema(
  {
    part: { type: mongoose.Schema.Types.ObjectId, ref: 'SparePartCatalog', required: true },
    sku: { type: String, default: '' },
    hsnCode: { type: String, default: '' },
    name: { type: String, required: true },
    qty: { type: Number, required: true, min: 1 },
    // Frozen snapshot at order time (never shifts if admin edits price later).
    partnerSupplyPrice: { type: Number, required: true, min: 0 },
    customerPriceExGst: { type: Number, default: 0 },
    gstPercent: { type: Number, default: 18 },
    gstInclusive: { type: Boolean, default: false },
    incentivePercent: { type: Number, default: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const partnerStockOrderSchema = new mongoose.Schema(
  {
    serviceProvider: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProvider', required: true, index: true },
    items: { type: [stockOrderItemSchema], default: [] },
    totalSupplyValue: { type: Number, required: true, min: 0 },
    status: { type: String, enum: STOCK_ORDER_STATUSES, default: 'Pending', index: true },
    courier: { type: String, trim: true, default: '' },
    trackingNumber: { type: String, trim: true, default: '' },
    dispatchNote: { type: String, trim: true, default: '' },
    rejectionReason: { type: String, trim: true, default: '' },
    events: {
      type: [
        new mongoose.Schema(
          {
            action: { type: String, required: true },
            at: { type: Date, default: Date.now },
            actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
            note: { type: String, default: '' },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { timestamps: true },
);

applyStandardPlugins(partnerStockOrderSchema, { prefix: 'STK' });

export const PartnerStockOrder =
  mongoose.models.PartnerStockOrder || mongoose.model('PartnerStockOrder', partnerStockOrderSchema);
