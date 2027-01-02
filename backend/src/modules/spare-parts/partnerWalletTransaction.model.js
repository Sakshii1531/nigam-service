import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

export const WALLET_TXN_TYPES = Object.freeze([
  'SERVICE_PAYOUT',
  'SPARE_PARTS_INCENTIVE',
  'AMC_PAYOUT',
  'WITHDRAWAL_REQUEST',
  'WITHDRAWAL_REFUND',
]);

// Unified transaction log for the EXISTING Partner Wallet (EarningsTally).
// No separate incentive wallet — both Service Payout and Spare Parts Incentive
// credit EarningsTally and record distinct tagged rows here.
const partnerWalletTransactionSchema = new mongoose.Schema(
  {
    serviceProvider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ServiceProvider',
      required: true,
      index: true,
    },
    type: { type: String, enum: WALLET_TXN_TYPES, required: true, index: true },
    job: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', default: null, index: true },
    referenceId: { type: String, default: '' },
    sku: { type: String, default: '' },
    partName: { type: String, default: '' },
    baseAmountExGst: { type: Number, default: 0 },
    incentivePercent: { type: Number, default: 0 },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, default: 0 },
    description: { type: String, default: '' },
    dedupeKey: { type: String, default: undefined },
  },
  { timestamps: true },
);

partnerWalletTransactionSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });

applyStandardPlugins(partnerWalletTransactionSchema);

export const PartnerWalletTransaction =
  mongoose.models.PartnerWalletTransaction ||
  mongoose.model('PartnerWalletTransaction', partnerWalletTransactionSchema);
