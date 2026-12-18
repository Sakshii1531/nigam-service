import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
import { ID_PREFIXES } from '../../config/constants.js';

const skillSchema = new mongoose.Schema(
  { name: String, level: { type: String, enum: ['Expert', 'Advanced', 'Intermediate'] }, years: Number },
  { _id: false },
);

const certificationSchema = new mongoose.Schema(
  // certificateId is set on certificates earned through an NCC assessment.
  { name: String, issuer: String, date: Date, status: { type: String, enum: ['Verified', 'Pending'], default: 'Pending' }, certificateId: String },
  { _id: false },
);

const payoutMethodSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['bank', 'upi'], required: true },
    name: String, // bank name or UPI label
    detail: String, // masked account/UPI id for display
    accountNo: { type: String, select: false },
    ifsc: String,
    holderName: String,
    upiId: String,
    isPrimary: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const serviceProviderSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    name: { type: String, required: true },
    phone: String,
    email: String,
    avatarUrl: String,
    // Home address as entered on the service provider's Personal Info screen.
    address: String,
    city: { type: mongoose.Schema.Types.ObjectId, ref: 'City', default: null, index: true },
    serviceCityName: { type: String, index: true },
    serviceStateName: { type: String, index: true },
    location: {
      latitude: { type: Number },
      longitude: { type: Number },
    },
    specs: [String], // active specializations, e.g. ['AC', 'Refrigerator', 'Washing Machine'] — drives job-feed filtering
    onboardingPolicyVersion: Number,
    approvedCategoryIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    legacyExemption: { recordedAt: Date, reason: String },
    jobEligible: { type: Boolean, default: false, index: true },
    eligibilityRevision: { type: Number, default: 0 },
    // Partner brands this provider is authorized to service under warranty
    // (docs/partner-warranty §6). Set by Super Admin.
    authorizedBrands: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Brand', index: true }],
    // Which of their categories each of those brands covers, e.g. LG for AC only.
    // A brand in authorizedBrands with no entry here covers all their categories.
    brandCategories: [{ brand: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand' }, categories: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }], _id: false }],
    // Service area for warranty jobs: explicit pincodes, and/or a radius around
    // `location`. Neither set → the city match is used.
    servicePincodes: [{ type: String, trim: true }],
    serviceRadiusKm: { type: Number, default: null, min: 0 },
    skills: [skillSchema],
    certifications: [certificationSchema],
    rating: { type: Number, default: 0 },
    activeJobsCount: { type: Number, default: 0 },
    completedJobsCount: { type: Number, default: 0 },
    // Cash the customer handed this partner on completed jobs, and how much of it
    // the partner has since handed over to NCC. The difference is cash the partner
    // is still holding that belongs to the company.
    cashCollected: { type: Number, default: 0, min: 0 },
    cashRemitted: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['Active', 'Inactive', 'Pending'], default: 'Pending', index: true },
    availability: { type: String, enum: ['Available', 'Busy', 'Offline'], default: 'Offline', index: true },
    verification: {
      aadharStatus: { type: String, enum: ['Verified', 'Pending', 'Rejected'], default: 'Pending' },
      panStatus: { type: String, enum: ['Verified', 'Pending', 'Rejected'], default: 'Pending' },
      backgroundCheckStatus: { type: String, enum: ['Verified', 'Pending', 'Rejected'], default: 'Pending' },
      // Uploaded at registration; the console reviewer opens these to decide.
      aadharFrontUrl: String,
      aadharBackUrl: String,
    },
    // Police verification, repeated every 2 months (provider-onboarding/policeVerification.js).
    // Every uploaded copy is its own PoliceVerification record; this is where it stands now.
    policeVerification: {
      status: { type: String, enum: ['Submitted', 'Verified', 'Rejected'] }, // unset = never uploaded
      uploadedAt: Date,
      validFrom: Date, // upload date of the last accepted copy
      message: String, // why NCC asked for a new copy
      autoReminders: { type: Number, default: 0 }, // automatic reminders passed in this cycle (0-3)
      remindersSent: { type: Number, default: 0 },
      lastReminderAt: Date,
      lastReminderBy: String,
    },
    // Weekly earnings goal shown on the Earnings screen. 0 means no target set,
    // in which case the app hides the progress card rather than inventing one.
    weeklyTargetAmount: { type: Number, default: 0 },
    trustScore: { type: Number, default: 0 },
    tier: { type: String, enum: ['TSP', 'SP', 'Senior SP'], default: 'TSP' }, // job-count-based ladder, recomputed in Phase 6 service layer
    payoutMethods: [payoutMethodSchema],
    joinedAt: Date,
  },
  { timestamps: true },
);

applyStandardPlugins(serviceProviderSchema, { prefix: ID_PREFIXES.SERVICE_PROVIDER });

export const ServiceProvider = mongoose.models.ServiceProvider || mongoose.model('ServiceProvider', serviceProviderSchema);
