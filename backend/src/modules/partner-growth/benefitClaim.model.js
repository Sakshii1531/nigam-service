import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
import { ID_PREFIXES } from '../../config/constants.js';

export const CLAIM_STATUSES = [
  'Submitted', 'Eligibility Check', 'Under Review', 'Information Required', 'Approved',
  'Rejected', 'Finance Processing', 'Paid/Fulfilled', 'Closed',
];

const benefitClaimSchema = new mongoose.Schema(
  {
    partner: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProvider', required: true, index: true },
    benefit: { type: mongoose.Schema.Types.ObjectId, ref: 'PartnerBenefit', required: true, index: true },
    // The frequency window this claim uses up, e.g. "2026-11".
    periodKey: { type: String, required: true },
    // True until rejected: with the unique index below, a partner can have one
    // claim per benefit per period, however many times they tap Apply.
    live: { type: Boolean, default: true },
    status: { type: String, enum: CLAIM_STATUSES, default: 'Submitted', index: true },
    outcome: { type: String, enum: ['paid', 'rejected', null], default: null },
    // The benefit's rules and the partner's standing when they applied. Review
    // and payout follow this copy, so editing a scheme never alters a claim.
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    requestedAmount: { type: Number, default: 0, min: 0 },
    approvedAmount: { type: Number, default: 0, min: 0 },
    note: { type: String, default: '' },
    // `ref` points into private storage and is never sent to any client.
    documents: [{ name: String, ref: { type: String, select: false }, contentType: String, uploadedAt: Date }],
    eligibilityCheck: { type: mongoose.Schema.Types.Mixed, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: Date,
    rejectionReason: { type: String, default: '' },
    infoRequest: { type: String, default: '' },
    payout: { method: String, reference: String, amount: Number, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: Date },
    // Append-only trail shown to the partner and the admin.
    timeline: [{
      _id: false,
      status: String,
      message: String,
      amount: Number,
      actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      actorName: String,
      actorKind: { type: String, enum: ['partner', 'admin'] },
      at: { type: Date, default: Date.now },
    }],
  },
  { timestamps: true },
);

benefitClaimSchema.index({ partner: 1, benefit: 1, periodKey: 1 }, { unique: true, partialFilterExpression: { live: true } });
benefitClaimSchema.index({ status: 1, createdAt: -1 });
applyStandardPlugins(benefitClaimSchema, { prefix: ID_PREFIXES.BENEFIT_CLAIM });

export const BenefitClaim = mongoose.models.BenefitClaim || mongoose.model('BenefitClaim', benefitClaimSchema);
