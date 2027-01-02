import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

// An AMC plan — the one "plan" product NCC sells (docs/master-catalogue
// Phase 12: membership plans were the same thing and were merged in). Every
// field the customer sees is admin-managed from Super Admin → Plans.
const comboItemSchema = new mongoose.Schema(
  {
    categoryKey: { type: String, required: true, trim: true },
    label: { type: String, default: '', trim: true },
    visitsTotal: { type: Number, required: true, min: 1, max: 52 },
    frequencyMonths: { type: Number, default: null, min: 1, max: 60 },
    partnerPayoutPerVisit: { type: Number, default: null, min: 0 },
  },
  { _id: false },
);

const amcPlanSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true }, // e.g. "AC Gold AMC", "Home One Combo"
    tier: { type: String, default: '', trim: true }, // free label: Silver, Gold, Platinum, Diamond…
    planType: { type: String, enum: ['single', 'multi_visit', 'combo'], default: 'single' },
    activationMode: { type: String, enum: ['instant', 'first_visit_check'], default: 'first_visit_check' },
    serviceType: { type: String, default: '', trim: true }, // e.g. "Preventive Servicing", "Filter Replacement"
    description: { type: String, default: '' },
    // What the customer gets, one line each ("3 scheduled visits", "Free gas top-up").
    benefits: { type: [String], default: [] },
    maxApplianceAgeMonths: { type:Number, default:null, min:0 },
    requiresInvoice: { type:Boolean, default:false },
    price: { type: Number, required: true, min: 0 },
    visitsTotal: { type: Number, required: true, min: 0 },
    durationMonths: { type: Number, default: 12, min: 1 },
    // Automated scheduling & payout configuration (all admin-configurable).
    frequencyMonths: { type: Number, default: null, min: 1, max: 60 },
    leadTimeDays: { type: Number, default: 7, min: 0, max: 60 },
    partnerPayoutPerVisit: { type: Number, default: null, min: 0 },
    // Combo package items (e.g. Home One: AC 1 + Chimney 1 + Water Purifier 1).
    comboItems: { type: [comboItemSchema], default: [] },
    // Location eligibility: empty availablePinCodes = available everywhere.
    availablePinCodes: { type: [String], default: [], index: true },
    availableStates: { type: [String], default: [] },
    availableCities: { type: [String], default: [] },
    // Expiry & unused-visits policy.
    carryForwardPolicy: { type: String, enum: ['expire', 'carry_forward_once', 'grace_30_days'], default: 'expire' },
    graceDays: { type: Number, default: 0, min: 0, max: 90 },
    // Plan card details (client Buy Section brief): what each visit type gives,
    // what is and is not covered, and the terms the customer must accept.
    preventiveServices: { type: Number, default: null, min: 0 },
    gasServices: { type: Number, default: null, min: 0 },
    filterChanges: { type: Number, default: null, min: 0 },
    breakdownVisits: { type: Number, default: null, min: 0 }, // null = as many as needed
    labourCovered: { type: Boolean, default: true },
    partsCovered: { type: Boolean, default: false },
    covered: { type: [String], default: [] },
    notCovered: { type: [String], default: [] },
    terms: { type: String, default: '' },
    // Price for one unit by appliance age; empty = the base price.
    agePrices: {
      under2: { type: Number, default: null, min: 0 },
      from2to5: { type: Number, default: null, min: 0 },
      over5: { type: Number, default: null, min: 0 },
    },
    maxUnits: { type: Number, default: 5, min: 1, max: 20 },
    requiresSerialPhoto: { type: Boolean, default: false },
    // Master Catalogue category key the plan covers ("AC", "Refrigerator");
    // null = any appliance (or combo plan).
    applianceCategory: { type: String, default: null, index: true },
    displayOrder: { type: Number, default: 0 },
    isPopular: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

applyStandardPlugins(amcPlanSchema);

export const AMCPlan = mongoose.models.AMCPlan || mongoose.model('AMCPlan', amcPlanSchema);
