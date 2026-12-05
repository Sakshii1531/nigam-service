import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
import { ID_PREFIXES } from '../../config/constants.js';
import { Brand } from '../super-admin/brand.model.js';
import { activationSchema, addressSchema, contactSchema } from './protectionActivation.js';

const amcSubscriptionSchema = new mongoose.Schema(
  {
    checkoutKey: String,
    paidAt: Date,
    planSnapshot: { type: mongoose.Schema.Types.Mixed, default: undefined },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    plan: { type: mongoose.Schema.Types.ObjectId, ref: 'AMCPlan', required: true },
    appliance: { type: mongoose.Schema.Types.ObjectId, ref: 'OwnedAppliance', default: null },
    applianceCategory: String,
    brand: String,
    brandRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand', default: null, index: true },
    model: String,
    installationDate: Date,
    pincode: String,
    invoiceFileUrl: String,
    expiryDate: Date,
    // 'Pending Activation' until NCC verifies the product; 'Cancelled' if rejected.
    status: { type: String, enum: ['Pending Activation', 'Active', 'Expiring Soon', 'Expired', 'Cancelled'], default: 'Active', index: true },
    units: { type: Number, default: 1, min: 1 },
    ageBand: { type: String, default: null },
    condition: { type: String, default: null },
    contact: { type: contactSchema, default: undefined },
    address: { type: addressSchema, default: undefined },
    activation: { type: activationSchema, default: undefined },
    // Same reasoning as ExtendedWarrantyOrder.paid — a subscription was granted
    // its full visit allowance without a rupee changing hands.
    paid: { type: Boolean, default: false, index: true },
    visitsTotal: { type: Number, required: true },
    visitsRemaining: { type: Number, required: true },
    visitNumber: { type: Number, default: 1 },
  },
  { timestamps: true },
);

amcSubscriptionSchema.pre('validate', async function resolveBrandRef() {
  if (this.brandRef || !this.brand) return;
  const brand = await Brand.findOne({ name: String(this.brand).trim() })
    .collation({ locale: 'en', strength: 2 }).select('_id').lean();
  this.brandRef = brand?._id || null;
});

applyStandardPlugins(amcSubscriptionSchema, { prefix: ID_PREFIXES.AMC });

export const AMCSubscription = mongoose.models.AMCSubscription || mongoose.model('AMCSubscription', amcSubscriptionSchema);
