import mongoose from 'mongoose';
import { ApiError } from '../../middleware/errorHandler.js';
import { logAudit } from '../shared/auditLog.js';
import { Job } from '../service-provider/job.model.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { Category } from '../catalog/category.model.js';
import { GrowthConfig, getGrowthConfig } from './growthConfig.model.js';
import { PartnerBenefit } from './partnerBenefit.model.js';
import { BenefitClaim } from './benefitClaim.model.js';
import { GrowthEvent } from './growthEvent.model.js';
import { activeMilestones, activeRanks, anniversary, benefitStanding, completedYears, isFinancial, rankFor } from './eligibility.js';
import { eligibleJobCounts, isUnlocked, partnerStanding, recordAndNotify, recordEvent, syncPartner, unlockKey } from './progress.service.js';

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ─── Ranks, milestones, settings ──────────────────────────────────────────

function withKeys(list, label) {
  const used = new Set(list.map((x) => x.key).filter(Boolean));
  const result = list.map((x) => {
    if (x.key) return x;
    const base = slug(label(x)) || 'item';
    let key = base;
    for (let n = 2; used.has(key); n += 1) key = `${base}-${n}`;
    used.add(key);
    return { ...x, key };
  });
  if (new Set(result.map((x) => x.key)).size !== result.length) throw new ApiError(400, 'Two items have the same key. Reload and try again.');
  return result;
}

function assertUnique(values, message) {
  const clean = values.map((v) => String(v).trim().toLowerCase());
  if (new Set(clean).size !== clean.length) throw new ApiError(400, message);
}

export async function updateConfig({ ranks, milestones, settings, revision }, adminId) {
  const before = await getGrowthConfig();
  const cleanRanks = withKeys(ranks, (r) => r.abbr).sort((a, b) => a.minJobs - b.minJobs);
  const cleanMilestones = withKeys(milestones, (m) => `year-${m.years}`).sort((a, b) => a.years - b.years);
  const active = activeRanks({ ranks: cleanRanks });
  if (!active.length) throw new ApiError(400, 'Keep at least one active rank');
  if (active[0].minJobs !== 0 || active[0].minRating > 0) throw new ApiError(400, 'The first active rank must start at 0 jobs with no rating requirement');
  assertUnique(active.map((r) => r.minJobs), 'Two active ranks start at the same number of jobs');
  assertUnique(cleanRanks.map((r) => r.abbr), 'Each rank needs its own abbreviation');
  assertUnique(cleanRanks.map((r) => r.name), 'Each rank needs its own name');
  assertUnique(activeMilestones({ milestones: cleanMilestones }).map((m) => m.years), 'Two active loyalty milestones have the same number of years');

  // A benefit must never point at a rank that has been removed or switched off.
  const available = new Set(active.map((r) => r.key));
  const inUse = await PartnerBenefit.find({ status: { $ne: 'Expired' }, 'eligibility.groups.conditions.type': 'min_rank' }).lean();
  for (const b of inUse) {
    const missing = b.eligibility.groups.flatMap((g) => g.conditions).find((c) => c.type === 'min_rank' && !available.has(c.value));
    const old = missing && before.ranks.find((r) => r.key === missing.value);
    if (missing && old?.isActive) throw new ApiError(409, `${old.abbr} is used by the benefit "${b.name}". Change that benefit first.`);
  }

  const saved = await GrowthConfig.findOneAndUpdate(
    { singleton: 'partner-growth', revision },
    { $set: { ranks: cleanRanks, milestones: cleanMilestones, settings }, $inc: { revision: 1 } },
    { new: true, runValidators: true },
  );
  if (!saved) throw new ApiError(409, 'Another admin has just saved changes here. Reload to see them, then make yours again.');
  const plain = (c) => ({ ranks: c.ranks, milestones: c.milestones, settings: c.settings });
  await logAudit({ user: adminId, action: 'partner_growth.config_updated', type: 'System', entityType: 'GrowthConfig', entityId: saved._id, meta: { before: plain(before.toObject()), after: plain(saved.toObject()) } });
  return saved;
}

export async function formOptions() {
  const [categories, cities] = await Promise.all([
    Category.find({ isActive: true }).distinct('key'),
    ServiceProvider.distinct('serviceCityName', { serviceCityName: { $nin: [null, ''] } }),
  ]);
  return { categories: categories.sort(), cities: cities.sort() };
}

// ─── Benefits ─────────────────────────────────────────────────────────────

function checkBenefit(b, config) {
  const ranks = new Set(activeRanks(config).map((r) => r.key));
  for (const c of b.eligibility.groups.flatMap((g) => g.conditions)) {
    if (c.type === 'min_rank' && !ranks.has(c.value)) throw new ApiError(400, 'Choose an active rank in the eligibility conditions');
    if (['categories', 'cities'].includes(c.type) && (!Array.isArray(c.value) || !c.value.length)) throw new ApiError(400, 'Choose at least one option for each service or area condition');
    if (['min_years', 'min_jobs', 'min_rating'].includes(c.type) && !(Number.isFinite(c.value) && c.value >= 0)) throw new ApiError(400, 'Enter a number for each years, jobs or rating condition');
  }
  if (b.frequency === 'custom' && !b.customDays) throw new ApiError(400, 'Enter how many days a custom frequency lasts');
  if (b.frequency === 'custom' && !b.startDate) throw new ApiError(400, 'A custom frequency needs a start date');
  if (b.startDate && b.endDate && new Date(b.endDate) <= new Date(b.startDate)) throw new ApiError(400, 'The end date must be after the start date');
}

/** Extra rules a benefit must meet before partners can see it as active. */
function checkActivation(b) {
  if (b.endDate && new Date(b.endDate) < new Date()) throw new ApiError(400, 'This benefit\'s end date has passed');
  if (!b.terms.trim()) throw new ApiError(400, 'Add Terms & Conditions before activating');
  if (isFinancial(b)) {
    if (!(b.budget > 0)) throw new ApiError(400, 'A benefit that pays money needs a budget before it can be activated');
    if (b.valueType === 'amount' && !(b.amount > 0)) throw new ApiError(400, 'Enter the benefit amount');
    if (b.valueType !== 'amount' && !(b.perPartnerCap > 0)) throw new ApiError(400, 'Enter the per-partner cap, which limits what one claim can pay');
    if (!b.claimRequired) throw new ApiError(400, 'A benefit that pays money must use a claim, so each payment is approved and recorded');
  }
  if (b.previewedVersion !== b.version) throw new ApiError(409, 'Check this version with "Preview as Partner" before activating it');
}

export async function listBenefits({ kind, status, category } = {}) {
  const filter = {};
  if (kind) filter.kind = kind;
  if (status) filter.status = status;
  if (category) filter.category = { $in: category.split('|') };
  return PartnerBenefit.find(filter).select('-usage').sort({ updatedAt: -1 });
}

async function findBenefit(id) {
  const benefit = mongoose.isValidObjectId(id) ? await PartnerBenefit.findById(id) : null;
  if (!benefit) throw new ApiError(404, 'Benefit not found');
  return benefit;
}

const viewOf = (benefit) => {
  const { usage: _usage, ...rest } = benefit.toJSON();
  return rest;
};

export async function createBenefit(data, adminId) {
  checkBenefit(data, await getGrowthConfig());
  const benefit = await PartnerBenefit.create({ ...data, status: 'Draft', createdBy: adminId });
  await logAudit({ user: adminId, action: 'partner_benefit.created', type: 'Finance', entityType: 'PartnerBenefit', entityId: benefit._id, meta: { after: data } });
  return viewOf(benefit);
}

export async function updateBenefit(id, { version, ...data }, adminId) {
  const before = await findBenefit(id);
  checkBenefit(data, await getGrowthConfig());
  const committed = before.reserved + before.spent;
  if (committed > 0 && !(data.budget >= committed)) {
    throw new ApiError(400, `The budget cannot go below Rs. ${committed.toLocaleString('en-IN')}, which is already approved or paid`);
  }
  // Any edit takes the benefit off air until it is previewed and activated again.
  const status = before.status === 'Active' ? 'Paused' : before.status === 'Expired' ? 'Draft' : before.status;
  const saved = await PartnerBenefit.findOneAndUpdate(
    { _id: before._id, version, $expr: { $lte: [{ $add: ['$reserved', '$spent'] }, data.budget ?? { $add: ['$reserved', '$spent'] }] } },
    { $set: { ...data, status }, $inc: { version: 1 } },
    { new: true, runValidators: true },
  );
  if (!saved) throw new ApiError(409, 'This benefit has just changed. Reload it, then make your edit again.');
  const pick = (b) => Object.fromEntries(Object.keys(data).map((k) => [k, b[k]]));
  await logAudit({ user: adminId, action: 'partner_benefit.updated', type: 'Finance', entityType: 'PartnerBenefit', entityId: saved._id, fromStatus: before.status, toStatus: status, meta: { before: pick(before.toObject()), after: pick(saved.toObject()) } });
  return viewOf(saved);
}

export async function setBenefitStatus(id, { status, version }, adminId) {
  const benefit = await findBenefit(id);
  if (benefit.version !== version) throw new ApiError(409, 'This benefit has just changed. Reload it first.');
  if (status === 'Active') {
    checkBenefit(benefit.toObject(), await getGrowthConfig());
    checkActivation(benefit);
  }
  const saved = await PartnerBenefit.findOneAndUpdate(
    { _id: benefit._id, version, status: benefit.status, ...(status === 'Active' ? { previewedVersion: version } : {}) },
    { $set: { status } },
    { new: true },
  );
  if (!saved) throw new ApiError(409, 'This benefit has just changed. Reload it first.');
  await logAudit({ user: adminId, action: 'partner_benefit.status_changed', type: 'Finance', entityType: 'PartnerBenefit', entityId: saved._id, fromStatus: benefit.status, toStatus: status, meta: { name: saved.name, version, budget: saved.budget } });
  return viewOf(saved);
}

/** "Preview as Partner": the real rules, run on a made-up partner. */
export async function previewBenefit(id, sample) {
  const [benefit, config] = await Promise.all([findBenefit(id), getGrowthConfig()]);
  const facts = {
    active: sample.active,
    jobs: sample.jobs,
    rating: sample.rating,
    years: sample.years,
    rankKey: sample.rankKey || rankFor(sample, config).current?.key || null,
    categories: sample.category ? [sample.category] : [],
    cities: sample.city ? [sample.city] : [],
  };
  if (!activeRanks(config).some((r) => r.key === facts.rankKey)) throw new ApiError(400, 'Choose an active rank');
  const others = await PartnerBenefit.find({ _id: { $ne: benefit._id }, status: 'Active' });
  const result = (b) => ({ id: b.id, name: b.name, icon: b.icon, valueText: b.valueText, current: b.id === benefit.id, ...benefitStanding(b, facts, config) });
  await PartnerBenefit.updateOne({ _id: benefit._id, version: benefit.version }, { $set: { previewedVersion: benefit.version } });
  return { version: benefit.version, facts, results: [benefit, ...others].map(result) };
}

async function findPartner(id) {
  const partner = mongoose.isValidObjectId(id) ? await ServiceProvider.findById(id) : await ServiceProvider.findOne({ humanId: String(id).trim().toUpperCase() });
  if (!partner) throw new ApiError(404, 'Partner not found. Check the Partner ID.');
  return partner;
}

/** For benefits without auto-unlock: opens one for one partner who qualifies. */
export async function unlockBenefit(id, partnerId, adminId) {
  const [benefit, partner] = await Promise.all([findBenefit(id), findPartner(partnerId)]);
  if (benefit.status !== 'Active' || benefit.autoUnlock) throw new ApiError(409, 'Only an active benefit without automatic unlock can be unlocked by hand');
  if (await isUnlocked(partner._id, benefit._id)) throw new ApiError(409, 'This benefit is already unlocked for this partner');
  const { facts, config } = await partnerStanding(partner._id);
  if (benefitStanding(benefit, facts, config).status !== 'Eligible') throw new ApiError(409, 'This partner does not meet the eligibility conditions');
  await recordEvent({ partner: partner._id, key: unlockKey(partner._id, benefit._id), kind: 'admin', title: `${benefit.name} unlocked by NCC`, actor: adminId });
  await logAudit({ user: adminId, action: 'partner_benefit.unlocked', type: 'Finance', entityType: 'PartnerBenefit', entityId: benefit._id, meta: { partner: partner.humanId, benefit: benefit.name } });
  await syncPartner(partner._id);
  return { partner: partner.name, benefit: benefit.name };
}

// ─── The client's example schemes ─────────────────────────────────────────
// Created as drafts only: no budget, not previewed, so none can reach a
// partner until an admin completes, previews and activates it.

const when = (...conditions) => ({ logic: 'AND', groups: [{ logic: 'AND', conditions }] });
const EXAMPLES = [
  { name: 'SSP Fuel Support', category: 'Fuel/Travel Support', icon: 'fuel', valueType: 'amount', amount: 2000, valueText: 'Rs. 2,000/month', frequency: 'monthly', claimType: 'reimbursement', financeApproval: true, requiredDocuments: ['Fuel bills or receipts', 'Job records'], description: 'Reimbursement of fuel used on service visits.', eligibility: when({ type: 'min_rank', value: 'ssp' }, { type: 'min_jobs', value: 1000 }) },
  { name: 'Fixed Annual Bonus', category: 'Fixed Bonus', icon: 'gift', valueType: 'amount', amount: 25000, valueText: 'Rs. 25,000/year', frequency: 'annual', claimType: 'direct_payout', financeApproval: true, description: 'An annual bonus for senior partners.', eligibility: when({ type: 'min_rank', value: 'ssp' }, { type: 'min_rating', value: 4 }) },
  { name: 'Quarterly Food Kit', category: 'Food/Grocery Kit', icon: 'package', valueText: 'Every quarter', frequency: 'quarterly', claimType: 'physical', description: 'A food kit every quarter, by delivery or pickup.', eligibility: when({ type: 'min_rank', value: 'ssp' }) },
  { name: 'Child Education Support', kind: 'scheme', category: 'Child Education/Scholarship', icon: 'education', valueType: 'amount', amount: 50000, valueText: 'Up to Rs. 50,000/year', frequency: 'annual', claimType: 'reimbursement', financeApproval: true, requiredDocuments: ['Proof of education', 'Fee receipts'], description: 'Support towards a child\'s education.', eligibility: when({ type: 'min_years', value: 10 }) },
  { name: '15-Year Veteran Partner Welfare', kind: 'scheme', category: 'Loyalty Grant', icon: 'award', valueText: 'Subject to formal approval', claimType: 'other', autoUnlock: false, description: 'A loyalty grant, medical support, education assistance, tool support and recognition, as formally approved.', eligibility: when({ type: 'min_years', value: 15 }) },
  { name: '20-Year Lifetime Legacy Partner', kind: 'scheme', category: 'Loyalty Grant', icon: 'crown', valueText: 'Subject to formal approval', claimType: 'other', autoUnlock: false, description: 'Lifetime Legacy Award, long-service grant, enhanced welfare, family support consideration, transition assistance and Hall of Fame recognition, as formally approved.', eligibility: when({ type: 'min_years', value: 20 }) },
];

export async function addExamples(adminId) {
  const config = await getGrowthConfig();
  const existing = new Set((await PartnerBenefit.find({ name: { $in: EXAMPLES.map((e) => e.name) } }).select('name').lean()).map((b) => b.name));
  const added = [];
  for (const example of EXAMPLES.filter((e) => !existing.has(e.name))) {
    checkBenefit({ frequency: 'one_time', ...example }, config);
    const benefit = await PartnerBenefit.create({ ...example, status: 'Draft', createdBy: adminId });
    added.push(benefit.name);
  }
  if (added.length) await logAudit({ user: adminId, action: 'partner_benefit.examples_added', type: 'Finance', entityType: 'PartnerBenefit', meta: { names: added } });
  return { added };
}

// ─── Jobs and recognition ─────────────────────────────────────────────────

export async function setJobDisqualified(jobId, { disqualified, reason }, adminId) {
  const job = mongoose.isValidObjectId(jobId) ? await Job.findById(jobId) : await Job.findOne({ humanId: String(jobId).trim().toUpperCase() });
  if (!job) throw new ApiError(404, 'Job not found. Check the Job ID.');
  if (job.activeStep !== 'completed') throw new ApiError(409, 'Only completed jobs count, so only completed jobs can be changed here');
  if (Boolean(job.disqualified?.at) === disqualified) throw new ApiError(409, disqualified ? 'This job is already disqualified' : 'This job already counts');
  // Straight to the database: this must not re-run the job's own save steps.
  await Job.updateOne({ _id: job._id }, { $set: { disqualified: disqualified ? { at: new Date(), by: adminId, reason } : { at: null, reason } } });
  await recordEvent({ partner: job.serviceProvider, key: `job:${job._id}:${disqualified ? 'out' : 'in'}:${Date.now()}`, kind: 'admin', title: disqualified ? `Job ${job.humanId || job.id} no longer counts` : `Job ${job.humanId || job.id} counts again`, detail: reason, actor: adminId });
  await logAudit({ user: adminId, action: disqualified ? 'job.disqualified' : 'job.requalified', type: 'System', entityType: 'Job', entityId: job._id, reason });
  await syncPartner(job.serviceProvider);
  return { job: job.humanId || job.id, disqualified };
}

export async function addRecognition({ partner: partnerId, kind, title, detail, hallOfFame, requestId }, adminId) {
  const partner = await findPartner(partnerId);
  const row = await recordAndNotify(
    partner,
    // The form's own id: pressing the button twice awards it once.
    { key: `${partner._id}:${kind}:${requestId}`, kind, title, detail, meta: { hallOfFame }, actor: adminId },
    { title: `Recognition: ${title}`, message: detail || 'NCC has recognised your work. See your achievements.', tab: 'achievements' },
  );
  if (!row) throw new ApiError(409, 'This recognition has already been added');
  await logAudit({ user: adminId, action: 'partner.recognised', type: 'User', entityType: 'ServiceProvider', entityId: partner._id, meta: { kind, title, hallOfFame } });
  return row;
}

export async function listHistory({ partner: partnerId, kinds, limit = 100 }) {
  const filter = { key: { $not: /:baseline$/ } };
  if (partnerId) filter.partner = (await findPartner(partnerId))._id;
  if (kinds) filter.kind = { $in: kinds.split('|') };
  return GrowthEvent.find(filter).sort({ createdAt: -1 }).limit(limit).populate('partner', 'name humanId').populate('actor', 'name');
}

// ─── Reports ──────────────────────────────────────────────────────────────

const monthOf = (d) => new Date(new Date(d).getTime() + 5.5 * 3600000).toISOString().slice(0, 7);

export async function report(now = new Date()) {
  const config = await getGrowthConfig();
  const ranks = activeRanks(config);
  const milestones = activeMilestones(config);
  const [partners, benefits, claims, promotions] = await Promise.all([
    ServiceProvider.find({ status: { $in: ['Active', 'Inactive'] } }).select('name humanId status rating specs serviceCityName joinedAt createdAt').lean(),
    PartnerBenefit.find().select('-usage').lean(),
    BenefitClaim.find().select('status outcome approvedAmount payout.amount benefit partner snapshot.name snapshot.facts.rankKey').lean(),
    GrowthEvent.find({ kind: 'rank', 'meta.promoted': true, 'meta.from': { $ne: null }, createdAt: { $gte: new Date(now.getTime() - 365 * 86400000) } }).select('createdAt').lean(),
  ]);
  const counts = await eligibleJobCounts(partners.map((p) => p._id));
  const live = benefits.filter((b) => b.status === 'Active');
  const people = partners.map((p) => {
    const jobs = counts.get(String(p._id)) || 0;
    const joinedAt = p.joinedAt || p.createdAt;
    const rankKey = rankFor({ jobs, rating: p.rating || 0 }, config).current?.key;
    const years = completedYears(joinedAt, now);
    return { ...p, joinedAt, rankKey, years, facts: { active: p.status === 'Active', jobs, rating: p.rating || 0, rankKey, years, categories: p.specs || [], cities: [p.serviceCityName].filter(Boolean) } };
  });
  const active = people.filter((p) => p.status === 'Active');
  const tally = (list, key) => list.reduce((acc, x) => ({ ...acc, [key(x)]: (acc[key(x)] || 0) + 1 }), {});
  const byRank = tally(active, (p) => p.rankKey);

  const paid = claims.filter((c) => c.payout?.amount > 0);
  const sum = (list) => list.reduce((t, c) => t + c.payout.amount, 0);
  const groupPaid = (key) => paid.reduce((acc, c) => ({ ...acc, [key(c)]: (acc[key(c)] || 0) + c.payout.amount }), {});
  const paidByRank = groupPaid((c) => c.snapshot.facts.rankKey);
  const paidByScheme = groupPaid((c) => String(c.benefit));
  const claimsByScheme = tally(claims, (c) => String(c.benefit));
  const paidPartners = new Set(paid.map((c) => String(c.partner))).size;

  const horizon = new Date(now.getTime() + config.settings.anniversaryReportDays * 86400000);
  const anniversaries = active
    .map((p) => ({ name: p.name, humanId: p.humanId, years: p.years + 1, date: anniversary(p.joinedAt, p.years + 1) }))
    .filter((a) => a.date > now && a.date <= horizon)
    .map((a) => ({ ...a, milestone: milestones.find((m) => m.years === a.years)?.title || null }))
    .sort((a, b) => a.date - b.date)
    .slice(0, 50);

  const bands = [[0, 1], [1, 3], [3, 5], [5, 10], [10, 15], [15, 20], [20, Infinity]];
  const inBand = (p, [from, to]) => p.years >= from && p.years < to;
  return {
    totals: {
      partners: active.length,
      claims: claims.length,
      approved: claims.filter((c) => c.approvedAmount > 0 || ['Approved', 'Finance Processing', 'Paid/Fulfilled'].includes(c.status) || c.outcome === 'paid').filter((c) => c.outcome !== 'rejected').length,
      rejected: claims.filter((c) => c.outcome === 'rejected').length,
      open: claims.filter((c) => !c.outcome && c.status !== 'Closed').length,
      paidAmount: sum(paid),
      costPerPaidPartner: paidPartners ? Math.round(sum(paid) / paidPartners) : 0,
    },
    funds: benefits.reduce((f, b) => ({ allocated: f.allocated + (b.budget || 0), reserved: f.reserved + b.reserved, spent: f.spent + b.spent, remaining: f.remaining + Math.max(0, (b.budget || 0) - b.reserved - b.spent) }), { allocated: 0, reserved: 0, spent: 0, remaining: 0 }),
    byRank: ranks.map((r) => ({ key: r.key, abbr: r.abbr, name: r.name, partners: byRank[r.key] || 0, paid: paidByRank[r.key] || 0 })),
    // Retention: of everyone who reached this tenure, how many are still active.
    byTenure: bands.map((band) => {
      const all = people.filter((p) => inBand(p, band));
      const still = all.filter((p) => p.status === 'Active').length;
      return { label: band[1] === Infinity ? `${band[0]}+ years` : `${band[0]}-${band[1]} years`, active: still, total: all.length, retention: all.length ? Math.round((still / all.length) * 100) : null };
    }),
    promotions: Object.entries(tally(promotions, (e) => monthOf(e.createdAt))).sort().map(([month, count]) => ({ month, count })),
    schemes: benefits.map((b) => ({
      id: String(b._id), name: b.name, status: b.status, budget: b.budget, reserved: b.reserved, spent: b.spent,
      claims: claimsByScheme[String(b._id)] || 0,
      paid: paidByScheme[String(b._id)] || 0,
      eligible: live.includes(b) ? active.filter((p) => ['Eligible', 'Available'].includes(benefitStanding(b, p.facts, config, { now }).status)).length : null,
    })),
    anniversaries,
  };
}
