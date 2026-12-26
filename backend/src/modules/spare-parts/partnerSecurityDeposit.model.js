import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

export const DEPOSIT_PRESETS = Object.freeze([5000, 10000, 15000, 20000, 50000]);
export const DEPOSIT_STATUSES = Object.freeze(['Pending', 'Verified', 'Frozen', 'Refunded']);
export const DEPOSIT_METHODS = Object.freeze(['UPI', 'Bank Transfer', 'Razorpay', 'Cash', 'Cheque', 'Adjustment']);

// One refundable security deposit account permanently linked to a ServiceProvider.
// Rule: NEVER deducted on normal job spare-part consumption. Only adjusted for
// explicit loss/damage/exit settlement or refund by Super Admin with audit reason.
const partnerSecurityDepositSchema = new mongoose.Schema(
  {
    serviceProvider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ServiceProvider',
      required: true,
      unique: true,
      index: true,
    },
    depositAmount: { type: Number, default: 0, min: 0 },
    // Approved maximum stock value (measured at Partner Supply Price) partner may hold.
    approvedStockLimit: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: DEPOSIT_STATUSES, default: 'Pending', index: true },
    paymentMethod: { type: String, enum: DEPOSIT_METHODS, default: 'UPI' },
    paymentReference: { type: String, trim: true, default: '' },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    notes: { type: String, trim: true, default: '' },
  },
  { timestamps: true },
);

applyStandardPlugins(partnerSecurityDepositSchema);

export const PartnerSecurityDeposit =
  mongoose.models.PartnerSecurityDeposit ||
  mongoose.model('PartnerSecurityDeposit', partnerSecurityDepositSchema);
