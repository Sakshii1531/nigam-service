import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
import { watchCatalogueWrites } from '../catalog/catalogCache.js';

// Singleton doc (service layer enforces exactly one exists) — platform-wide config
// surfaced across super-admin's Settings.jsx tabs.
const platformSettingsSchema = new mongoose.Schema(
  {
    customerInvoiceIssuer: { type: mongoose.Schema.Types.Mixed, default: undefined },
    platformName: { type: String, default: 'Nigam Care' },
    logoUrl: String,
    supportEmail: String,
    maintenanceMode: { type: Boolean, default: false },
    emailNotifications: { type: Boolean, default: true },
    smsNotifications: { type: Boolean, default: true },
    pushNotifications: { type: Boolean, default: true },
    twoFactorEnabled: { type: Boolean, default: false },
    razorpayKeyId: String,
    brandInvoiceDay: { type: Number, min: 1, max: 28, default: 1 },
    brandInvoiceAutoDraft: { type: Boolean, default: true },
    defaultGstPercent: { type: Number, default: 18 },

    // Loyalty config (BACKEND_CONTEXT.md §6.3) — coin_rate and referral bonus have
    // no dedicated model (unlike LoyaltyMilestone/Membership/SpinWheelConfig,
    // which are collections of rows); they're single platform-wide numbers, so
    // they live here rather than as a one-row collection of their own.
    coinConversionRate: { type: Number, default: 10 }, // coins per ₹1 — matches wallet.service.js's existing convention
    referralBonusAmount: { type: Number, default: 100 }, // ₹ credited (as coins) per successful referral, to the referrer
    // % off the referred (new) customer's first booking. Stored as platform
    // config alongside referralBonusAmount (LoyaltyProgram.jsx's "Global
    // Referral Multipliers" edits both together) — not yet wired into
    // booking/checkout pricing, which is separate, unbuilt work.
    refereeDiscountPercent: { type: Number, default: 10 },

    // Markup applied over a spare part's cost price when no part-specific
    // override is set — the SpareParts console displays and edits this.
    defaultSparePartMarkupPercent: { type: Number, default: 20 },

    // Share of the total taken as an advance when a customer picks "pay advance".
    bookingAdvancePercent: { type: Number, default: 20 },
    // Paid to a service provider who travelled to a job the customer then cancelled
    // or was unavailable for. 0 disables the payment entirely.
    visitFeeAmount: { type: Number, default: 150 },

    // NCC payment instructions & self-service limits shown to partners for
    // their refundable spare-parts security deposit (Razorpay & manual proof).
    depositPaymentInfo: {
      upiId: { type: String, trim: true, default: '' },
      accountName: { type: String, trim: true, default: '' },
      bankName: { type: String, trim: true, default: '' },
      accountNumber: { type: String, trim: true, default: '' },
      ifscCode: { type: String, trim: true, default: '' },
      minDepositAmount: { type: Number, min: 1, default: 500 },
      maxDepositAmount: { type: Number, min: 1, default: 500000 },
      depositPresets: { type: [Number], default: [5000, 10000, 15000, 20000, 50000] },
    },

    // Super Admin sidebar arrangement chosen in Settings → Sidebar:
    // { sections: [{ id, label, items: [menu path, ...] }] }. Unset = default menu.
    adminSidebarLayout: { type: mongoose.Schema.Types.Mixed, default: undefined },

    // Partner warranty stage deadlines in hours (docs/partner-warranty
    // Phase 9) — platform defaults; a brand's own warrantySla overrides them.
    warrantySla: {
      responseHours: { type: Number, default: 2 },
      approvalHours: { type: Number, default: 24 },
      assignmentHours: { type: Number, default: 4 },
      visitHours: { type: Number, default: 48 },
      resolutionHours: { type: Number, default: 168 },
    },

    // AMC v2 — Automated expiry & reminder lifecycle settings (Super Admin configurable).
    amcLifecycle: {
      autoExpireEnabled: { type: Boolean, default: true },
      reminderDays: { type: [Number], default: [30, 15, 7] },
      renewalWindowDays: { type: Number, default: 30, min: 1, max: 180 },
    },

    // Partner Wallet Withdrawal settings (Super Admin configurable).
    partnerPayouts: {
      minWithdrawalAmount: { type: Number, default: 2000, min: 0, max: 500000 },
      quickPayoutEnabled: { type: Boolean, default: false },
      quickPayoutFeePercent: { type: Number, default: 2, min: 0, max: 20 },
    },
  },
  { timestamps: true },
);

applyStandardPlugins(platformSettingsSchema);
// Writes drop the cached customer category trees (catalogCache.js).
platformSettingsSchema.plugin(watchCatalogueWrites);

export const PlatformSettings = mongoose.models.PlatformSettings || mongoose.model('PlatformSettings', platformSettingsSchema);
