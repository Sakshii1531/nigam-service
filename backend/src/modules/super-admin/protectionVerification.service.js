import { AMCSubscription } from '../warranty-amc-exchange/amcSubscription.model.js';
import { ExtendedWarrantyOrder } from '../warranty-amc-exchange/extendedWarrantyOrder.model.js';
import { ProtectionCheckout } from '../warranty-amc-exchange/protectionCheckout.model.js';
import { AMCPlan } from '../warranty-amc-exchange/amcPlan.model.js';
import { Payment } from '../payments-wallet/payment.model.js';
import { refundPayment } from '../payments-wallet/paymentGateway.js';
import { extendedWarrantyWindow, escapeRegex } from '../shared/brandWarranty.js';
import { ACTIVATION_STATUSES, missingForReview } from '../warranty-amc-exchange/protectionActivation.js';
import { emit as emitNotification } from '../notifications/notification.service.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { logAudit } from '../shared/auditLog.js';
import { paginationMeta } from '../../utils/pagination.js';

// Super Admin → Plan Verification (client Buy Section brief): NCC Shield and
// AMC purchases wait here after payment. Approving starts the cover and
// issues the certificate; rejecting cancels the plan and asks the admin to
// decide the refund. Nothing activates on payment alone.

const modelOf = (kind) => (kind === 'amc' ? AMCSubscription : ExtendedWarrantyOrder);
const labelOf = (kind) => (kind === 'amc' ? 'AMC plan' : 'NCC Shield');
const targetType = (kind) => (kind === 'amc' ? 'amc' : 'extended_warranty');
const nameOf = (p, kind) => p.planSnapshot?.name || (kind === 'amc' ? p.plan?.name : p.planName) || labelOf(kind);

function addMonths(from, months) {
  const end = new Date(from);
  const day = end.getDate();
  end.setDate(1);
  end.setMonth(end.getMonth() + months);
  const last = new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
  end.setDate(Math.min(day, last));
  return end;
}

async function amountOf(purchase) {
  const checkout = purchase.checkoutKey ? await ProtectionCheckout.findOne({ key: purchase.checkoutKey }).select('amount invoiceName durationMonths').lean() : null;
  return { checkout, amount: checkout?.amount ?? purchase.price ?? purchase.planSnapshot?.total ?? purchase.planSnapshot?.price ?? 0 };
}

function row(p, kind) {
  const a = p.activation || {};
  return {
    id: p.id, kind, number: p.humanId, plan: nameOf(p, kind),
    customer: p.user ? { id: p.user.id, name: p.user.name, phone: p.user.phone } : null,
    brand: p.brand, category: p.applianceCategory, model: p.model || p.modelNumber, serialNumber: a.serialNumber,
    paid: p.paid, paidAt: p.paidAt, status: a.status, submittedAt: a.submittedAt, decidedAt: a.decidedAt,
    documents: (a.documents || []).length, refund: a.refund?.status || 'Not needed', units: p.units || 1,
  };
}

export async function summary() {
  const out = {};
  for (const kind of ['extended-warranty', 'amc']) {
    const rows = await modelOf(kind).aggregate([{ $match: { 'activation.required': true, paid: true } }, { $group: { _id: '$activation.status', n: { $sum: 1 } } }]);
    out[kind] = Object.fromEntries(ACTIVATION_STATUSES.map((s) => [s, rows.find((r) => r._id === s)?.n || 0]));
    out[kind].refundsToDecide = await modelOf(kind).countDocuments({ 'activation.refund.status': 'To decide' });
  }
  return out;
}

export async function list({ kind, status, search, page = 1, limit = 20 }) {
  const query = { 'activation.required': true, paid: true };
  if (status === 'Refund to decide') query['activation.refund.status'] = 'To decide';
  else if (status) query['activation.status'] = status;
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    query.$or = [{ humanId: rx }, { brand: rx }, { model: rx }, { modelNumber: rx }, { 'activation.serialNumber': rx }, { 'contact.name': rx }, { 'contact.phone': rx }];
  }
  const lim = Math.min(50, Math.max(1, Number(limit) || 20));
  const pg = Math.max(1, Number(page) || 1);
  const model = modelOf(kind);
  const [items, total] = await Promise.all([
    model.find(query).populate('user', 'name phone').sort({ 'activation.submittedAt': -1, paidAt: -1 }).skip((pg - 1) * lim).limit(lim),
    model.countDocuments(query),
  ]);
  return { items: items.map((p) => row(p, kind)), meta: paginationMeta({ page: pg, limit: lim, total }) };
}

async function load(kind, id) {
  let find = modelOf(kind).findById(id).populate('user', 'name phone email').populate('appliance', 'nickname category brand model modelNumber serialNumber purchaseDate');
  if (kind === 'amc') find = find.populate('plan', 'name tier');
  const purchase = await find;
  if (!purchase?.activation?.required) throw new ApiError(404, 'Purchase not found in Plan Verification');
  return purchase;
}

export async function detail(kind, id) {
  const purchase = await load(kind, id);
  const { checkout, amount } = await amountOf(purchase);
  const payment = await Payment.findOne({ targetType: targetType(kind), targetId: purchase._id, status: { $in: ['Success', 'Refunded'] } }).select('status amount razorpayPaymentId method createdAt').lean();
  const json = purchase.toJSON();
  return {
    kind, purchase: json, amount, invoice: checkout?.invoiceName ? { name: checkout.invoiceName, checkoutKey: purchase.checkoutKey } : null,
    payment: payment ? { status: payment.status, amount: payment.amount, method: payment.method, reference: payment.razorpayPaymentId, at: payment.createdAt } : null,
    missing: missingForReview(kind, purchase, { hasCheckoutInvoice: Boolean(checkout?.invoiceName) }),
  };
}

export async function document(kind, id, fileId) {
  const purchase = await load(kind, id);
  const doc = purchase.activation.documents.find((d) => String(d.fileId) === fileId);
  if (!doc) throw new ApiError(404, 'Document not found');
  return doc;
}

async function notify(purchase, kind, title, message) {
  await emitNotification('protection.update', { user: purchase.user?._id || purchase.user, kind, id: String(purchase._id), title, message });
}

export async function decide(kind, id, { action, note = '' }, actor) {
  const purchase = await load(kind, id);
  const model = modelOf(kind);
  const now = new Date();
  const status = purchase.activation.status;
  const name = nameOf(purchase, kind);
  const history = { at: now, by: actor, byRole: 'admin', note };
  let set;
  let from;
  if (action === 'approve') {
    if (status !== 'Under Review') throw new ApiError(409, 'Only a purchase under review can be approved');
    from = ['Under Review'];
    const certificateNumber = `NCC-${kind === 'amc' ? 'AMC' : 'SH'}-${purchase.humanId || purchase.id}`;
    set = { 'activation.status': 'Approved', 'activation.decidedAt': now, 'activation.decidedBy': actor, 'activation.customerNote': note, 'activation.certificateNumber': certificateNumber, status: 'Active' };
    // The cover runs for its full term from the day NCC approves it.
    if (kind === 'amc') {
      let months = purchase.planSnapshot?.durationMonths;
      if (!months) months = (await AMCPlan.findById(purchase.plan).select('durationMonths').lean())?.durationMonths || 12;
      set.expiryDate = addMonths(now, months);
    } else {
      const months = (purchase.planSnapshot?.durationYears || 1) * 12;
      Object.assign(set, await extendedWarrantyWindow({ brand: purchase.brand, purchaseDate: purchase.purchaseDate, months, from: now }));
      set.verificationStatus = 'Approved';
      set.verifiedAt = now;
      set.verificationNote = note;
    }
    history.action = 'Approved and activated';
  } else if (action === 'request-info') {
    if (status !== 'Under Review') throw new ApiError(409, 'You can ask for more information only while the purchase is under review');
    if (note.trim().length < 5) throw new ApiError(400, 'Tell the customer what is needed');
    from = ['Under Review'];
    set = { 'activation.status': 'More Info Needed', 'activation.customerNote': note };
    history.action = 'Asked the customer for more information';
  } else if (action === 'reject') {
    if (!['Under Review', 'Awaiting Documents', 'More Info Needed'].includes(status)) throw new ApiError(409, 'This purchase has already been decided');
    if (note.trim().length < 5) throw new ApiError(400, 'Give the customer the reason for rejecting');
    from = ['Under Review', 'Awaiting Documents', 'More Info Needed'];
    const { amount } = await amountOf(purchase);
    set = {
      'activation.status': 'Rejected', 'activation.decidedAt': now, 'activation.decidedBy': actor, 'activation.customerNote': note, status: 'Cancelled',
      'activation.refund.status': purchase.paid && amount > 0 ? 'To decide' : 'Not needed', 'activation.refund.amount': amount,
    };
    if (kind !== 'amc') Object.assign(set, { verificationStatus: 'Rejected', verifiedAt: now, verificationNote: note });
    history.action = 'Rejected';
  } else throw new ApiError(400, 'Unknown action');

  const saved = await model.findOneAndUpdate({ _id: purchase._id, 'activation.status': { $in: from } }, { $set: set, $push: { 'activation.history': history } }, { new: true });
  if (!saved) throw new ApiError(409, 'This purchase changed while you were deciding. Reload and try again.');
  await logAudit({ user: actor, action: `Plan Verification: ${history.action} ${labelOf(kind)} ${purchase.humanId || purchase.id}${note ? ` - ${note}` : ''}`, type: 'Warranty', entityType: kind === 'amc' ? 'AMCSubscription' : 'ExtendedWarrantyOrder', entityId: purchase._id, fromStatus: status, toStatus: set['activation.status'] });
  if (action === 'approve') await notify(purchase, kind, `Your ${labelOf(kind)} is active`, `${name} is verified and active. Your certificate is ready in My Plans.`);
  else if (action === 'request-info') await notify(purchase, kind, 'More information needed', `NCC needs more information to activate ${name}: ${note}`);
  else await notify(purchase, kind, `${labelOf(kind)} could not be activated`, `${name} could not be activated: ${note}${set['activation.refund.status'] === 'To decide' ? ' NCC will update you about your payment.' : ''}`);
  return detail(kind, id);
}

export async function decideRefund(kind, id, { action, note = '' }, actor) {
  const purchase = await load(kind, id);
  const model = modelOf(kind);
  if (purchase.activation.refund?.status !== 'To decide') throw new ApiError(409, 'There is no refund to decide for this purchase');
  const name = nameOf(purchase, kind);

  if (action === 'no-refund') {
    if (note.trim().length < 5) throw new ApiError(400, 'Give the reason for not refunding');
    const saved = await model.findOneAndUpdate({ _id: purchase._id, 'activation.refund.status': 'To decide' }, { $set: { 'activation.refund.status': 'Not refunded', 'activation.refund.note': note, 'activation.refund.decidedAt': new Date(), 'activation.refund.decidedBy': actor }, $push: { 'activation.history': { by: actor, byRole: 'admin', action: 'Decided not to refund', note } } });
    if (!saved) throw new ApiError(409, 'The refund was already decided');
    await logAudit({ user: actor, action: `Plan Verification: no refund for ${purchase.humanId || purchase.id} - ${note}`, type: 'Finance', entityId: purchase._id });
    await notify(purchase, kind, 'Payment update', `Your payment for ${name} will not be refunded: ${note}`);
    return detail(kind, id);
  }
  if (action !== 'refund') throw new ApiError(400, 'Unknown action');
  const payment = await Payment.findOne({ targetType: targetType(kind), targetId: purchase._id, status: 'Success' });
  if (!payment?.razorpayPaymentId) throw new ApiError(409, 'No captured online payment was found for this purchase. Refund it outside the app and record "No refund" with the details.');
  // Lock first, so two admins pressing the button cannot refund twice.
  const locked = await model.findOneAndUpdate({ _id: purchase._id, 'activation.refund.status': 'To decide' }, { $set: { 'activation.refund.status': 'Processing' } });
  if (!locked) throw new ApiError(409, 'The refund is already being processed');
  let refund;
  try {
    refund = await refundPayment({ paymentId: payment.razorpayPaymentId, amount: payment.amount, notes: { reason: 'Protection plan verification rejected', purchase: String(purchase._id) } });
  } catch (err) {
    await model.updateOne({ _id: purchase._id, 'activation.refund.status': 'Processing' }, { $set: { 'activation.refund.status': 'To decide' } });
    throw new ApiError(502, `Razorpay could not refund this payment: ${err.message || err.error?.description || 'unknown error'}`);
  }
  await Payment.updateOne({ _id: payment._id, status: 'Success' }, { $set: { status: 'Refunded' } });
  await model.updateOne({ _id: purchase._id }, { $set: { 'activation.refund.status': 'Refunded', 'activation.refund.reference': refund.id, 'activation.refund.amount': payment.amount, 'activation.refund.note': note, 'activation.refund.decidedAt': new Date(), 'activation.refund.decidedBy': actor }, $push: { 'activation.history': { by: actor, byRole: 'admin', action: `Refunded Rs.${payment.amount}`, note: refund.id } } });
  await logAudit({ user: actor, action: `Plan Verification: refunded Rs.${payment.amount} for ${purchase.humanId || purchase.id} (${refund.id})`, type: 'Finance', entityId: purchase._id });
  await notify(purchase, kind, 'Refund started', `Rs.${payment.amount} for ${name} is being refunded to your original payment method. Banks usually take 5-7 working days.`);
  return detail(kind, id);
}
