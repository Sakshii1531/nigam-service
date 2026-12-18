import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
import { ID_PREFIXES } from '../../config/constants.js';
import { Brand } from '../super-admin/brand.model.js';
import { activationSchema, addressSchema, contactSchema } from './protectionActivation.js';

const extendedWarrantyOrderSchema = new mongoose.Schema(
  {
    checkoutKey: String,
    paidAt: Date,
    planSnapshot: { type: mongoose.Schema.Types.Mixed, default: undefined },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    appliance: { type: mongoose.Schema.Types.ObjectId, ref: 'OwnedAppliance', default: null },
    applianceCategory: String, // e.g. "AC" — display label, kept even once `appliance` is linked
    brand: String,
    brandRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand', default: null, index: true },
    tierId: String,
    planName: String,
    price: { type: Number, required: true },
    fullName: String,
    mobile: String,
    email: String,
    pincode: String,
    modelNumber: String,
    purchaseDate: Date,
    invoiceFileUrl: String,
    // Cover starts when the brand warranty ends (see brandWarranty.js
    // extendedWarrantyWindow). null on policies sold before this was tracked —
    // those count as started.
    validFrom: { type: Date, default: null },
    validTill: Date,
    // Coverage lifecycle — independent of the invoice check below.
    // 'Pending Activation' until NCC verifies the product; 'Cancelled' if rejected.
    status: { type: String, enum: ['Pending Activation', 'Active', 'Expired', 'Cancelled'], default: 'Active', index: true },
    invoiceValue: { type: Number, default: null, min: 0 },
    serialNumber: String,
    contact: { type: contactSchema, default: undefined },
    address: { type: addressSchema, default: undefined },
    activation: { type: activationSchema, default: undefined },
    // Whether the gateway actually collected the price. The policy used to be
    // created and shown as covered with no payment record of any kind.
    paid: { type: Boolean, default: false, index: true },
    // Back-office check that the uploaded dealer invoice is genuine
    // (WarrantyVerification.jsx). Separate from `status` because a registration
    // can be within its coverage window and still be awaiting verification.
    verificationStatus: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected'],
      default: 'Pending',
      index: true,
    },
    verifiedAt: Date,
    verificationNote: String,
    coverage: [String],
    terms: String,
    claimsRemaining: { type: Number, default: 0 },
    claimsTotal: { type: Number, default: 0 },
  },
  { timestamps: true },
);

extendedWarrantyOrderSchema.pre('validate', async function resolveBrandRef() {
  if (this.brandRef || !this.brand) return;
  const brand = await Brand.findOne({ name: String(this.brand).trim() })
    .collation({ locale: 'en', strength: 2 }).select('_id').lean();
  this.brandRef = brand?._id || null;
});

applyStandardPlugins(extendedWarrantyOrderSchema, { prefix: ID_PREFIXES.EXTENDED_WARRANTY });

export const ExtendedWarrantyOrder =
  mongoose.models.ExtendedWarrantyOrder || mongoose.model('ExtendedWarrantyOrder', extendedWarrantyOrderSchema);
