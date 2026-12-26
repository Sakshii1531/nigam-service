import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

export const STOCK_LEDGER_TYPES = Object.freeze([
  'DISPATCH_IN',
  'JOB_CONSUMED',
  'JOB_RETURNED',
  'LOSS_OUT',
  'DAMAGE_OUT',
  'ADJUSTMENT',
]);

// Immutable movement history for a partner's NCC-issued spare-part stock.
const partnerStockLedgerSchema = new mongoose.Schema(
  {
    serviceProvider: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProvider', required: true, index: true },
    part: { type: mongoose.Schema.Types.ObjectId, ref: 'SparePartCatalog', default: null },
    sku: { type: String, default: '' },
    partName: { type: String, required: true },
    type: { type: String, enum: STOCK_LEDGER_TYPES, required: true, index: true },
    qtyChange: { type: Number, required: true },
    qtyAfter: { type: Number, required: true },
    unitSupplyPrice: { type: Number, default: 0 },
    valueChange: { type: Number, default: 0 },
    referenceType: { type: String, default: '' }, // 'stock_order' | 'job' | 'manual'
    referenceId: { type: String, default: '' },
    note: { type: String, default: '' },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

applyStandardPlugins(partnerStockLedgerSchema);

export const PartnerStockLedger =
  mongoose.models.PartnerStockLedger || mongoose.model('PartnerStockLedger', partnerStockLedgerSchema);
