import { ApiError } from '../../middleware/errorHandler.js';
import { PartnerBenefit } from './partnerBenefit.model.js';
import { BenefitClaim } from './benefitClaim.model.js';
import { GrowthEvent } from './growthEvent.model.js';
import { activeMilestones, activeRanks, anniversary, benefitStanding, isFinancial, periodKey } from './eligibility.js';
import { partnerStanding, syncStanding, unlockKey } from './progress.service.js';

// What the partner app shows. Everything is worked out here, on the server.

const CLAIM_TO_STATUS = {
  Submitted: 'Applied',
  'Eligibility Check': 'Under Review',
  'Under Review': 'Under Review',
  'Information Required': 'Under Review',
  Approved: 'Approved',
  'Finance Processing': 'Approved',
  'Paid/Fulfilled': 'Disbursed',
};

function benefitView(benefit, { facts, config }, { unlocked, claim, now }) {
  const standing = benefitStanding(benefit, facts, config, { now, unlocked });
  const canApply = standing.status === 'Available' && benefit.claimRequired && !claim?.live;
  const claimStatus = claim && (claim.outcome === 'rejected' ? 'Rejected' : claim.outcome === 'paid' ? 'Disbursed' : CLAIM_TO_STATUS[claim.status]);
  return {
    id: String(benefit._id),
    kind: benefit.kind,
    name: benefit.name,
    category: benefit.category,
    description: benefit.description,
    icon: benefit.icon,
    valueType: benefit.valueType,
    valueText: benefit.valueText,
    amount: benefit.amount,
    maxClaim: benefit.valueType === 'amount' ? benefit.amount : benefit.perPartnerCap,
    financial: isFinancial(benefit),
    frequency: benefit.frequency,
    customDays: benefit.customDays,
    startDate: benefit.startDate,
    endDate: benefit.endDate,
    claimRequired: benefit.claimRequired,
    claimType: benefit.claimType,
    requiredDocuments: benefit.requiredDocuments,
    otherConditions: benefit.otherConditions,
    terms: benefit.terms,
    // Partners who can never qualify are shown Locked; "Not Eligible" is an admin preview label.
    status: claimStatus || (standing.status === 'Not Eligible' ? 'Locked' : standing.status),
    unlockHint: standing.unlockHint,
    rules: standing.rules,
    loyalty: benefit.eligibility.groups.some((g) => g.conditions.some((c) => c.type === 'min_years')),
    rankKeys: benefit.eligibility.groups.flatMap((g) => g.conditions).filter((c) => c.type === 'min_rank').map((c) => c.value),
    canApply,
    claimId: claim ? String(claim._id) : null,
  };
}

export async function getGrowth(partnerId, nowOrOptions = new Date(), options = {}) {
  const now = nowOrOptions instanceof Date ? nowOrOptions : new Date();
  const { eventsPage = 1, eventsLimit = 300 } = nowOrOptions instanceof Date ? options : (nowOrOptions || {});
  const standing = await partnerStanding(partnerId, now);
  if (!standing) throw new ApiError(404, 'Partner not found');
  const { config, provider, facts, rank, loyalty } = standing;
  // Draft and paused schemes are never sent. Ended ones show only as Expired.
  const live = await PartnerBenefit.find({ status: 'Active' }).select('-usage').sort({ createdAt: 1 }).lean();
  await syncStanding(standing, provider.status === 'Active' ? live : [], now);

  const claims = await BenefitClaim.find({ partner: partnerId }).sort({ createdAt: -1 }).select('benefit periodKey live outcome status').lean();
  const ended = await PartnerBenefit.find({ status: 'Expired', _id: { $in: claims.map((c) => c.benefit) } }).select('-usage').lean();
  const unlocks = new Set(
    (await GrowthEvent.find({ key: { $in: live.map((b) => unlockKey(partnerId, b._id)) } }).select('key').lean()).map((e) => e.key),
  );
  const benefits = [...live, ...ended]
    .map((b) => benefitView(b, standing, {
      now,
      unlocked: unlocks.has(unlockKey(partnerId, b._id)),
      // Newest first, so this is the latest claim in the current period.
      claim: claims.find((c) => String(c.benefit) === String(b._id) && c.periodKey === periodKey(b, now)),
    }))
    .filter((b, i) => [...live, ...ended][i].visibility === 'all' || !['Locked', 'Upcoming'].includes(b.status));

  const evFilter = { partner: partnerId, key: { $not: /:baseline$/ } };
  const evPage = Math.max(1, Number.parseInt(eventsPage, 10) || 1);
  const evLimit = Math.min(500, Math.max(1, Number.parseInt(eventsLimit, 10) || 300));
  const [events, eventsTotal] = await Promise.all([
    GrowthEvent.find(evFilter).sort({ createdAt: -1 }).skip((evPage - 1) * evLimit).limit(evLimit).lean(),
    GrowthEvent.countDocuments(evFilter),
  ]);
  return {
    eventsMeta: { page: evPage, limit: evLimit, total: eventsTotal, totalPages: Math.max(1, Math.ceil(eventsTotal / evLimit)) },
    profile: {
      name: provider.name,
      humanId: provider.humanId,
      active: facts.active,
      jobs: facts.jobs,
      rating: facts.rating,
    },
    rank: {
      current: rank.current, next: rank.next, jobsToGo: rank.jobsToGo, ratingNeeded: rank.ratingNeeded, percent: rank.percent,
      list: activeRanks(config).map((r, i, all) => ({
        ...r.toObject(),
        maxJobs: all[i + 1] ? all[i + 1].minJobs - 1 : null,
        state: i < rank.index ? 'completed' : i === rank.index ? 'current' : 'locked',
        jobsToGo: Math.max(0, r.minJobs - facts.jobs),
      })),
    },
    loyalty: {
      ...loyalty,
      list: activeMilestones(config).map((m) => ({
        ...m.toObject(),
        reached: m.years <= loyalty.years,
        date: loyalty.joinedAt ? anniversary(loyalty.joinedAt, m.years) : null,
      })),
    },
    benefits,
    history: events.map(({ _id, kind, title, detail, createdAt, meta }) => ({
      id: String(_id), kind, title, detail, at: createdAt, hallOfFame: Boolean(meta?.hallOfFame),
    })),
  };
}
