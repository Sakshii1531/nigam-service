import mongoose from 'mongoose';
import { ApiError } from '../../middleware/errorHandler.js';
import { logAudit } from '../shared/auditLog.js';
import { User } from '../auth/user.model.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { storePrivateKyc, privateKycLink, removePrivateKyc } from '../provider-onboarding/kycStorage.js';
import { PartnerBenefit } from './partnerBenefit.model.js';
import { BenefitClaim, CLAIM_STATUSES } from './benefitClaim.model.js';
import { getGrowthConfig } from './growthConfig.model.js';
import { benefitStanding, evaluateRules, isFinancial, periodKey } from './eligibility.js';
import { isUnlocked, partnerStanding, recordAndNotify } from './progress.service.js';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const MAX_DOCUMENTS = 10;

/** The most one claim may pay, by the rules frozen on it. */
const claimLimit = (s) => (s.valueType === 'amount' ? s.amount : s.perPartnerCap || 0);

const SIGNATURES = {
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  'image/png': (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

async function storeDocuments(files) {
  if (files.length > MAX_DOCUMENTS) throw new ApiError(400, `Upload at most ${MAX_DOCUMENTS} documents`);
  // Check every file first, so a bad one leaves nothing half-uploaded. The
  // content must match its type; the browser's word for it is not enough.
  for (const f of files) {
    if (!SIGNATURES[f.mimetype]?.(f.buffer)) throw new ApiError(400, `"${f.originalname}" is not a valid JPG, PNG, WebP or PDF file`);
    if (f.size > 5 * 1024 * 1024) throw new ApiError(400, `"${f.originalname}" is larger than 5 MB`);
  }
  const stored = [];
  try {
    for (const f of files) {
      const ref = await storePrivateKyc(f, { label: 'claim documents', folder: 'partner-benefit-claims' });
      stored.push({ name: String(f.originalname).slice(0, 120), ref, contentType: f.mimetype, uploadedAt: new Date() });
    }
    return stored;
  } catch (err) {
    await discard(stored);
    throw err;
  }
}

const discard = (docs) => Promise.all(docs.map((d) => removePrivateKyc(d.ref).catch(() => {})));

function step(status, message, actor, amount) {
  return { status, message, actor: actor.id, actorName: actor.name, actorKind: actor.kind, at: new Date(), ...(amount ? { amount } : {}) };
}

async function tellPartner(claim, title, message, kind = 'claim', amount) {
  const provider = await ServiceProvider.findById(claim.partner).select('user');
  if (!provider) return;
  await recordAndNotify(
    provider,
    {
      key: `claim:${claim._id}:${claim.timeline.length}`,
      kind,
      title: `${claim.snapshot.name}: ${title}`,
      detail: `${claim.humanId}${amount ? ` - Rs. ${amount.toLocaleString('en-IN')}` : ''}`,
      meta: { claim: String(claim._id), status: claim.status, ...(amount ? { amount } : {}) },
    },
    { title, message: `${claim.snapshot.name} (${claim.humanId}): ${message}`, tab: 'claims' },
  );
}

// ─── Partner ──────────────────────────────────────────────────────────────

export async function submitClaim(partnerId, benefitId, { note = '', requestedAmount = 0, acceptTerms }, files, userId) {
  const now = new Date();
  const [benefit, standing] = await Promise.all([PartnerBenefit.findById(benefitId), partnerStanding(partnerId, now)]);
  if (!standing || !benefit || benefit.status !== 'Active') throw new ApiError(404, 'This benefit is not open right now');
  if (!benefit.claimRequired) throw new ApiError(400, 'This benefit does not need a claim');
  const { config, provider, facts } = standing;
  const { status, rules } = benefitStanding(benefit, facts, config, { now, unlocked: await isUnlocked(partnerId, benefit._id) });
  if (status !== 'Available') throw new ApiError(409, 'You cannot apply for this benefit yet. Check its eligibility criteria.');
  if (!acceptTerms) throw new ApiError(400, 'Please read and accept the benefit terms');
  if (files.length < benefit.requiredDocuments.length) {
    throw new ApiError(400, `Upload all the required documents: ${benefit.requiredDocuments.join(', ')}`);
  }

  const snapshot = {
    version: benefit.version,
    name: benefit.name,
    category: benefit.category,
    kind: benefit.kind,
    icon: benefit.icon,
    valueType: benefit.valueType,
    valueText: benefit.valueText,
    amount: benefit.amount,
    currency: benefit.currency,
    frequency: benefit.frequency,
    perPartnerCap: benefit.perPartnerCap,
    claimType: benefit.claimType,
    requiredDocuments: [...benefit.requiredDocuments],
    financeApproval: benefit.financeApproval,
    eligibility: benefit.toObject().eligibility,
    otherConditions: benefit.otherConditions,
    terms: benefit.terms,
    financial: isFinancial(benefit),
    facts,
  };
  const limit = claimLimit(snapshot);
  let asked = 0;
  if (snapshot.financial) {
    asked = round2(requestedAmount || (benefit.claimType === 'reimbursement' ? 0 : limit));
    if (!(asked > 0)) throw new ApiError(400, 'Enter the amount you are claiming');
    if (asked > limit) throw new ApiError(400, `You can claim up to Rs. ${limit.toLocaleString('en-IN')}`);
  }

  const window = periodKey(benefit, now);
  if (await BenefitClaim.exists({ partner: partnerId, benefit: benefit._id, periodKey: window, live: true })) {
    throw new ApiError(409, 'You already have a claim for this benefit in this period');
  }
  const documents = await storeDocuments(files);
  let claim;
  try {
    claim = await BenefitClaim.create({
      partner: partnerId,
      benefit: benefit._id,
      periodKey: window,
      snapshot,
      requestedAmount: asked,
      note,
      documents,
      eligibilityCheck: { at: now, met: true, rules },
      timeline: [step('Submitted', 'Application received', { id: userId, name: provider.name, kind: 'partner' }, asked)],
    });
  } catch (err) {
    await discard(documents);
    if (err.code === 11000) throw new ApiError(409, 'You already have a claim for this benefit in this period');
    throw err;
  }
  await tellPartner(claim, 'Claim submitted', 'we received your application and will review it.');
  return partnerClaimView(claim);
}

/** What a partner may see of their claim: no private references, no reviewer ids. */
export function partnerClaimView(claim) {
  const c = claim.toJSON();
  return {
    id: c.id,
    humanId: c.humanId,
    benefit: String(c.benefit),
    status: c.status,
    outcome: c.outcome,
    periodKey: c.periodKey,
    name: c.snapshot.name,
    icon: c.snapshot.icon,
    terms: c.snapshot.terms,
    financial: c.snapshot.financial,
    requiredDocuments: c.snapshot.requiredDocuments,
    requestedAmount: c.requestedAmount,
    approvedAmount: c.approvedAmount,
    note: c.note,
    rejectionReason: c.rejectionReason,
    infoRequest: c.status === 'Information Required' ? c.infoRequest : '',
    payout: c.payout?.at ? { method: c.payout.method, reference: c.payout.reference, amount: c.payout.amount, at: c.payout.at } : null,
    documents: (c.documents || []).map((d) => ({ id: String(d.id || d._id), name: d.name, uploadedAt: d.uploadedAt })),
    timeline: (c.timeline || []).map(({ status, message, amount, at, actorKind }) => ({ status, message, amount, at, by: actorKind === 'partner' ? 'You' : 'NCC team' })),
    createdAt: c.createdAt,
  };
}

export async function listPartnerClaims(partnerId, { page, limit } = {}) {
  const filter = { partner: partnerId };
  if (page !== undefined || limit !== undefined) {
    const p = Math.max(1, Number.parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 25));
    const [rows, total] = await Promise.all([
      BenefitClaim.find(filter).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l),
      BenefitClaim.countDocuments(filter),
    ]);
    return {
      items: rows.map(partnerClaimView),
      meta: { page: p, limit: l, total, totalPages: Math.max(1, Math.ceil(total / l)) },
    };
  }
  return (await BenefitClaim.find(filter).sort({ createdAt: -1 }).limit(200)).map(partnerClaimView);
}

export async function resubmitClaim(partnerId, claimId, { note }, files, userId) {
  const claim = await BenefitClaim.findOne({ _id: claimId, partner: partnerId });
  if (!claim) throw new ApiError(404, 'Claim not found');
  if (claim.status !== 'Information Required') throw new ApiError(409, 'This claim is not waiting for information from you');
  if (!note && !files.length) throw new ApiError(400, 'Add a note or a document');
  if (claim.documents.length + files.length > MAX_DOCUMENTS) throw new ApiError(400, `A claim can have at most ${MAX_DOCUMENTS} documents`);
  const provider = await ServiceProvider.findById(partnerId).select('name');
  const documents = await storeDocuments(files);
  const updated = await BenefitClaim.findOneAndUpdate(
    { _id: claim._id, partner: partnerId, status: 'Information Required' },
    {
      $set: { status: 'Under Review' },
      $push: {
        documents: { $each: documents },
        timeline: step('Under Review', note || 'Documents added', { id: userId, name: provider?.name, kind: 'partner' }),
      },
    },
    { new: true },
  );
  if (!updated) {
    await discard(documents);
    throw new ApiError(409, 'This claim has just changed. Reload and try again.');
  }
  await tellPartner(updated, 'Information sent', 'we received your update and will continue the review.');
  return partnerClaimView(updated);
}

/** A one-minute link to a claim document, for its partner or a claims admin. */
export async function claimDocument({ claimId, documentId, partnerId = null, adminId = null }) {
  const claim = await BenefitClaim.findOne({ _id: claimId, ...(partnerId ? { partner: partnerId } : {}) }).select('+documents.ref');
  const document = claim?.documents.id(documentId);
  if (!document) throw new ApiError(404, 'Document not found');
  if (adminId) {
    await logAudit({ user: adminId, action: 'benefit_claim.document_viewed', type: 'Support', entityType: 'BenefitClaim', entityId: claim._id, meta: { claim: claim.humanId, document: document.name } });
  }
  return { ...(await privateKycLink(document.ref)), name: document.name };
}

// ─── Admin ────────────────────────────────────────────────────────────────

export async function listClaims({ status, search, page = 1, limit = 25 }) {
  const filter = {};
  if (status && CLAIM_STATUSES.includes(status)) filter.status = status;
  if (search) {
    const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const partners = await ServiceProvider.find({ $or: [{ name: rx }, { phone: rx }, { humanId: rx }] }).limit(500).distinct('_id');
    filter.$or = [{ humanId: rx }, { 'snapshot.name': rx }, { partner: { $in: partners } }];
  }
  const [items, total, counts] = await Promise.all([
    BenefitClaim.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('partner', 'name humanId').select('humanId partner benefit status outcome snapshot.name snapshot.financial requestedAmount approvedAmount createdAt'),
    BenefitClaim.countDocuments(filter),
    BenefitClaim.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  return { items, total, page, limit, counts: Object.fromEntries(counts.map((c) => [c._id, c.count])) };
}

export async function getClaim(id) {
  const claim = await BenefitClaim.findById(id)
    .populate('partner', 'name phone humanId status serviceCityName rating')
    .populate('approvedBy', 'name')
    .populate('payout.by', 'name');
  if (!claim) throw new ApiError(404, 'Claim not found');
  return claim;
}

/** Holds budget and this partner's cap in one atomic write, so two approvals can't overspend. */
async function reserveFunds(claim, amount) {
  if (!claim.snapshot.financial) return;
  const use = `usage.${claim.partner}`;
  const checks = [{ $ne: [{ $ifNull: ['$budget', null] }, null] }, { $lte: [{ $add: ['$reserved', '$spent', amount] }, '$budget'] }];
  const cap = claim.snapshot.perPartnerCap;
  if (cap) checks.push({ $lte: [{ $add: [{ $ifNull: [`$${use}`, 0] }, amount] }, cap] });
  const ok = await PartnerBenefit.findOneAndUpdate(
    { _id: claim.benefit, $expr: { $and: checks } },
    { $inc: { reserved: amount, [use]: amount } },
  );
  if (!ok) throw new ApiError(409, 'This amount is more than the scheme budget or this partner\'s limit allows');
}

async function releaseFunds(claim, amount) {
  if (!claim.snapshot.financial || !(amount > 0)) return;
  await PartnerBenefit.updateOne({ _id: claim.benefit }, { $inc: { reserved: -amount, [`usage.${claim.partner}`]: -amount } });
}

const FROM = {
  check: ['Submitted'],
  review: ['Eligibility Check'],
  request_info: ['Eligibility Check', 'Under Review'],
  approve: ['Under Review'],
  reject: ['Submitted', 'Eligibility Check', 'Under Review', 'Information Required', 'Approved', 'Finance Processing'],
  fulfil: ['Approved', 'Finance Processing'],
  close: ['Paid/Fulfilled', 'Rejected'],
};

/**
 * Every admin step on a claim. The move happens only if the claim is still in
 * the status the admin acted on, so two admins can't both approve or pay it.
 * "fulfil" records a payout made outside the app; it does not send money.
 */
export async function actOnClaim(id, { action, message = '', amount, method, reference }, admin) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Claim not found');
  const claim = await BenefitClaim.findById(id);
  if (!claim) throw new ApiError(404, 'Claim not found');
  const from = claim.status;
  if (!FROM[action].includes(from)) throw new ApiError(409, `A claim that is "${from}" cannot be changed this way. Reload to see its latest status.`);

  const financeStep = (action === 'fulfil' && claim.snapshot.financial) || from === 'Finance Processing';
  const actor = { id: admin.id, kind: 'admin', name: (await User.findById(admin.id).select('name').lean())?.name || 'NCC admin' };

  let to;
  let note = message;
  let reserved = 0;
  const set = {};
  if (action === 'check') {
    to = 'Eligibility Check';
    const [standing, config] = await Promise.all([partnerStanding(claim.partner), getGrowthConfig()]);
    // Today's facts against the rules the partner applied under.
    const rules = standing ? evaluateRules(claim.snapshot, standing.facts, config) : null;
    set.eligibilityCheck = { at: new Date(), met: Boolean(rules?.met), rules, facts: standing?.facts || null };
    note = note || (rules?.met ? 'Eligibility confirmed' : 'Some criteria are not met now');
  } else if (action === 'review') {
    to = 'Under Review';
    note = note || 'Documents are being reviewed';
  } else if (action === 'request_info') {
    if (!message) throw new ApiError(400, 'Say what information is needed');
    to = 'Information Required';
    set.infoRequest = message;
  } else if (action === 'approve') {
    if (claim.snapshot.financial) {
      reserved = round2(amount ?? claim.requestedAmount);
      const limit = Math.min(claimLimit(claim.snapshot), claim.requestedAmount);
      if (!(reserved > 0) || reserved > limit) throw new ApiError(400, `Approve an amount between Rs. 1 and Rs. ${limit.toLocaleString('en-IN')}`);
    }
    to = claim.snapshot.financeApproval ? 'Finance Processing' : 'Approved';
    Object.assign(set, { approvedAmount: reserved, approvedBy: admin.id, approvedAt: new Date() });
    note = note || 'Approved';
  } else if (action === 'reject') {
    if (!message) throw new ApiError(400, 'Give the reason for rejecting');
    to = 'Rejected';
    Object.assign(set, { live: false, outcome: 'rejected', rejectionReason: message });
  } else if (action === 'fulfil') {
    const config = await getGrowthConfig();
    if (claim.snapshot.financial && config.settings.separateFinanceApprover && String(claim.approvedBy) === String(admin.id)) {
      throw new ApiError(403, 'The person who approved this claim cannot also record its payout');
    }
    if (claim.snapshot.financial && (!method || !reference)) throw new ApiError(400, 'Enter how it was paid and the payment reference');
    to = 'Paid/Fulfilled';
    Object.assign(set, { outcome: 'paid', payout: { method: method || 'Fulfilled', reference: reference || '', amount: claim.approvedAmount, by: admin.id, at: new Date() } });
    note = note || (claim.snapshot.financial ? 'Payment recorded' : 'Benefit provided');
  } else {
    to = 'Closed';
    note = note || 'Claim closed';
  }

  if (action === 'approve') await reserveFunds(claim, reserved);
  let updated;
  try {
    const amountShown = ['approve', 'fulfil'].includes(action) ? (action === 'approve' ? reserved : claim.approvedAmount) : 0;
    updated = await BenefitClaim.findOneAndUpdate(
      { _id: claim._id, status: from },
      { $set: { status: to, ...set }, $push: { timeline: step(to, note, actor, amountShown) } },
      { new: true },
    );
    if (!updated) throw new ApiError(409, 'Someone else has just updated this claim. Reload to see its latest status.');
  } catch (err) {
    if (reserved) await releaseFunds(claim, reserved);
    throw err;
  }
  if (action === 'reject') await releaseFunds(claim, claim.approvedAmount);
  if (action === 'fulfil' && claim.snapshot.financial) {
    await PartnerBenefit.updateOne({ _id: claim.benefit }, { $inc: { reserved: -claim.approvedAmount, spent: claim.approvedAmount } });
  }

  await logAudit({
    user: admin.id,
    action: `benefit_claim.${action}`,
    type: financeStep || action === 'approve' ? 'Finance' : 'Support',
    entityType: 'BenefitClaim',
    entityId: claim._id,
    fromStatus: from,
    toStatus: to,
    reason: message || null,
    meta: { claim: claim.humanId, amount: updated.approvedAmount, method, reference },
  });

  if (action === 'request_info') await tellPartner(updated, 'Information needed', message);
  else if (action === 'approve') await tellPartner(updated, 'Claim approved', updated.snapshot.financeApproval ? 'approved and sent to Finance.' : 'approved.', 'claim', reserved);
  else if (action === 'reject') await tellPartner(updated, 'Claim not approved', message);
  else if (action === 'fulfil') await tellPartner(updated, updated.snapshot.financial ? 'Payment completed' : 'Benefit provided', updated.snapshot.financial ? `payment recorded (${reference}).` : 'your benefit has been provided.', 'payment', updated.approvedAmount);
  return getClaim(id);
}
