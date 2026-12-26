import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

export const DEPOSIT_REQUEST_MODES = Object.freeze(['razorpay', 'manual_proof']);
export const DEPOSIT_REQUEST_STATUSES = Object.freeze(['Pending', 'Approved', 'Rejected']);
export const DEPOSIT_REQUEST_METHODS = Object.freeze(['Razorpay', 'UPI', 'Bank Transfer']);

// Tracks self-service security deposit submissions from partners — both online
// Razorpay payments and manual UPI/Bank proof uploads for Super Admin review.
// Separate from PartnerSecurityDeposit so top-ups never disrupt an existing
// Verified balance while a new payment/proof is pending.
const partnerDepositRequestSchema = new mongoose.Schema(
  {
    serviceProvider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ServiceProvider',
      required: true,
      index: true,
    },
    amount: { type: Number, required: true, min: 1 },
    mode: { type: String, enum: DEPOSIT_REQUEST_MODES, required: true, index: true },
    paymentMethod: { type: String, enum: DEPOSIT_REQUEST_METHODS, required: true },
    paymentReference: { type: String, trim: true, default: '' },
    proofImageUrl: { type: String, trim: true, default: '' },
    partnerNote: { type: String, trim: true, maxlength: 300, default: '' },
    status: { type: String, enum: DEPOSIT_REQUEST_STATUSES, default: 'Pending', index: true },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    rejectionReason: { type: String, trim: true, maxlength: 300, default: '' },
    approvedLimitOverride: { type: Number, default: null },
  },
  { timestamps: true },
);

partnerDepositRequestSchema.index({ serviceProvider: 1, createdAt: -1 });
partnerDepositRequestSchema.index({ status: 1, mode: 1, createdAt: -1 });

applyStandardPlugins(partnerDepositRequestSchema);

export const PartnerDepositRequest =
  mongoose.models.PartnerDepositRequest ||
  mongoose.model('PartnerDepositRequest', partnerDepositRequestSchema);
