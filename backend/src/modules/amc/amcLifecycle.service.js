// AMC v2 — Phase 4: Admin-Configurable Expiry Reminders, Auto-Expiry Cron &
// Early-Renewal Stacking Flow.
//
// Guarantees:
//   - Zero hardcoded limits: reminderDays (default [30, 15, 7]), renewalWindowDays
//     (default 30), and autoExpireEnabled (default true) live in PlatformSettings.
//   - Spam-free notifications: every expiry/reminder notification carries a unique
//     dedupeKey (amc:<id>:exp_<N>d / amc:<id>:expired).
//   - Respects per-plan carryForwardPolicy & graceDays before marking Expired.
//   - Early renewal stacks validity AFTER the old expiryDate so the customer loses 0 days.
//   - Previous subscription history stays 100% intact (new linked AMC with isRenewal: true).
import mongoose from 'mongoose';
import { PlatformSettings } from '../super-admin/platformSettings.model.js';
import { AMCPlan } from '../warranty-amc-exchange/amcPlan.model.js';
import { AMCSubscription } from '../warranty-amc-exchange/amcSubscription.model.js';
import { logAudit } from '../shared/auditLog.js';
import { emit as emitNotification } from '../notifications/notification.service.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { addMonthsClamped } from './amcSchedule.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_AMC_LIFECYCLE = Object.freeze({
  autoExpireEnabled: true,
  reminderDays: Object.freeze([30, 15, 7]),
  renewalWindowDays: 30,
});

/** Normalize & sort reminder days descending (unique ints in 1..180). */
export function normalizeReminderDays(raw) {
  if (!Array.isArray(raw)) return [...DEFAULT_AMC_LIFECYCLE.reminderDays];
  const cleaned = [...new Set(
    raw
      .map((d) => Math.round(Number(d)))
      .filter((d) => Number.isFinite(d) && d >= 1 && d <= 180),
  )].sort((a, b) => b - a);
  return cleaned.length ? cleaned.slice(0, 6) : [...DEFAULT_AMC_LIFECYCLE.reminderDays];
}

/** Read admin-configured AMC lifecycle settings with safe defaults. */
export async function getAmcLifecycleSettings() {
  const doc = await PlatformSettings.findOne().select('amcLifecycle').lean();
  const cfg = doc?.amcLifecycle || {};
  return {
    autoExpireEnabled: cfg.autoExpireEnabled !== false,
    reminderDays: normalizeReminderDays(cfg.reminderDays),
    renewalWindowDays: Math.min(180, Math.max(1, Math.round(Number(cfg.renewalWindowDays || DEFAULT_AMC_LIFECYCLE.renewalWindowDays)))),
  };
}

/** Save admin-configured AMC lifecycle settings. */
export async function updateAmcLifecycleSettings(input, actor) {
  const reminderDays = normalizeReminderDays(input?.reminderDays);
  if (!reminderDays.length) {
    throw new ApiError(400, 'Add at least one reminder day between 1 and 180');
  }
  const renewalWindowDays = Math.round(Number(input?.renewalWindowDays ?? DEFAULT_AMC_LIFECYCLE.renewalWindowDays));
  if (!Number.isFinite(renewalWindowDays) || renewalWindowDays < 1 || renewalWindowDays > 180) {
    throw new ApiError(400, 'Renewal window must be between 1 and 180 days');
  }
  const autoExpireEnabled = Boolean(input?.autoExpireEnabled);

  await PlatformSettings.findOneAndUpdate(
    {},
    {
      $set: {
        amcLifecycle: { autoExpireEnabled, reminderDays, renewalWindowDays },
      },
    },
    { upsert: true, new: true },
  );

  await logAudit({
    user: actor.id,
    action: `Updated AMC expiry settings: reminders [${reminderDays.join(', ')}]d, renewal window ${renewalWindowDays}d, auto-expire ${autoExpireEnabled ? 'ON' : 'OFF'}`,
    type: 'System',
    entityType: 'PlatformSettings',
  });

  return { autoExpireEnabled, reminderDays, renewalWindowDays };
}

/** Effective expiry date including plan-level graceDays / grace_30_days. */
export function getEffectiveExpiry(sub) {
  if (!sub?.expiryDate) return null;
  const base = new Date(sub.expiryDate);
  if (Number.isNaN(base.getTime())) return null;
  const snap = sub.planSnapshot || {};
  const configuredGrace = Math.max(0, Number(snap.graceDays || 0));
  const graceDays = snap.carryForwardPolicy === 'grace_30_days'
    ? (configuredGrace || 30)
    : configuredGrace;
  if (!graceDays) return base;
  return new Date(base.getTime() + graceDays * DAY_MS);
}

/** Find the matching reminder threshold (smallest threshold >= daysLeft). */
export function pickReminderThreshold(daysLeft, reminderDays = DEFAULT_AMC_LIFECYCLE.reminderDays) {
  if (daysLeft <= 0) return null;
  const asc = normalizeReminderDays(reminderDays).slice().sort((a, b) => a - b);
  for (const t of asc) {
    if (daysLeft <= t) return t;
  }
  return null;
}

/**
 * Hourly cron sweep:
 *   1. Transitions subscriptions past effective expiry to 'Expired' (when autoExpireEnabled).
 *   2. Marks active subscriptions inside renewalWindowDays as 'Expiring Soon'.
 *   3. Sends deduped customer reminders at configured reminderDays (default 30 / 15 / 7).
 */
export async function runAmcExpirySweep(now = new Date()) {
  const settings = await getAmcLifecycleSettings();
  const subs = await AMCSubscription.find({
    paid: true,
    status: { $in: ['Active', 'Expiring Soon'] },
    expiryDate: { $ne: null },
    $or: [
      { 'inspection.required': { $ne: true } },
      { 'inspection.status': 'Passed' },
    ],
  }).select('_id user humanId status expiryDate planSnapshot visitsRemaining').lean();

  let expired = 0;
  let expiringSoon = 0;
  let reminded = 0;

  for (const sub of subs) {
    const expiry = new Date(sub.expiryDate);
    if (Number.isNaN(expiry.getTime())) continue;
    const effectiveExpiry = getEffectiveExpiry(sub);
    const daysLeft = Math.ceil((expiry.getTime() - now.getTime()) / DAY_MS);

    // Case 1: Past effective expiry (after any configured grace days).
    if (effectiveExpiry && effectiveExpiry.getTime() <= now.getTime()) {
      if (settings.autoExpireEnabled) {
        const res = await AMCSubscription.updateOne(
          { _id: sub._id, status: { $in: ['Active', 'Expiring Soon'] } },
          { $set: { status: 'Expired' } },
        );
        if (res.modifiedCount > 0) {
          expired += 1;
          await emitNotification('amc.update', {
            user: sub.user,
            id: String(sub._id),
            title: 'Your AMC has expired',
            message: `${sub.planSnapshot?.name || 'Your AMC'} (${sub.humanId}) expired on ${expiry.toLocaleDateString('en-IN')}. Renew anytime in My AMC to stay protected.`,
            dedupeKey: `amc:${sub._id}:expired`,
          }).catch(() => {});
        }
      }
      continue;
    }

    // Case 2: Within renewal window or reminder threshold.
    if (daysLeft <= settings.renewalWindowDays && sub.status === 'Active') {
      const res = await AMCSubscription.updateOne(
        { _id: sub._id, status: 'Active' },
        { $set: { status: 'Expiring Soon' } },
      );
      if (res.modifiedCount > 0) expiringSoon += 1;
    }

    const threshold = pickReminderThreshold(daysLeft, settings.reminderDays);
    if (threshold != null) {
      await emitNotification('amc.update', {
        user: sub.user,
        id: String(sub._id),
        title: `AMC expiring in ${Math.max(1, daysLeft)} day${daysLeft === 1 ? '' : 's'}`,
        message: `${sub.planSnapshot?.name || 'Your AMC'} (${sub.humanId}) expires on ${expiry.toLocaleDateString('en-IN')}. Renew early — your new validity starts after your current expiry date.`,
        dedupeKey: `amc:${sub._id}:exp_${threshold}d`,
      }).catch(() => {});
      reminded += 1;
    }
  }

  return { expired, expiringSoon, reminded, settings };
}

/**
 * One-tap customer renewal: creates a new linked AMCSubscription using the
 * latest active plan price. Early renewals stack AFTER old expiryDate so the
 * customer loses 0 days; past renewals start from today.
 */
export async function createRenewalOrder(userId, oldSubId, { key } = {}) {
  if (!mongoose.isValidObjectId(oldSubId)) throw new ApiError(400, 'Invalid AMC id');
  const oldSub = await AMCSubscription.findOne({ _id: oldSubId, user: userId });
  if (!oldSub) throw new ApiError(404, 'AMC not found');
  if (!oldSub.paid) throw new ApiError(409, 'Complete payment on the existing AMC before renewing');
  if (oldSub.status === 'Cancelled' || oldSub.inspection?.status === 'Failed') {
    throw new ApiError(409, 'This AMC cannot be renewed. Please buy a new AMC plan.');
  }

  const checkoutKey = key || `renew_${oldSub._id}_${new Date().toISOString().slice(0, 10)}`;
  const existing = await AMCSubscription.findOne({ user: userId, checkoutKey });
  if (existing) return existing;

  const plan = await AMCPlan.findOne({ _id: oldSub.plan, isActive: true });
  if (!plan) {
    const err = new ApiError(409, 'This AMC plan is no longer active. Please pick a replacement plan for your appliance.');
    err.details = { code: 'PLAN_DISCONTINUED', applianceCategory: oldSub.applianceCategory };
    throw err;
  }

  const pincode = oldSub.address?.pincode || oldSub.pincode || '';
  const allowedPins = Array.isArray(plan.availablePinCodes) ? plan.availablePinCodes.filter(Boolean) : [];
  if (allowedPins.length && !allowedPins.includes(pincode)) {
    throw new ApiError(400, `This AMC plan is currently not available for PIN code ${pincode}`);
  }

  const ageBand = oldSub.ageBand && plan.agePrices?.[oldSub.ageBand] != null ? oldSub.ageBand : (oldSub.ageBand || 'under2');
  const units = Math.max(1, Number(oldSub.units || 1));
  const unitPrice = plan.agePrices?.[ageBand] != null ? plan.agePrices[ageBand] : plan.price;
  const total = unitPrice * units;

  // Carry forward unused visits once if plan policy allows it (per-item for combos).
  const allowCarry = plan.carryForwardPolicy === 'carry_forward_once';
  const isComboRenewal = plan.planType === 'combo' && Array.isArray(plan.comboItems) && plan.comboItems.length > 0;
  const oldByKey = new Map((oldSub.appliances || []).map((a) => [a.itemKey, a]));

  const appliancesSnapshot = isComboRenewal
    ? plan.comboItems.map((ci) => {
        const oldItem = oldByKey.get(ci.categoryKey);
        const itemCarry = allowCarry && oldItem && Number(oldItem.visitsRemaining || 0) > 0
          ? Math.min(Number(oldItem.visitsRemaining), Number(oldItem.visitsTotal || oldItem.visitsRemaining))
          : 0;
        const itemTotal = ci.visitsTotal * units + itemCarry;
        return {
          itemKey: ci.categoryKey,
          categoryKey: ci.categoryKey,
          label: ci.label || ci.categoryKey,
          visitsTotal: itemTotal,
          visitsRemaining: itemTotal,
          carriedForwardVisits: itemCarry,
          frequencyMonths: ci.frequencyMonths ?? plan.frequencyMonths ?? null,
          partnerPayoutPerVisit: ci.partnerPayoutPerVisit ?? plan.partnerPayoutPerVisit ?? null,
        };
      })
    : (() => {
        const singleCarry = allowCarry && Number(oldSub.visitsRemaining || 0) > 0
          ? Math.min(Number(oldSub.visitsRemaining), Number(oldSub.visitsTotal || oldSub.visitsRemaining))
          : 0;
        const singleTotal = Number(plan.visitsTotal || 0) * units + singleCarry;
        return [{
          itemKey: 'main',
          categoryKey: oldSub.applianceCategory,
          label: oldSub.applianceCategory || 'Appliance',
          visitsTotal: singleTotal,
          visitsRemaining: singleTotal,
          carriedForwardVisits: singleCarry,
          frequencyMonths: plan.frequencyMonths ?? null,
          partnerPayoutPerVisit: plan.partnerPayoutPerVisit ?? null,
        }];
      })();

  const carryVisits = appliancesSnapshot.reduce((sum, a) => sum + Number(a.carriedForwardVisits || 0), 0);
  const totalVisits = appliancesSnapshot.reduce((sum, a) => sum + Number(a.visitsTotal || 0), 0);
  const cleanAppliances = appliancesSnapshot.map(({ carriedForwardVisits: _c, ...rest }) => rest);

  const now = new Date();
  const oldExpiry = oldSub.expiryDate ? new Date(oldSub.expiryDate) : null;
  // Early renewal stacks strictly AFTER old expiryDate!
  const startAnchor = oldExpiry && oldExpiry.getTime() > now.getTime() ? oldExpiry : now;
  const nextExpiry = addMonthsClamped(plan.durationMonths || 12, startAnchor);

  const snapshot = {
    id: String(plan._id),
    name: plan.name,
    tier: plan.tier || '',
    planType: plan.planType || 'single',
    activationMode: 'instant',
    serviceType: plan.serviceType || '',
    description: plan.description || '',
    benefits: plan.benefits || [],
    price: unitPrice,
    basePrice: plan.price,
    agePrices: plan.agePrices || {},
    units,
    ageBand,
    total,
    durationMonths: plan.durationMonths,
    visitsTotal: plan.visitsTotal,
    carriedForwardVisits: carryVisits,
    frequencyMonths: plan.frequencyMonths ?? null,
    leadTimeDays: plan.leadTimeDays ?? 7,
    partnerPayoutPerVisit: plan.partnerPayoutPerVisit ?? null,
    comboItems: Array.isArray(plan.comboItems) ? plan.comboItems : [],
    availablePinCodes: allowedPins,
    carryForwardPolicy: plan.carryForwardPolicy || 'expire',
    graceDays: plan.graceDays ?? 0,
    preventiveServices: plan.preventiveServices,
    gasServices: plan.gasServices,
    filterChanges: plan.filterChanges,
    breakdownVisits: plan.breakdownVisits,
    labourCovered: plan.labourCovered,
    partsCovered: plan.partsCovered,
    covered: plan.covered || [],
    notCovered: plan.notCovered || [],
    terms: plan.terms || '',
    applianceCategory: plan.applianceCategory || null,
  };

  const paidNow = total === 0;
  const renewed = await AMCSubscription.create({
    checkoutKey,
    user: userId,
    plan: plan._id,
    planSnapshot: snapshot,
    appliance: oldSub.appliance || null,
    applianceCategory: oldSub.applianceCategory,
    brand: oldSub.brand,
    model: oldSub.inspection?.model || oldSub.model || undefined,
    pincode,
    serviceCity: oldSub.serviceCity || oldSub.address?.city || null,
    units,
    ageBand,
    condition: 'Working',
    activationMode: 'instant',
    isRenewal: true,
    renewedFrom: oldSub._id,
    appliances: cleanAppliances,
    contact: oldSub.contact,
    address: oldSub.address,
    status: paidNow ? 'Active' : 'Pending Activation',
    paid: paidNow,
    paidAt: paidNow ? now : undefined,
    startDate: startAnchor,
    expiryDate: nextExpiry,
    inspection: {
      required: false,
      status: 'Passed',
      at: oldSub.inspection?.at || now,
      by: oldSub.inspection?.by || null,
      byName: oldSub.inspection?.byName || 'Verified on prior AMC',
      serialNumber: oldSub.inspection?.serialNumber || undefined,
      model: oldSub.inspection?.model || oldSub.model || undefined,
      note: `Renewed from ${oldSub.humanId}`,
    },
    termsAcceptedAt: now,
    visitsTotal: totalVisits,
    visitsRemaining: totalVisits,
  });

  return renewed;
}
