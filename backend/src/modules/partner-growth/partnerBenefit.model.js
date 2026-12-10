import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

export const BENEFIT_CATEGORIES = [
  'Fixed Bonus', 'Performance Bonus', 'Monthly Allowance', 'Fuel/Travel Support', 'Food/Grocery Kit', 'Festival Gifts',
  'Child Education/Scholarship', 'Health Insurance', 'Accident Insurance', 'Medical Assistance', 'Tool Upgrade/Subsidy',
  'Uniform/Safety Equipment', 'Training/Certification Sponsorship', 'Loyalty Grant', 'Emergency Assistance',
  'Retirement/Transition Assistance', 'Custom Benefit',
];
export const FREQUENCIES = ['one_time', 'monthly', 'quarterly', 'annual', 'custom'];
export const CLAIM_TYPES = ['automatic', 'reimbursement', 'direct_payout', 'voucher', 'physical', 'insurance', 'other'];
export const VALUE_TYPES = ['amount', 'percentage', 'coverage', 'item'];
export const BENEFIT_STATUSES = ['Draft', 'Active', 'Paused', 'Expired'];
export const CONDITION_TYPES = ['min_rank', 'min_years', 'min_jobs', 'min_rating', 'categories', 'cities'];

const conditionSchema = new mongoose.Schema(
  {
    type: { type: String, enum: CONDITION_TYPES, required: true },
    // A rank key for min_rank, a number for min_*, a list for categories/cities.
    value: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { _id: false },
);

const partnerBenefitSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['benefit', 'scheme'], default: 'benefit', index: true },
    name: { type: String, required: true },
    category: { type: String, enum: BENEFIT_CATEGORIES, required: true },
    description: { type: String, default: '' },
    icon: { type: String, default: 'gift' },
    valueType: { type: String, enum: VALUE_TYPES, default: 'item' },
    // Rupees for 'amount' (the most one claim can pay) and 'coverage'; percent for 'percentage'.
    amount: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: 'INR' },
    valueText: { type: String, default: '' },
    frequency: { type: String, enum: FREQUENCIES, default: 'one_time' },
    customDays: { type: Number, default: null, min: 1 },
    // Conditions inside a group join by the group's logic; groups join by `logic`.
    eligibility: {
      logic: { type: String, enum: ['AND', 'OR'], default: 'AND' },
      groups: [new mongoose.Schema({ logic: { type: String, enum: ['AND', 'OR'], default: 'AND' }, conditions: [conditionSchema] }, { _id: false })],
    },
    otherConditions: { type: String, default: '' },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    budget: { type: Number, default: null, min: 0 },
    perPartnerCap: { type: Number, default: null, min: 0 },
    claimRequired: { type: Boolean, default: true },
    claimType: { type: String, enum: CLAIM_TYPES, default: 'reimbursement' },
    requiredDocuments: { type: [String], default: [] },
    financeApproval: { type: Boolean, default: false },
    // false: a partner who qualifies shows "Eligible" until an admin unlocks it for them.
    autoUnlock: { type: Boolean, default: true },
    visibility: { type: String, enum: ['all', 'eligible'], default: 'all' },
    terms: { type: String, default: '' },
    status: { type: String, enum: BENEFIT_STATUSES, default: 'Draft', index: true },
    // Every edit raises `version`; it can be activated only after that exact
    // version has been checked in "Preview as Partner".
    version: { type: Number, default: 1 },
    previewedVersion: { type: Number, default: 0 },
    // Money approved but not yet paid, and money paid. Changed only by claim actions.
    reserved: { type: Number, default: 0 },
    spent: { type: Number, default: 0 },
    // Approved + paid per partner id, checked against perPartnerCap.
    usage: { type: Map, of: Number, default: {} },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

partnerBenefitSchema.index({ status: 1, endDate: 1 });
applyStandardPlugins(partnerBenefitSchema);

export const PartnerBenefit = mongoose.models.PartnerBenefit || mongoose.model('PartnerBenefit', partnerBenefitSchema);
