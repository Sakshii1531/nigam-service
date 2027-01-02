import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

const accountSnapshotSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['bank', 'upi'], default: 'bank' },
    name: { type: String, default: '' }, // bank name or UPI label
    holderName: { type: String, default: '' },
    accountNo: { type: String, default: '' }, // full account no frozen strictly for finance settlement
    ifsc: { type: String, default: '' },
    upiId: { type: String, default: '' },
    detail: { type: String, default: '' }, // masked summary safe for partner UI
  },
  { _id: false },
);

const payoutSchema = new mongoose.Schema(
  {
    serviceProvider: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProvider', required: true, index: true },
    job: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', default: null },
    baseAmount: { type: Number, required: true },
    platformFee: { type: Number, default: 0 },
    netAmount: { type: Number, required: true },
    // 'Quick' kept in enum solely so legacy historical records remain valid.
    payoutType: { type: String, enum: ['Quick', 'Invoice', 'Visit'], default: 'Invoice' },
    status: { type: String, enum: ['Settled', 'Pending', 'Rejected'], default: 'Pending', index: true },
    provider: { type: String, enum: ['manual', 'razorpayx'], default: 'manual' },
    creditedTo: String, // masked bank/UPI detail, snapshot at payout time
    accountSnapshot: { type: accountSnapshotSchema, default: undefined },
    transactionId: String, // real UTR / bank transfer reference on settlement
    note: String,
    rejectedReason: String,
    processedAt: Date,
    processedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    idempotencyKey: { type: String, default: undefined },
  },
  { timestamps: true },
);

payoutSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

applyStandardPlugins(payoutSchema);

export const Payout = mongoose.models.Payout || mongoose.model('Payout', payoutSchema);
