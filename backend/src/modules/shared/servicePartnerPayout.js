import { computeCharges } from './pricingEngine.js';
import { coveredVisitRate } from './serviceProviderEarnings.js';
import { toPaise } from '../catalog/money.js';
import { AMCSubscription } from '../warranty-amc-exchange/amcSubscription.model.js';
import { AMCVisit } from '../warranty-amc-exchange/amcVisit.model.js';

// What a service partner earns for a job, and what the customer is billed at
// the end of it (docs/master-catalogue Phase 5).
//
// Payout is the FIXED amount frozen on the booking when it was made —
// offering spPayout × quantity (+ express incentive) — never a share of the
// customer price (client Req 7–9, Test 8). A warranty/AMC/EW-covered booking
// still earns its offering payout (assumption A5). Catalogue add-ons done on
// site add their own configured payout. Spare parts earn the partner nothing.

const paise = (rupees) => toPaise(Number(rupees) || 0);
const rupees = (p) => p / 100;

/**
 * The payout a job starts with. Booking-backed jobs use the booking's
 * commercial snapshot (every booking has one since the catalogue cut-over);
 * a brand-raised complaint with no booking uses the brand's separate partner payout rate. There
 * is no percentage-of-price rule any more (client Req 7–9).
 */
export async function initialJobPayout(serviceRequest, booking) {
  // AMC v2: ALWAYS check the AMC plan/visit payout FIRST before falling back to
  // booking.commercial.spPayoutTotal (which carries the regular D2C offering rate
  // on customer-booked AMC visits and used to silently override partnerPayoutPerVisit).
  if (!serviceRequest?.warrantyClaim && serviceRequest?.amcSubscription) {
    const amcPayout = await resolveAmcVisitPayout(serviceRequest);
    if (amcPayout != null) {
      return { base: amcPayout, expressIncentive: 0, addOns: 0, total: amcPayout };
    }
  }
  const commercial = booking?.commercial;
  if (commercial && commercial.spPayoutTotal != null) {
    const expressIncentive = commercial.expressSpIncentive || 0;
    const base = rupees(paise(commercial.spPayoutTotal) - paise(expressIncentive));
    return { base, expressIncentive, addOns: 0, total: commercial.spPayoutTotal };
  }
  const covered = await coveredVisitRate(serviceRequest);
  return { base: covered.amount, expressIncentive: 0, addOns: 0, total: covered.amount, ...(covered.missing ? { flags: ['PAYOUT_MISSING'] } : {}) };
}

/**
 * Resolves the frozen partner payout for an AMC Visit (Option B — Unified Wallet).
 * Returns a number when the plan/visit specifies an explicit payout, or null to
 * fall back to the legacy ₹150 coveredVisitRate().
 */
export async function resolveAmcVisitPayout(serviceRequest) {
  if (serviceRequest?._id) {
    const visit = await AMCVisit.findOne({ serviceRequest: serviceRequest._id })
      .select('partnerPayoutAmount itemKey')
      .lean();
    // Respect explicit ₹0 payout on combo items (itemKey !== 'main') without
    // accidentally zeroing legacy single-item visits that defaulted to 0.
    if (visit && visit.partnerPayoutAmount != null && (Number(visit.partnerPayoutAmount) > 0 || (visit.itemKey && visit.itemKey !== 'main'))) {
      return Number(visit.partnerPayoutAmount);
    }
  }
  const sub = await AMCSubscription.findById(serviceRequest.amcSubscription)
    .select('planSnapshot')
    .lean();
  const snapRate = sub?.planSnapshot?.partnerPayoutPerVisit;
  if (snapRate != null && Number(snapRate) >= 0) {
    return Number(snapRate);
  }
  return null;
}

/**
 * Returns true if this AMC subscription/visit uses the v2 Admin Approval Gate
 * (does NOT auto-credit EarningsTally on completion — waits for Super Admin Approve).
 * Legacy AMC plans without partnerPayoutPerVisit / combo stay auto-credited.
 */
export async function isAmcPayoutApprovalGated(serviceRequest, visit = null) {
  if (!serviceRequest?.amcSubscription || serviceRequest?.warrantyClaim) return false;
  if (visit && Number(visit.partnerPayoutAmount || 0) > 0) return true;
  const sub = await AMCSubscription.findById(serviceRequest.amcSubscription)
    .select('planSnapshot')
    .lean();
  const snap = sub?.planSnapshot;
  if (!snap) return false;
  return snap.partnerPayoutPerVisit != null || snap.planType === 'combo';
}

/** Recomputes payout.addOns / payout.total from the job's catalogue add-ons. */
export function withAddOnPayout(payout, addOns = []) {
  const addOnsPaise = addOns.filter((a) => a.checked !== false).reduce((sum, a) => sum + paise(a.spPayout), 0);
  const basePaise = paise(payout?.base) + paise(payout?.expressIncentive);
  return {
    ...(payout?.flags?.length ? { flags: [...payout.flags] } : {}),
    base: payout?.base || 0,
    expressIncentive: payout?.expressIncentive || 0,
    addOns: rupees(addOnsPaise),
    total: rupees(basePaise + addOnsPaise),
  };
}

/**
 * The end-of-job bill. The booked service is charged exactly as booked
 * (its snapshot final already includes GST — it is NOT taxed again);
 * catalogue add-ons are charged at their engine-priced finals (GST
 * included); spare parts (paid jobs only) get GST added here. Whatever the
 * customer already paid (verified advance, coins) is subtracted from what
 * the partner collects.
 *
 * Extra appliances (serviced on the same visit at the customer's request):
 * their services are add-ons tagged with another categoryKey, and their spare
 * parts live in job.extraParts. Those parts are charged even when the booked
 * appliance is under warranty, and only once the customer approved them.
 * `lines` itemises the whole bill per appliance for the bill screens.
 */
export function computeJobBilling(job, booking) {
  const bookedPaise = job.isD2C ? paise(booking?.commercial?.finalAmount ?? booking?.totalPrice ?? job.price) : 0;
  const addOns = (job.additionalServices || []).filter((a) => a.checked !== false);
  const addOnsPaise = addOns.reduce((sum, a) => sum + paise(a.finalAmount ?? a.price), 0);

  const mainParts = (job.spareParts || []).filter((p) => p.checked);
  const partsCost = job.isD2C ? mainParts.reduce((sum, p) => sum + (p.price || 0), 0) : 0;
  const parts = computeCharges({ partsCost });
  const partsPaise = paise(parts.total);

  const approvedExtraParts = (job.extraParts || []).filter((p) => p.status === 'Approved');
  const extraPartsPaise = approvedExtraParts.reduce((sum, p) => sum + paise(p.totalAmount), 0);

  const mainKey = booking?.category || job.serviceRequest?.category || null;
  const mainGroup = booking?.commercial?.productType?.name || mainKey || 'Booked appliance';
  const isMain = (a) => !a.categoryKey || a.categoryKey === mainKey;
  const lines = [
    {
      group: mainGroup,
      kind: 'service',
      label: booking?.commercial?.offeringName || booking?.service?.name || 'Booked service',
      amount: rupees(bookedPaise),
      covered: !job.isD2C,
    },
    ...addOns.filter(isMain).map((a) => ({ group: mainGroup, kind: 'service', label: a.name, amount: a.finalAmount ?? a.price ?? 0, covered: false })),
    ...mainParts.map((p) => ({
      group: mainGroup,
      kind: 'part',
      label: p.name,
      amount: job.isD2C ? computeCharges({ partsCost: p.price || 0 }).total : 0,
      covered: !job.isD2C,
    })),
    ...addOns.filter((a) => !isMain(a)).map((a) => ({ group: a.categoryName || a.categoryKey, kind: 'service', label: a.name, amount: a.finalAmount ?? a.price ?? 0, covered: false })),
    ...approvedExtraParts.map((p) => ({
      group: p.categoryName || p.categoryKey,
      kind: 'part',
      label: p.quantity > 1 ? `${p.name} x ${p.quantity}` : p.name,
      amount: p.totalAmount,
      covered: false,
    })),
  ];

  const totalPaise = bookedPaise + addOnsPaise + partsPaise + extraPartsPaise;
  const advancePaise = booking?.advancePaid ? paise(booking.advanceAmount) : 0;
  const coinsPaise = paise(booking?.commercial?.coinsApplied);
  const alreadyPaidPaise = Math.min(totalPaise, advancePaise + coinsPaise);

  const payout = withAddOnPayout(job.payout, addOns);

  return {
    serviceCharge: rupees(bookedPaise),
    additionalServicesTotal: rupees(addOnsPaise),
    sparePartsTotal: rupees(partsPaise),
    extraPartsTotal: rupees(extraPartsPaise),
    lines,
    gstPercent: parts.gstPercent,
    total: rupees(totalPaise),
    alreadyPaid: rupees(alreadyPaidPaise),
    amountToCollect: rupees(totalPaise - alreadyPaidPaise),
    serviceProviderEarnings: payout.total,
  };
}
