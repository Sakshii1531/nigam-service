import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
import { generateHumanId } from '../shared/idGenerator.js';
import { addressSchema } from './address.schema.js';
import { paymentMethodSchema } from './paymentMethod.schema.js';
import { ID_PREFIXES, ROLES } from '../../config/constants.js';

const userSchema = new mongoose.Schema(
  {
    role: { type: String, enum: Object.values(ROLES), required: true, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, index: true, sparse: true },
    alternatePhone: String,
    email: { type: String, index: true, sparse: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    // Set when an account is provisioned with a temporary credential (ASM or
    // brand administrator) that the holder must replace before
    // continuing past login. Generic on User rather than ASM-specific: any
    // future admin-provisioned role can reuse the same forced-change flow.
    mustChangePassword: { type: Boolean, default: false },
    avatarUrl: String,
    addresses: [addressSchema],
    paymentMethods: [paymentMethodSchema],

    // Customer-only fields — harmless left unused for other roles, avoids a fragile
    // discriminator hierarchy for what's currently a handful of extra fields.
    walletCoins: { type: Number, default: 0 },
    level: { type: Number, default: 1 },
    xp: { type: Number, default: 0 },
    spinsLeft: { type: Number, default: 3 },
    // Daily spin allowance (Rewards Program): the day (IST, YYYY-MM-DD) the
    // counters below belong to; they start again from zero on a new day.
    spinDay: { type: String, default: null },
    spinsUsedToday: { type: Number, default: 0 },
    // Extra spins won on the wheel today.
    bonusSpins: { type: Number, default: 0 },
    referralCode: { type: String, unique: true, sparse: true },
    referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    membershipTier: { type: String, enum: ['Silver', 'Gold', 'Plus Gold', 'Diamond', 'Platinum'], default: null },
    source: { type: String, enum: ['B2B', 'B2C', 'AMC', 'Extended Warranty'], default: 'B2C' },

    // brand_admin-only: which brand this account is scoped to (enforced by requireBrandScope in Phase 3).
    brand: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand', default: null, index: true },

    // Brand staff: the employee number the brand knows this person by. Shown
    // with every decision they make (docs/brand-crm README D10).
    employeeId: { type: String, trim: true },
    department: { type: String, trim: true },

    // Internal Super Admin staff (`sub_admin`) org & geo scope.
    // 'all' = All India (unrestricted); 'state' = multi-state (`states[]`);
    // 'city' = specific cities (`zones[]`). Never affects super_admin/customer/provider/brand.
    designation: { type: String, trim: true, default: '' },
    scopeType: { type: String, enum: ['all', 'state', 'city'], default: 'all' },
    states: { type: [String], default: [] },
    zones: [{ type: mongoose.Schema.Types.ObjectId, ref: 'City' }],

    // RBAC assignment — the roles/permissions this user has, distinct from the coarse
    // `role` field above (which just says which of the 4 apps they log into).
    assignedRoles: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Role' }],

    status: { type: String, enum: ['Active', 'Suspended', 'Pending'], default: 'Active', index: true },
    lastActiveAt: Date,

    // FCM device tokens — one entry per registered device (mobile push via Firebase).
    // Populated via POST /notifications/device-token; stale tokens are pruned
    // automatically when FCM returns registration-token-not-registered.
    fcmTokens: [{ type: String }],

    // Only meaningful for role: 'customer' (brand-admin's Customers.jsx uses CUST-###) —
    // not wired through the generic humanIdPlugin like other models, since that plugin
    // assumes one prefix per collection and User covers all 4 roles.
    humanId: { type: String, unique: true, sparse: true, index: true },
  },
  { timestamps: true },
);

// Partial, not sparse: a *compound* sparse index only excludes documents missing
// EVERY indexed field, not just one — since `role` is always present, `sparse` here
// would still index every phone-less user as phone:null and collide with each other.
// An explicit partialFilterExpression is unambiguous: only documents that actually
// have a `phone` (or `email`) participate in that unique constraint.
userSchema.index({ phone: 1, role: 1 }, { unique: true, partialFilterExpression: { phone: { $exists: true } } });
userSchema.index({ email: 1, role: 1 }, { unique: true, partialFilterExpression: { email: { $exists: true } } });

// Employee IDs are unique within a brand, not across brands.
userSchema.index(
  { brand: 1, employeeId: 1 },
  { unique: true, partialFilterExpression: { employeeId: { $type: 'string' }, role: 'brand_admin' } },
);

userSchema.pre('save', async function assignCustomerHumanId() {
  if (this.isNew && !this.humanId && this.role === ROLES.CUSTOMER) {
    this.humanId = await generateHumanId(ID_PREFIXES.CUSTOMER);
  }
});

applyStandardPlugins(userSchema);

export const User = mongoose.models.User || mongoose.model('User', userSchema);
