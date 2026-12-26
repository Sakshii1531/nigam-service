import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

export const DEPOSIT_LEDGER_TYPES = Object.freeze([
  'DEPOSIT_RECEIVED',
  'DEPOSIT_VERIFIED',
  'DEPOSIT_REJECTED',
  'LIMIT_UPDATED',
  'LOSS_DEDUCTION',
  'DAMAGE_DEDUCTION',
  'EXIT_SETTLEMENT',
  'REFUND',
  'FREEZE',
  'UNFREEZE',
]);

// Immutable audit log for every security deposit and stock-limit change.
const partnerDepositLedgerSchema = new mongoose.Schema(
  {
    serviceProvider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ServiceProvider',
      required: true,
      index: true,
    },
    deposit: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PartnerSecurityDeposit',
      required: true,
      index: true,
    },
    type: { type: String, enum: DEPOSIT_LEDGER_TYPES, required: true, index: true },
    amount: { type: Number, default: 0 },
    balanceAfter: { type: Number, default: 0 },
    limitAfter: { type: Number, default: 0 },
    reference: { type: String, trim: true, default: '' },
    reason: { type: String, trim: true, default: '' },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

applyStandardPlugins(partnerDepositLedgerSchema);

export const PartnerDepositLedger =
  mongoose.models.PartnerDepositLedger ||
  mongoose.model('PartnerDepositLedger', partnerDepositLedgerSchema);
