import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
import { ID_PREFIXES } from '../../config/constants.js';

const serviceProviderInventoryItemSchema = new mongoose.Schema(
  {
    serviceProvider: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProvider', required: true, index: true },
    part: { type: mongoose.Schema.Types.ObjectId, ref: 'SparePartCatalog', default: null, index: true },
    name: { type: String, required: true },
    sku: String,
    hsnCode: { type: String, default: '' },
    qty: { type: Number, default: 0 },
    price: Number, // legacy / customer selling price reference
    // Historical snapshot frozen when stock is dispatched/received from NCC.
    supplyPrice: { type: Number, default: 0 },
    customerPrice: { type: Number, default: 0 },
    gstPercent: { type: Number, default: 18 },
    gstInclusive: { type: Boolean, default: false },
    incentivePercent: { type: Number, default: 0 },
  },
  { timestamps: true },
);

// status (In/Low/Out of Stock) is derived from qty at read time (0 / 1 / >1 thresholds
// per the frontend's Inventory.jsx), not stored — avoids it drifting out of sync with qty.
serviceProviderInventoryItemSchema.virtual('status').get(function status() {
  if (this.qty <= 0) return 'Out of Stock';
  if (this.qty === 1) return 'Low Stock';
  return 'In Stock';
});

applyStandardPlugins(serviceProviderInventoryItemSchema, { prefix: ID_PREFIXES.SKU });

export const ServiceProviderInventoryItem = mongoose.models.ServiceProviderInventoryItem || mongoose.model('ServiceProviderInventoryItem', serviceProviderInventoryItemSchema);
