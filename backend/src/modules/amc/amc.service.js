// AMC (Annual Maintenance Contract) — its own purchase journey, separate from
// NCC Shield, per the client's Buy Section brief ("each module must have an
// independent purchase journey, pricing structure, eligibility rules and admin
// configuration").
//
// The journey is kept as short as Onsitego's: appliance -> age, plan and units
// -> one checkout (brand, address, condition, terms) -> pay -> book the first
// visit. The customer uploads nothing. On the first visit the technician checks
// the actual product (photo of it and of its serial label, serial and model);
// the cover starts that day. A product that fails the check is not covered and
// NCC decides the refund. The brief allows the check "during physical
// inspection" (Buy Section §3, step 3).
import mongoose from 'mongoose';
import { AMCPlan } from '../warranty-amc-exchange/amcPlan.model.js';
import { AMCSubscription } from '../warranty-amc-exchange/amcSubscription.model.js';
import { AMCVisit } from '../warranty-amc-exchange/amcVisit.model.js';
import { protectionState } from '../warranty-amc-exchange/protectionActivation.js';
import { Category } from '../catalog/category.model.js';
import { ProductType } from '../catalog/productType.model.js';
import { CatalogueBrand } from '../catalog/catalogueBrand.model.js';
import { OwnedAppliance } from '../service-requests/ownedAppliance.model.js';
import { ServiceRequest } from '../service-requests/serviceRequest.model.js';
import { Job } from '../service-provider/job.model.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { User } from '../auth/user.model.js';
import { Payment } from '../payments-wallet/payment.model.js';
import { createRazorpayOrder, verifyRazorpaySignature, verifyCapturedPayment, findCapturedPayment, refundPayment } from '../payments-wallet/paymentGateway.js';
import { storeUploadedFile } from '../shared/fileUpload.js';
import { logAudit } from '../shared/auditLog.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { env } from '../../config/env.js';
import { emit as emitNotification, emitToAdmins } from '../notifications/notification.service.js';
import { generateVisitsForSubscription } from './amcSchedule.service.js';
import { getAmcLifecycleSettings, getEffectiveExpiry, createRenewalOrder } from './amcLifecycle.service.js';

export const AGE_BANDS = { under2: 'Less than 2 years', from2to5: '2 to 5 years', over5: 'More than 5 years' };
export const CONDITIONS = ['Working', 'Needs repair'];
const IN_FLIGHT = { status: { $nin: ['Cancelled', 'Customer Confirmation', 'Closed'] } };
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function addMonths(months, from = new Date()) {
  const end = new Date(from); const day = end.getDate();
  end.setDate(1); end.setMonth(end.getMonth() + months);
  end.setDate(Math.min(day, new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate()));
  return end;
}
const unitPrice = (plan, band) => (plan.agePrices?.[band] != null ? plan.agePrices[band] : plan.price);
const lowest = (plan) => Math.min(plan.price, ...Object.values(plan.agePrices || {}).filter((v) => v != null));

const normalizePin = (pin) => {
  const clean = String(pin || '').replace(/\D/g, '').slice(0, 6);
  return /^[1-9]\d{5}$/.test(clean) ? clean : '';
};

/** Empty availablePinCodes means the plan is available everywhere. */
export function isPlanAvailableInPin(plan, pincode) {
  const allowed = Array.isArray(plan?.availablePinCodes) ? plan.availablePinCodes.filter(Boolean) : [];
  if (!allowed.length) return true;
  const pin = normalizePin(pincode);
  if (!pin) return false;
  return allowed.includes(pin);
}

/** What the plan card shows; the same fields are frozen on a purchase. */
export function planView(p) {
  return {
    id: String(p._id || p.id), name: p.name, tier: p.tier || '', planType: p.planType || 'single',
    activationMode: p.activationMode || 'first_visit_check', serviceType: p.serviceType || '',
    description: p.description || '', benefits: p.benefits || [],
    price: p.price, agePrices: p.agePrices || {}, fromPrice: lowest(p), durationMonths: p.durationMonths, visitsTotal: p.visitsTotal,
    frequencyMonths: p.frequencyMonths ?? null, leadTimeDays: p.leadTimeDays ?? 7,
    partnerPayoutPerVisit: p.partnerPayoutPerVisit ?? null,
    comboItems: Array.isArray(p.comboItems) ? p.comboItems : [],
    availablePinCodes: Array.isArray(p.availablePinCodes) ? p.availablePinCodes : [],
    availableStates: Array.isArray(p.availableStates) ? p.availableStates : [],
    availableCities: Array.isArray(p.availableCities) ? p.availableCities : [],
    carryForwardPolicy: p.carryForwardPolicy || 'expire',
    graceDays: p.graceDays ?? 0,
    preventiveServices: p.preventiveServices, gasServices: p.gasServices, filterChanges: p.filterChanges, breakdownVisits: p.breakdownVisits,
    labourCovered: p.labourCovered, partsCovered: p.partsCovered, covered: p.covered || [], notCovered: p.notCovered || [], terms: p.terms || '',
    maxUnits: p.maxUnits || 5, isPopular: Boolean(p.isPopular), applianceCategory: p.applianceCategory || null,
  };
}

// ── Catalogue (public) ───────────────────────────────────────────────────────
export async function appliances(pincode = '') {
  const pin = normalizePin(pincode);
  const allPlans = await AMCPlan.find({ isActive: true }).lean();
  // When a valid 6-digit PIN is entered, show only plans eligible in that PIN.
  const plans = pin ? allPlans.filter((p) => isPlanAvailableInPin(p, pin)) : allPlans;
  const generic = plans.filter((p) => !p.applianceCategory && p.planType !== 'combo');
  const keys = [...new Set([
    ...plans.map((p) => p.applianceCategory).filter(Boolean),
    ...plans.flatMap((p) => (p.comboItems || []).map((i) => i.categoryKey)).filter(Boolean),
  ])];
  const withProducts = generic.length ? await ProductType.find({ isActive: true }).distinct('category') : [];
  const categories = await Category.find({ isActive: true, $or: [{ key: { $in: keys } }, { _id: { $in: withProducts } }] }).select('key name sortOrder imageUrl').lean();
  return categories
    .map((c) => {
      const all = [
        ...plans.filter((p) => p.applianceCategory === c.key),
        ...plans.filter((p) => p.planType === 'combo' && (p.comboItems || []).some((i) => i.categoryKey === c.key)),
        ...generic,
      ];
      return { appliance: c.key, name: c.name, imageUrl: c.imageUrl || null, fromPrice: all.length ? Math.min(...all.map(lowest)) : 0, planCount: all.length, sortOrder: c.sortOrder ?? 0 };
    })
    .filter((a) => a.planCount)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map(({ sortOrder: _s, ...a }) => a);
}

export async function comboPlans(pincode = '') {
  const pin = normalizePin(pincode);
  const plans = await AMCPlan.find({ isActive: true, planType: 'combo' }).sort({ displayOrder: 1, price: 1 }).lean();
  return (pin ? plans.filter((p) => isPlanAvailableInPin(p, pin)) : plans).map(planView);
}

/** Returns ALL active AMC plans (single, multi-visit, combo), optionally filtered by PIN. */
export async function allPlans(pincode = '') {
  const pin = normalizePin(pincode);
  const plans = await AMCPlan.find({ isActive: true }).sort({ displayOrder: 1, price: 1 }).lean();
  return (pin ? plans.filter((p) => isPlanAvailableInPin(p, pin)) : plans).map(planView);
}

export async function plansFor(appliance, pincode = '') {
  const category = await Category.findOne({ key: String(appliance), isActive: true }).select('key name imageUrl').lean();
  if (!category) throw new ApiError(404, 'This appliance is not available for AMC');
  const pin = normalizePin(pincode);
  const [rawPlans, brands] = await Promise.all([
    AMCPlan.find({
      isActive: true,
      $or: [
        { applianceCategory: { $in: [category.key, null] }, planType: { $ne: 'combo' } },
        { planType: 'combo', 'comboItems.categoryKey': category.key },
      ],
    }).sort({ displayOrder: 1, price: 1 }).lean(),
    CatalogueBrand.find({ isActive: true, categories: category.key }).select('name').sort({ name: 1 }).lean(),
  ]);
  const plans = pin ? rawPlans.filter((p) => isPlanAvailableInPin(p, pin)) : rawPlans;
  plans.sort((a, b) => Number(!a.applianceCategory) - Number(!b.applianceCategory));
  return { appliance: { key: category.key, name: category.name, imageUrl: category.imageUrl || null }, plans: plans.map(planView), brands: brands.map((b) => b.name), ageBands: AGE_BANDS, conditions: CONDITIONS, pincode: pin || null };
}

/** Server-side price for a selection; the checkout must agree with it. */
export async function quote({ plan: planId, ageBand, units = 1 }) {
  if (!mongoose.isValidObjectId(planId)) throw new ApiError(400, 'Choose a plan');
  const plan = await AMCPlan.findOne({ _id: planId, isActive: true });
  if (!plan) throw new ApiError(404, 'This plan is no longer available');
  if (!AGE_BANDS[ageBand]) throw new ApiError(400, 'Choose how old the appliance is');
  const max = plan.maxUnits || 5;
  if (!Number.isInteger(units) || units < 1 || units > max) throw new ApiError(400, `This plan covers 1 to ${max} appliances in one purchase`);
  if (!(plan.visitsTotal > 0)) throw new ApiError(400, 'This plan has no visits set up yet. Contact NCC.');
  const price = unitPrice(plan, ageBand);
  return { plan, unitPrice: price, units, total: price * units };
}

// ── Checkout and payment (signed-in customer) ────────────────────────────────
export async function createOrder(userId, input) {
  const existing = await AMCSubscription.findOne({ user: userId, checkoutKey: input.key });
  if (existing) return orderView(existing);
  const { plan, unitPrice: price, units, total } = await quote(input);
  if (total !== input.expectedPrice) throw new ApiError(409, 'The price changed. Check the new price and try again.');
  const category = input.appliance;
  if (plan.planType === 'combo') {
    const covers = (plan.comboItems || []).some((i) => i.categoryKey === category);
    if (!covers) throw new ApiError(400, 'This combo plan does not include that appliance');
  } else if (plan.applianceCategory && plan.applianceCategory !== category) {
    throw new ApiError(400, 'This plan does not cover that appliance');
  }
  if (!isPlanAvailableInPin(plan, input.address.pincode)) {
    throw new ApiError(400, `This AMC plan is not available for PIN code ${input.address.pincode}`);
  }
  if (!(await Category.exists({ key: category, isActive: true }))) throw new ApiError(400, 'This appliance is not available for AMC');
  const brand = await CatalogueBrand.findOne({ isActive: true, categories: category, nameKey: String(input.brand || '').trim().toLowerCase() }).select('name').lean();
  if (!brand) throw new ApiError(400, 'Choose your appliance brand from the list');
  if (!CONDITIONS.includes(input.condition)) throw new ApiError(400, 'Tell us whether the appliance is working');
  if (!input.acceptTerms) throw new ApiError(400, 'Accept the AMC terms and conditions');
  const user = await User.findById(userId).select('name phone email');
  const categoryName = (await Category.findOne({ key: category }).select('name').lean())?.name || category;
  // The appliance record the visits are booked against; the technician fills in
  // the serial number and model on the first visit.
  const appliance = await OwnedAppliance.create({ user: userId, category, brand: brand.name, modelNumber: (input.model || '').trim() || undefined, nickname: `${brand.name} ${categoryName}`.slice(0, 80) });
  const activationMode = plan.activationMode || 'first_visit_check';
  const snapshot = { ...planView(plan), price, basePrice: plan.price, units, ageBand: input.ageBand, total };
  const visits = plan.visitsTotal * units;
  const appliancesSnapshot = plan.planType === 'combo' && plan.comboItems?.length
    ? plan.comboItems.map((ci) => ({
        itemKey: ci.categoryKey,
        categoryKey: ci.categoryKey,
        label: ci.label || ci.categoryKey,
        visitsTotal: ci.visitsTotal * units,
        visitsRemaining: ci.visitsTotal * units,
        frequencyMonths: ci.frequencyMonths ?? plan.frequencyMonths ?? null,
        partnerPayoutPerVisit: ci.partnerPayoutPerVisit ?? plan.partnerPayoutPerVisit ?? null,
      }))
    : [{
        itemKey: 'main',
        categoryKey: category,
        label: categoryName,
        visitsTotal: visits,
        visitsRemaining: visits,
        frequencyMonths: plan.frequencyMonths ?? null,
        partnerPayoutPerVisit: plan.partnerPayoutPerVisit ?? null,
      }];
  const now = new Date();
  const paidNow = total === 0;
  const instantActive = paidNow && activationMode === 'instant';
  let sub;
  try {
    sub = await AMCSubscription.create({
      checkoutKey: input.key, user: userId, plan: plan._id, planSnapshot: snapshot, appliance: appliance._id, applianceCategory: category,
      brand: brand.name, model: (input.model || '').trim() || undefined, pincode: input.address.pincode, serviceCity: input.address.city || null, units, ageBand: input.ageBand, condition: input.condition,
      activationMode, appliances: appliancesSnapshot,
      contact: { name: input.contact?.name || user.name, phone: input.contact?.phone || user.phone, email: input.contact?.email ?? user.email ?? '' },
      address: { line: input.address.line, city: input.address.city, state: input.address.state, pincode: input.address.pincode },
      status: instantActive ? 'Active' : 'Pending Activation', paid: paidNow, paidAt: paidNow ? now : undefined,
      startDate: instantActive ? now : undefined,
      inspection: { required: activationMode !== 'instant', status: activationMode === 'instant' ? 'Passed' : 'Due' }, termsAcceptedAt: now,
      // Provisional end date for first_visit_check; exact end date for instant.
      expiryDate: addMonths(plan.durationMonths, now), visitsTotal: visits, visitsRemaining: visits,
    });
  } catch (error) {
    await OwnedAppliance.deleteOne({ _id: appliance._id });
    if (error.code === 11000) { const again = await AMCSubscription.findOne({ user: userId, checkoutKey: input.key }); if (again) return orderView(again); }
    throw error;
  }
  if (sub.paid) await afterPaid(sub);
  return orderView(sub);
}

async function owned(userId, id) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid AMC id');
  const sub = await AMCSubscription.findOne({ _id: id, user: userId });
  if (!sub) throw new ApiError(404, 'AMC not found');
  return sub;
}
const gateway = (payment) => ({ orderId: payment.gatewayRef, amount: Math.round(payment.amount * 100), currency: 'INR', keyId: env.razorpay.keyId });
const amountOf = (sub) => sub.planSnapshot?.total ?? (sub.planSnapshot?.price || 0) * (sub.units || 1);

export async function startPayment(userId, id) {
  const sub = await owned(userId, id);
  if (sub.paid) return { ...(await orderView(sub)), razorpay: null };
  if (sub.status === 'Cancelled') throw new ApiError(409, 'This AMC order was cancelled');
  const filter = { user: userId, targetType: 'amc', targetId: sub._id };
  let payment = await Payment.findOne({ ...filter, status: { $in: ['Pending', 'Success'] } }).sort({ createdAt: -1 });
  if (!payment) {
    const order = await createRazorpayOrder({ amount: amountOf(sub), receipt: `amc_${sub.id}`, notes: { amc: sub.id } });
    payment = await Payment.create({ ...filter, amount: amountOf(sub), method: 'UPI', status: 'Pending', gatewayRef: order.id });
  }
  return { ...(await orderView(sub)), razorpay: gateway(payment) };
}

async function markPaid(sub, payment, paymentId, capture) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      if (await Payment.exists({ razorpayPaymentId: paymentId, status: 'Success', _id: { $ne: payment._id } }).session(session)) throw new ApiError(409, 'This payment was already used');
      await Payment.updateOne({ _id: payment._id }, { $set: { status: 'Success', razorpayPaymentId: paymentId, method: ({ card: 'Card', netbanking: 'NetBanking', wallet: 'Wallet' })[capture.method] || 'UPI' } }, { session });
      await AMCSubscription.updateOne({ _id: sub._id, paid: false }, { $set: { paid: true, paidAt: new Date() } }, { session });
    });
  } finally { await session.endSession(); }
  await afterPaid(await AMCSubscription.findById(sub._id));
}

export async function confirmPayment(userId, id, { razorpayPaymentId, razorpaySignature }) {
  const sub = await owned(userId, id);
  if (sub.paid) return orderView(sub);
  const payment = await Payment.findOne({ user: userId, targetType: 'amc', targetId: sub._id, status: { $in: ['Pending', 'Success'] } }).sort({ createdAt: -1 });
  if (!payment) throw new ApiError(400, 'Start the payment first');
  if (!verifyRazorpaySignature({ orderId: payment.gatewayRef, paymentId: razorpayPaymentId, signature: razorpaySignature })) throw new ApiError(400, 'Payment signature verification failed');
  const capture = await verifyCapturedPayment({ orderId: payment.gatewayRef, paymentId: razorpayPaymentId, amount: payment.amount });
  await markPaid(sub, payment, razorpayPaymentId, capture);
  return orderView(await AMCSubscription.findById(sub._id));
}

/** Razorpay webhook / sweep, or the customer's "check payment" button. */
export async function reconcilePayment(payment) {
  const sub = await AMCSubscription.findById(payment.targetId);
  if (!sub || sub.paid || (!sub.inspection?.required && !sub.planSnapshot?.activationMode)) return null;
  const paymentId = await findCapturedPayment(payment.gatewayRef);
  if (!paymentId) throw new ApiError(409, 'No completed payment found yet. Wait a moment and check again.');
  const capture = await verifyCapturedPayment({ orderId: payment.gatewayRef, paymentId, amount: payment.amount });
  await markPaid(sub, payment, paymentId, capture);
  return AMCSubscription.findById(sub._id);
}
export async function checkPayment(userId, id) {
  const sub = await owned(userId, id);
  if (sub.paid) return orderView(sub);
  const payment = await Payment.findOne({ user: userId, targetType: 'amc', targetId: sub._id, status: 'Pending' }).sort({ createdAt: -1 });
  if (!payment) throw new ApiError(400, 'Start the payment first');
  await reconcilePayment(payment);
  return orderView(await AMCSubscription.findById(sub._id));
}

async function afterPaid(sub) {
  if (!sub?.paid) return;
  const isInstant = (sub.activationMode || sub.planSnapshot?.activationMode) === 'instant';
  if (isInstant) {
    const now = new Date();
    const months = sub.planSnapshot?.durationMonths || 12;
    // Early renewal stacks strictly AFTER the old expiryDate (never overwrites a future startDate).
    const anchor = sub.isRenewal && sub.startDate && new Date(sub.startDate).getTime() > now.getTime()
      ? new Date(sub.startDate)
      : (sub.status === 'Active' && sub.startDate ? new Date(sub.startDate) : now);
    const expiry = sub.status === 'Active' && sub.expiryDate ? new Date(sub.expiryDate) : addMonths(months, anchor);
    if (sub.status !== 'Active') {
      await AMCSubscription.updateOne(
        { _id: sub._id, status: 'Pending Activation' },
        { $set: { status: 'Active', startDate: anchor, expiryDate: expiry, 'inspection.required': false, 'inspection.status': 'Passed', 'inspection.at': sub.inspection?.at || now } },
      );
    }
    const activeSub = await AMCSubscription.findById(sub._id);
    await generateVisitsForSubscription(activeSub, anchor).catch((err) => console.warn('[amc-schedule] instant generation failed:', err.message));
    await emitNotification('amc.update', {
      user: sub.user,
      id: sub.id,
      title: sub.isRenewal ? 'Your AMC renewal is confirmed!' : 'Your AMC is active!',
      message: `${sub.planSnapshot?.name || 'Your AMC'} is active from ${anchor.toLocaleDateString('en-IN')} until ${expiry.toLocaleDateString('en-IN')}. Your service schedule is ready.`,
      dedupeKey: `amc:${sub._id}:paid`,
    });
    return;
  }
  await emitNotification('amc.update', { user: sub.user, id: sub.id, title: 'AMC payment received', message: `Payment received for ${sub.planSnapshot?.name || 'your AMC'}. Book your first visit: our technician checks the appliance and your AMC starts that day.`, dedupeKey: `amc:${sub._id}:paid` });
}

/** One-tap renewal wrapper: creates linked order, activates immediately if ₹0, returns orderView. */
export async function renewSubscription(userId, oldSubId, body = {}) {
  const renewed = await createRenewalOrder(userId, oldSubId, body);
  if (renewed.paid && renewed.status === 'Active') {
    await generateVisitsForSubscription(renewed, renewed.startDate || new Date()).catch((err) => console.warn('[amc-schedule] renewal generation failed:', err.message));
    await emitNotification('amc.update', {
      user: renewed.user,
      id: renewed.id,
      title: 'Your AMC renewal is confirmed!',
      message: `${renewed.planSnapshot?.name || 'Your AMC'} is active until ${new Date(renewed.expiryDate).toLocaleDateString('en-IN')}.`,
      dedupeKey: `amc:${renewed._id}:paid`,
    });
  }
  return orderView(renewed);
}

// ── What the customer sees ───────────────────────────────────────────────────
async function openBookings(ids) {
  const rows = await ServiceRequest.aggregate([{ $match: { amcSubscription: { $in: ids }, ...IN_FLIGHT } }, { $group: { _id: '$amcSubscription', n: { $sum: 1 } } }]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

/** One word for where the AMC is, for the customer and NCC. */
export function stageOf(sub, open = 0, now = new Date()) {
  if (!sub.inspection?.required) {
    if (sub.status === 'Expiring Soon') return 'Expiring Soon';
    if (sub.status === 'Expired') return 'Expired';
    const eff = getEffectiveExpiry(sub);
    if (sub.paid && eff && eff <= now) return 'Expired';
    const legacy = protectionState('amc', sub, now);
    return legacy === 'Allowance used' ? 'Visits used' : legacy;
  }
  if (sub.status === 'Cancelled') return sub.inspection.status === 'Failed' ? 'Not accepted' : 'Cancelled';
  if (!sub.paid) return 'Payment pending';
  if (sub.inspection.status === 'Due') return open ? 'First visit booked' : 'Book first visit';
  if (sub.inspection.status === 'Failed') return 'Not accepted';
  const eff = getEffectiveExpiry(sub);
  if (!sub.expiryDate || (eff ? eff <= now : new Date(sub.expiryDate) <= now) || sub.status === 'Expired') return 'Expired';
  if (sub.status === 'Expiring Soon') return 'Expiring Soon';
  if (sub.visitsRemaining <= 0) return 'Visits used';
  return 'Active';
}

async function orderView(sub, open, lifecycleCfg = null) {
  const json = sub.toJSON ? sub.toJSON() : sub;
  const count = open ?? (await openBookings([sub._id])).get(String(sub._id)) ?? 0;
  const stage = stageOf(sub, count);
  const cfg = lifecycleCfg || await getAmcLifecycleSettings();
  const now = Date.now();
  const expMs = json.expiryDate ? new Date(json.expiryDate).getTime() : null;
  const daysToExpiry = expMs != null ? Math.ceil((expMs - now) / (24 * 60 * 60 * 1000)) : null;
  const effectiveExpiryDate = getEffectiveExpiry(sub);
  const canRenew = Boolean(
    json.paid
    && ['Active', 'Expiring Soon', 'Expired', 'Visits used'].includes(stage)
    && (stage === 'Expired' || stage === 'Visits used' || (daysToExpiry != null && daysToExpiry <= cfg.renewalWindowDays)),
  );
  return {
    id: json.id || String(sub._id), number: json.humanId, stage, plan: json.planSnapshot || null, units: json.units, ageBand: json.ageBand, condition: json.condition,
    applianceCategory: json.applianceCategory, brand: json.brand, model: json.inspection?.model || json.model || '', serialNumber: json.inspection?.serialNumber || '',
    appliance: sub.appliance ? String(sub.appliance._id || sub.appliance) : null,
    contact: json.contact, address: json.address, paid: json.paid, paidAt: json.paidAt, amount: amountOf(sub),
    startDate: json.startDate || null, expiryDate: stage === 'Book first visit' || stage === 'First visit booked' || stage === 'Payment pending' ? null : json.expiryDate,
    effectiveExpiryDate: stage === 'Book first visit' || stage === 'First visit booked' || stage === 'Payment pending' ? null : effectiveExpiryDate,
    daysToExpiry: stage === 'Book first visit' || stage === 'First visit booked' || stage === 'Payment pending' ? null : daysToExpiry,
    visitsTotal: json.visitsTotal, visitsRemaining: json.visitsRemaining,
    completedVisits: Math.max(0, Number(json.visitsTotal || 0) - Number(json.visitsRemaining || 0)),
    activationMode: json.activationMode || json.planSnapshot?.activationMode || 'first_visit_check',
    isRenewal: Boolean(json.isRenewal),
    renewedFrom: json.renewedFrom ? String(json.renewedFrom) : null,
    canRenew,
    appliances: Array.isArray(json.appliances) ? json.appliances : [],
    inspection: json.inspection ? { status: json.inspection.status, at: json.inspection.at, byName: json.inspection.byName, note: json.inspection.note, condition: json.inspection.condition, productPhotoUrl: json.inspection.productPhotoUrl, serialPhotoUrl: json.inspection.serialPhotoUrl } : null,
    refund: json.refund || null, simple: Boolean(json.inspection?.required), legacyActivation: json.activation?.required ? json.activation.status : null,
    canBook: ['Book first visit', 'Active', 'Expiring Soon'].includes(stage) && (!['Active', 'Expiring Soon'].includes(stage) || json.visitsRemaining > count), openBookings: count,
    createdAt: json.createdAt,
  };
}

export async function mine(userId) {
  const [subs, cfg] = await Promise.all([
    AMCSubscription.find({ user: userId, $or: [{ paid: true }, { 'inspection.required': true }] }).sort({ createdAt: -1 }).limit(100),
    getAmcLifecycleSettings(),
  ]);
  const open = await openBookings(subs.map((s) => s._id));
  return Promise.all(subs.map((s) => orderView(s, open.get(String(s._id)) || 0, cfg)));
}

export async function detail(userId, id) {
  const sub = await owned(userId, id);
  const view = await orderView(sub);
  const requests = await ServiceRequest.find({ user: userId, amcSubscription: sub._id }).sort({ createdAt: -1 }).limit(50)
    .select('humanId status createdAt booking').populate({ path: 'booking', select: 'humanId serviceTitle status scheduledDate timeSlot completedAt' });
  const visits = await AMCVisit.find({ subscription: sub._id })
    .populate({ path: 'serviceRequest', select: 'humanId status' })
    .sort({ scheduledDate: 1, visitNumber: 1 })
    .limit(100);
  const nextVisit = visits.find((v) => ['Scheduled', 'Ticket Pending', 'Assigned'].includes(v.status) && v.scheduledDate);
  return {
    ...view,
    nextServiceDate: nextVisit?.scheduledDate || null,
    history: requests.map((r) => ({ id: r.id, number: r.booking?.humanId || r.humanId, title: r.booking?.serviceTitle || 'AMC visit', status: r.booking?.status === 'Cancelled' ? 'Cancelled' : r.status, createdAt: r.createdAt, scheduledDate: r.booking?.scheduledDate, timeSlot: r.booking?.timeSlot, bookingId: r.booking?.id })),
    visits: visits.map((v) => ({
      id: v.id || String(v._id),
      itemKey: v.itemKey || 'main',
      categoryKey: v.categoryKey || sub.applianceCategory || null,
      visitNumber: v.visitNumber,
      visitType: v.visitType || 'scheduled',
      status: v.status,
      scheduledDate: v.scheduledDate,
      serviceRequestId: v.serviceRequest ? (v.serviceRequest.id || String(v.serviceRequest._id)) : null,
      serviceRequestNumber: v.serviceRequest?.humanId || null,
      serviceRequestStatus: v.serviceRequest?.status || null,
      partnerPayoutAmount: v.partnerPayoutAmount || 0,
      payoutStatus: v.payoutStatus || 'Not Due',
      payoutNote: v.payoutNote || '',
      beforePhotos: Array.isArray(v.beforePhotos) ? v.beforePhotos : [],
      afterPhotos: Array.isArray(v.afterPhotos) ? v.afterPhotos : [],
      notes: v.notes || '',
      notes: v.notes,
    })),
  };
}

// ── The technician's first-visit check ───────────────────────────────────────
/**
 * The technician on the first visit records the product (photo, serial label
 * photo, serial number, model, condition) and passes or fails the check.
 * Passed: the AMC starts today for the plan's full length. Failed: the AMC is
 * not accepted, the visit is not charged to it, and NCC decides the refund.
 */
export async function recordInspection(serviceProviderId, jobId, input, files = {}) {
  if (!mongoose.isValidObjectId(jobId)) throw new ApiError(400, 'Invalid job id');
  const job = await Job.findOne({ _id: jobId, serviceProvider: serviceProviderId });
  if (!job) throw new ApiError(404, 'Job not found');
  if (job.type !== 'AMC Visit' || !job.amc?.amcSubscription) throw new ApiError(400, 'This is not an AMC visit');
  const sub = await AMCSubscription.findById(job.amc.amcSubscription);
  if (!sub?.inspection?.required) throw new ApiError(400, 'This AMC does not need a first-visit check');
  if (sub.inspection.status !== 'Due') throw new ApiError(409, `The first-visit check is already done (${sub.inspection.status.toLowerCase()})`);
  const passed = input.result === 'Passed';
  if (!['Passed', 'Failed'].includes(input.result)) throw new ApiError(400, 'Choose whether the appliance passed the check');
  const existingProductUrl = (job.diagnosis?.photos?.product || '').trim();
  const existingSerialUrl = (job.diagnosis?.photos?.serial || '').trim();
  if (!files.product?.[0] && !existingProductUrl) throw new ApiError(400, 'Take a photo of the whole appliance');
  if (passed && !files.serial?.[0] && !existingSerialUrl && !(input.serialNumber || '').trim()) throw new ApiError(400, 'Take a photo of the serial number label, or type the serial number');
  if (!passed && !(input.note || '').trim()) throw new ApiError(400, 'Write why the appliance cannot be covered');
  const [productPhotoUrl, serialPhotoUrl] = await Promise.all([
    files.product?.[0] ? storeUploadedFile(files.product[0]) : existingProductUrl,
    files.serial?.[0] ? storeUploadedFile(files.serial[0]) : (existingSerialUrl || null),
  ]);
  const provider = await ServiceProvider.findById(serviceProviderId).select('name');
  const now = new Date();
  const months = sub.planSnapshot?.durationMonths || 12;
  const inspection = { ...sub.inspection.toObject(), status: passed ? 'Passed' : 'Failed', at: now, by: serviceProviderId, byName: provider?.name || 'NCC technician', job: job._id,
    serialNumber: (input.serialNumber || '').trim(), model: (input.model || '').trim(), condition: input.condition || '', note: (input.note || '').trim(), productPhotoUrl, ...(serialPhotoUrl ? { serialPhotoUrl } : {}) };
  const set = passed
    ? { inspection, status: 'Active', startDate: now, expiryDate: addMonths(months, now), ...(inspection.model ? { model: inspection.model } : {}) }
    : { inspection, status: 'Cancelled', refund: { status: 'To decide' } };
  const updated = await AMCSubscription.findOneAndUpdate({ _id: sub._id, 'inspection.status': 'Due' }, { $set: set }, { new: true });
  if (!updated) throw new ApiError(409, 'The first-visit check was already recorded');
  if (passed && sub.appliance) await OwnedAppliance.updateOne({ _id: sub.appliance }, { $set: { ...(inspection.serialNumber ? { serialNumber: inspection.serialNumber } : {}), ...(inspection.model ? { modelNumber: inspection.model } : {}) } });
  await Job.updateOne({ _id: job._id }, { $set: { 'amc.inspectionDue': false, ...(passed ? { 'amc.planExpiry': updated.expiryDate } : {}) } });
  const name = sub.planSnapshot?.name || 'your AMC';
  if (passed) {
    await generateVisitsForSubscription(updated, now).catch((err) => console.warn('[amc-schedule] post-inspection generation failed:', err.message));
    await emitNotification('amc.update', { user: sub.user, id: sub.id, title: 'Your AMC is active', message: `${name} is active from today until ${updated.expiryDate.toLocaleDateString('en-IN')}. Our technician checked your appliance on the first visit.`, dedupeKey: `amc:${sub._id}:active` });
  } else {
    await emitNotification('amc.update', { user: sub.user, id: sub.id, title: 'We could not start your AMC', message: `Our technician could not accept the appliance for ${name}: ${inspection.note}. NCC will contact you about the refund.`, dedupeKey: `amc:${sub._id}:failed` });
    await emitToAdmins('amc.admin', { id: sub.id, title: 'AMC first-visit check failed', message: `${sub.humanId}: the technician could not accept the appliance (${inspection.note}). Decide the refund.` });
  }
  return orderView(updated);
}

/** True while this job may not be billed yet: its AMC's first-visit check is still due. */
export async function inspectionBlocksBilling(job) {
  if (job.type !== 'AMC Visit' || !job.amc?.amcSubscription) return false;
  const sub = await AMCSubscription.findById(job.amc.amcSubscription).select('inspection').lean();
  return Boolean(sub?.inspection?.required && sub.inspection.status === 'Due');
}

// ── Super Admin ──────────────────────────────────────────────────────────────
const STAGE_FILTERS = {
  'Payment pending': { paid: false, status: { $ne: 'Cancelled' } },
  'Awaiting first visit': { paid: true, 'inspection.required': true, 'inspection.status': 'Due', status: { $ne: 'Cancelled' } },
  Active: { paid: true, status: { $in: ['Active', 'Expiring Soon'] }, $or: [{ 'inspection.required': { $ne: true } }, { 'inspection.status': 'Passed' }] },
  'Expiring Soon': { paid: true, status: 'Expiring Soon' },
  Expired: { paid: true, status: 'Expired' },
  'Refund to decide': { 'refund.status': 'To decide' },
  'Not accepted': { 'inspection.status': 'Failed' },
};
export const ADMIN_STAGES = Object.keys(STAGE_FILTERS);

export async function adminList({ stage, search, page = 1, limit = 20 }) {
  const query = { ...(STAGE_FILTERS[stage] || { $or: [{ paid: true }, { 'inspection.required': true }] }) };
  if (search) {
    const rx = new RegExp(esc(search), 'i');
    const users = await User.find({ $or: [{ name: rx }, { phone: rx }] }).select('_id').limit(200).lean();
    query.$and = [{ $or: [{ humanId: rx }, { brand: rx }, { 'inspection.serialNumber': rx }, { 'contact.phone': rx }, { 'contact.name': rx }, { user: { $in: users.map((u) => u._id) } }] }];
  }
  const pg = Math.max(1, Number(page) || 1), lim = Math.min(100, Math.max(1, Number(limit) || 20));
  const [rows, total, counts] = await Promise.all([
    AMCSubscription.find(query).sort({ createdAt: -1 }).skip((pg - 1) * lim).limit(lim).populate('user', 'name phone'),
    AMCSubscription.countDocuments(query),
    Promise.all(ADMIN_STAGES.map(async (s) => [s, await AMCSubscription.countDocuments(STAGE_FILTERS[s])])),
  ]);
  const open = await openBookings(rows.map((r) => r._id));
  const items = await Promise.all(rows.map(async (r) => ({ ...(await orderView(r, open.get(String(r._id)) || 0)), customer: { name: r.user?.name || r.contact?.name || '', phone: r.user?.phone || r.contact?.phone || '' } })));
  return { items, meta: { page: pg, limit: lim, total, counts: Object.fromEntries(counts) } };
}

export async function adminDetail(id) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid AMC id');
  const sub = await AMCSubscription.findById(id).populate('user', 'name phone email');
  if (!sub) throw new ApiError(404, 'AMC not found');
  const view = await detail(sub.user._id, id);
  return { ...view, customer: { name: sub.user.name, phone: sub.user.phone, email: sub.user.email } };
}

/** After a failed first-visit check: refund through Razorpay, or record why not. */
export async function decideRefund(id, { action, note = '' }, actor) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid AMC id');
  const sub = await AMCSubscription.findById(id);
  if (!sub) throw new ApiError(404, 'AMC not found');
  if (sub.refund?.status !== 'To decide') throw new ApiError(409, 'There is no refund waiting for a decision on this AMC');
  if (action === 'skip' && note.trim().length < 3) throw new ApiError(400, 'Write why no refund is given');
  let refund = { status: 'Not refunded', note: note.trim(), at: new Date(), by: actor.id };
  if (action === 'refund') {
    const payment = await Payment.findOne({ targetType: 'amc', targetId: sub._id, status: 'Success' });
    if (!payment?.razorpayPaymentId) throw new ApiError(409, 'No online payment was found for this AMC. Record the refund decision instead.');
    const result = await refundPayment({ paymentId: payment.razorpayPaymentId, amount: payment.amount, notes: { reason: 'AMC first-visit check failed', amc: sub.id } });
    refund = { status: 'Refunded', note: note.trim(), at: new Date(), by: actor.id, amount: payment.amount, razorpayRefundId: result?.id };
    await Payment.updateOne({ _id: payment._id }, { $set: { status: 'Refunded' } }).catch(() => {});
  } else if (action !== 'skip') throw new ApiError(400, 'Choose refund or no refund');
  await AMCSubscription.updateOne({ _id: sub._id, 'refund.status': 'To decide' }, { $set: { refund } });
  await logAudit({ user: actor.id, action: `AMC ${sub.humanId}: ${refund.status.toLowerCase()}`, type: 'Finance', entityType: 'AMCSubscription', entityId: sub._id, reason: refund.note || null });
  await emitNotification('amc.update', { user: sub.user, id: sub.id, title: refund.status === 'Refunded' ? 'AMC refund started' : 'AMC refund decision', message: refund.status === 'Refunded' ? `Rs.${refund.amount} for ${sub.planSnapshot?.name || 'your AMC'} is being refunded to your original payment method. Banks usually take 5-7 working days.` : `NCC reviewed your AMC: ${refund.note}`, dedupeKey: `amc:${sub._id}:refund` });
  return adminDetail(id);
}
