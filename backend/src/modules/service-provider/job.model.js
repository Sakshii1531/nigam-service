import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
import { ID_PREFIXES, JOB_STEPS, JOB_REVISIT_STEPS } from '../../config/constants.js';

// A service provider "job" = a ServiceRequest joined with service-provider-facing metadata and the
// in-progress work state (diagnosis, proofs, billing, revisit). One Job per
// ServiceRequest (1:1) — kept as its own collection rather than bolted onto
// ServiceRequest because most of this only exists once a service provider is engaged,
// and because the sub-documents below (diagnosis/proofs/billing/revisit) are only
// ever read/written together with the job, never independently (BACKEND_CONTEXT.md §4.2-4.3).

const amcMetaSchema = new mongoose.Schema(
  {
    planName: String,
    amcSubscription: { type: mongoose.Schema.Types.ObjectId, ref: 'AMCSubscription' },
    visitsTotal: Number,
    visitsRemaining: Number,
    visitNumber: Number,
    planExpiry: Date,
    planType: String,
    // The first visit of an AMC bought through the simple journey: the technician
    // checks the product before the visit can be billed (modules/amc).
    inspectionDue: Boolean,
  },
  { _id: false },
);

const ewMetaSchema = new mongoose.Schema(
  {
    planName: String,
    extendedWarrantyOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'ExtendedWarrantyOrder' },
    validTill: Date,
    claimsRemaining: Number,
    claimsTotal: Number,
  },
  { _id: false },
);

const lineItemSchema = new mongoose.Schema(
  { name: String, price: Number, checked: { type: Boolean, default: false } },
  { _id: false },
);

const diagnosisSchema = new mongoose.Schema(
  {
    checklistActions: { type: Map, of: Boolean, default: {} },
    notes: String,
    photos: { product: String, serial: String, issue: String },
    // The technician's own on-site call — overrides the system-computed
    // warranty status (OwnedAppliance.warrantyStatus) wherever it's shown,
    // since a physical warranty card/invoice beats a missing purchase date.
    warrantyCheck: { type: String, enum: ['In Warranty', 'Out of Warranty', null], default: null },
  },
  { _id: false },
);

const proofsSchema = new mongoose.Schema(
  {
    photosCount: { type: Number, default: 0 },
    videosCount: { type: Number, default: 0 },
    voiceNote: { type: Boolean, default: false },
    signatureUrl: { type: String, default: null },
    geoLocationCaptured: { type: Boolean, default: false },
  },
  { _id: false },
);

const revisitSchema = new mongoose.Schema(
  {
    expectedDate: Date,
    partReceivedAt: Date,
    scheduledDate: Date,
    timeSlot: String,
    status: {
      type: String,
      enum: ['Not Required', 'Pending Approval', 'Scheduled', 'In Progress', 'Completed'],
      default: 'Not Required',
    },
    partOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PartOrder' },
    repairStatus: { type: String, enum: ['completed', 'unable', 'cancelled', null], default: null },
    reason: String,
    notes: String,
    otp: String,
    signatureUrl: String,
    paymentMethod: { type: String, enum: ['upi', 'cash', 'card', 'wallet', null], default: null },
  },
  { _id: false },
);

const billingEstimateSchema = new mongoose.Schema(
  {
    // The booked service's final (GST already inside) — charged as booked.
    serviceCharge: { type: Number, default: 0 },
    // Spare parts incl. their GST (paid jobs only).
    sparePartsTotal: { type: Number, default: 0 },
    // Catalogue add-ons at their engine-priced finals (GST included).
    additionalServicesTotal: { type: Number, default: 0 },
    gstPercent: { type: Number, default: 18 },
    total: { type: Number, default: 0 },
    // Verified advance + coins the customer already paid; what's left is collected on site.
    alreadyPaid: { type: Number, default: 0 },
    amountToCollect: { type: Number, default: 0 },
    serviceProviderEarnings: { type: Number, default: 0 },
    // Approved parts for extra appliances, GST included.
    extraPartsTotal: { type: Number, default: 0 },
    // The same bill itemised by appliance, for the bill screens.
    lines: {
      type: [
        new mongoose.Schema(
          { group: String, kind: String, label: String, amount: Number, covered: Boolean },
          { _id: false },
        ),
      ],
      default: undefined,
    },
  },
  { _id: false },
);

// The partner's fixed earning for the job (docs/master-catalogue Phase 5):
// the booking's frozen offering payout + express incentive + catalogue
// add-ons. Never a share of the customer price.
const payoutSchema = new mongoose.Schema(
  {
    flags: { type: [String], default: undefined },
    base: { type: Number, default: 0 },
    expressIncentive: { type: Number, default: 0 },
    addOns: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
  },
  { _id: false },
);

// Extra work done on site, picked from the Master Catalogue and priced by
// the same engine as bookings. `price` mirrors finalAmount for older screens.
const addOnSchema = new mongoose.Schema(
  {
    offeringId: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceOffering' },
    code: String,
    name: String,
    quantity: { type: Number, default: 1 },
    unitPrice: Number,
    sacCode: String,
    gstPercent: Number,
    taxableAmount: Number,
    gstAmount: Number,
    finalAmount: Number,
    price: Number,
    spPayout: { type: Number, default: 0 },
    checked: { type: Boolean, default: true },
    // Which appliance the work is for. Empty = the booked appliance; another
    // category = an extra appliance the customer asked to have serviced too.
    categoryKey: String,
    categoryName: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// A spare part for an extra appliance (one the customer added on site). It is
// always chargeable, even when the booked appliance is under warranty, so the
// customer approves its price in their app before the partner fits it. A
// Pending part blocks billing; a Declined one is never billed.
const extraPartSchema = new mongoose.Schema(
  {
    categoryKey: { type: String, required: true },
    categoryName: String,
    name: { type: String, required: true },
    sku: String,
    partCatalogId: { type: mongoose.Schema.Types.ObjectId, ref: 'SparePartCatalog' },
    quantity: { type: Number, default: 1 },
    // Per unit, before GST.
    unitPrice: { type: Number, required: true },
    gstPercent: Number,
    gstAmount: Number,
    // What the customer pays for this line, GST included.
    totalAmount: Number,
    status: { type: String, enum: ['Pending', 'Approved', 'Declined'], default: 'Pending' },
    requestedAt: Date,
    respondedAt: Date,
  },
  { _id: true },
);

const jobSchema = new mongoose.Schema(
  {
    serviceRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceRequest', required: true, unique: true },
    serviceProvider: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProvider', required: true, index: true },

    type: {
      type: String,
      enum: ['NCC Paid Service', 'Brand Warranty', 'NCC Extended Warranty', 'AMC Visit'],
      required: true,
    },
    isD2C: { type: Boolean, default: false },
    isPartner: { type: Boolean, default: false },
    isPriority: { type: Boolean, default: false },
    isRecommended: { type: Boolean, default: false },
    isNccEw: { type: Boolean, default: false },

    // = payout.total, kept for the screens that already read it.
    estEarnings: { type: Number, default: 0 },
    payout: { type: payoutSchema, default: () => ({}) },
    price: { type: Number, default: 0 },
    distanceKm: Number,

    amc: amcMetaSchema,
    ew: ewMetaSchema,

    activeStep: {
      type: String,
      enum: [...JOB_STEPS, ...JOB_REVISIT_STEPS],
      default: 'idle',
      index: true,
    },

    // Partner warranty (B2B2C) job — docs/partner-warranty Phase 11. Its payout
    // never enters the partner's withdrawable balance; NCC settles it by hand.
    warrantyClaim: { type: mongoose.Schema.Types.ObjectId, ref: 'WarrantyClaim', default: null, index: true },
    settlement: {
      status: { type: String, enum: ['unsettled', 'settled', null], default: null, index: true },
      settledAt: Date,
      payout: { type: mongoose.Schema.Types.ObjectId, ref: 'Payout', default: null },
      reference: String,
    },

    providerRescheduleStatus: { type:String, enum:['PENDING','ACCEPTED','REJECTED'] },
    reschedule: { date:String, slot:String, reason:String },
    completion: { uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, notes: String, workDone: String, photos: [String], at: Date, otpVerifiedAt: Date },
    // Set by an admin for a fake, duplicate or otherwise invalid job: it stops
    // counting towards the partner's career rank (partner-growth).
    disqualified: { at: { type: Date, default: null }, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, reason: String },
    diagnosis: diagnosisSchema,
    additionalServices: [addOnSchema],
    extraParts: [extraPartSchema],
    spareParts: [{
      ...lineItemSchema.obj,
      sku: String,
      part: { type: mongoose.Schema.Types.ObjectId, ref: 'SparePartCatalog', default: null },
      supplyPrice: { type: Number, default: 0 },
      customerPriceExGst: { type: Number, default: 0 },
      gstPercent: { type: Number, default: 18 },
      incentivePercent: { type: Number, default: 0 },
      incentiveAmount: { type: Number, default: 0 },
      stockDeducted: { type: Boolean, default: false },
      incentiveCredited: { type: Boolean, default: false },
      source: { type: String, enum: ['recommended_ai', 'manual'] },
    }],
    customerSuppliedPart: { type: Boolean, default: false },
    customerSuppliedPartNote: { type: String, default: '' },
    proofs: proofsSchema,
    revisit: revisitSchema,
    billingEstimate: billingEstimateSchema,
  },
  { timestamps: true, optimisticConcurrency: true },
);

jobSchema.index({ serviceProvider: 1, activeStep: 1 });
jobSchema.index({ 'amc.amcSubscription':1, serviceRequest:1 });
jobSchema.index({ 'ew.extendedWarrantyOrder':1, serviceRequest:1 });

jobSchema.post('save', async function syncWarrantyStage(job) {
  if (!job.warrantyClaim || job.$session() || job.$locals.deferWarrantyStageSync) return;
  const { syncJobStage } = await import('../partner-warranty/claimDispatch.js');
  await syncJobStage(job.serviceRequest?._id || job.serviceRequest);
});

applyStandardPlugins(jobSchema, { prefix: ID_PREFIXES.JOB });

export const Job = mongoose.models.Job || mongoose.model('Job', jobSchema);
