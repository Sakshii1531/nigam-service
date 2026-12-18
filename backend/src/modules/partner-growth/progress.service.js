import { Job } from '../service-provider/job.model.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { ServiceRequest } from '../service-requests/serviceRequest.model.js';
import { Booking } from '../booking/booking.model.js';
import { emit as emitNotification } from '../notifications/notification.service.js';
import { getGrowthConfig } from './growthConfig.model.js';
import { GrowthEvent } from './growthEvent.model.js';
import { PartnerBenefit } from './partnerBenefit.model.js';
import { activeMilestones, benefitStanding, loyaltyFor, rankFor } from './eligibility.js';

/**
 * Eligible completed jobs per partner — the only job count career ranks use.
 * Counted from the jobs themselves: completed, not disqualified by an admin,
 * and not on a cancelled request or booking. (A request has at most one job,
 * so the same visit is never counted twice.)
 * @returns Map of partner id → count
 */
export async function eligibleJobCounts(partnerIds) {
  const rows = await Job.aggregate([
    { $match: { serviceProvider: { $in: partnerIds }, activeStep: 'completed', 'disqualified.at': null } },
    { $lookup: { from: ServiceRequest.collection.name, localField: 'serviceRequest', foreignField: '_id', pipeline: [{ $project: { status: 1, booking: 1 } }], as: 'sr' } },
    { $match: { 'sr.0': { $exists: true }, 'sr.status': { $ne: 'Cancelled' } } },
    { $lookup: { from: Booking.collection.name, localField: 'sr.booking', foreignField: '_id', pipeline: [{ $project: { status: 1 } }], as: 'booking' } },
    { $match: { 'booking.status': { $ne: 'Cancelled' } } },
    { $group: { _id: '$serviceProvider', jobs: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.jobs]));
}

/** Everything the rules look at, for one partner. Never taken from the app. */
export function factsFor(provider, jobs, config, now = new Date()) {
  const rating = provider.rating || 0;
  const rank = rankFor({ jobs, rating }, config);
  const loyalty = loyaltyFor(provider.joinedAt || provider.createdAt, config, now);
  return {
    rank,
    loyalty,
    facts: {
      active: provider.status === 'Active',
      jobs,
      rating,
      rankKey: rank.current?.key || null,
      years: loyalty.years,
      categories: provider.specs || [],
      cities: [provider.serviceCityName, provider.city?.name].filter(Boolean),
    },
  };
}

export async function partnerStanding(partnerId, now = new Date()) {
  const [config, provider, counts] = await Promise.all([
    getGrowthConfig(),
    ServiceProvider.findById(partnerId).populate('city', 'name'),
    eligibleJobCounts([partnerId]),
  ]);
  if (!provider) return null;
  return { config, provider, ...factsFor(provider, counts.get(String(partnerId)) || 0, config, now) };
}

/** The partner's rank, for customers: no job history or rating criteria. */
export async function publicRank(provider) {
  const partnerId = provider._id;
  const [config, counts] = await Promise.all([getGrowthConfig(), eligibleJobCounts([partnerId])]);
  const jobs = counts.get(String(partnerId)) || 0;
  const { current } = rankFor({ jobs, rating: provider.rating || 0 }, config);
  return { jobs, rank: current ? { abbr: current.abbr, name: current.name, color: current.color } : null };
}

/** Adds a history row once. Returns it only to the caller whose insert won. */
export async function recordEvent(event) {
  try {
    return await GrowthEvent.create(event);
  } catch (err) {
    if (err.code === 11000) return null;
    throw err;
  }
}

export async function recordAndNotify(provider, event, notify) {
  const row = await recordEvent({ partner: provider._id, ...event });
  if (row && notify && provider.user) {
    await emitNotification('growth.update', { user: provider.user, ...notify, dedupeKey: `growth:${event.key}` });
  }
  return row;
}

/**
 * Brings one partner's history up to date and notifies them of what is new.
 * The first run for a partner only sets a starting point: people who were
 * partners before this module existed are not sent years of old milestones.
 */
export async function syncStanding({ provider, config, facts, rank, loyalty }, benefits, now = new Date()) {
  const id = String(provider._id);
  const baselineKey = `${id}:baseline`;
  const started = await GrowthEvent.exists({ key: baselineKey });
  const tell = (title, message, tab) => (started ? { title, message, tab } : null);

  const lastRank = await GrowthEvent.findOne({ partner: provider._id, kind: 'rank' }).sort({ createdAt: -1, _id: -1 }).lean();
  const lastKey = lastRank?.meta?.rankKey || null;
  if (rank.current && lastKey !== rank.current.key) {
    const position = (key) => config.ranks.filter((r) => r.isActive).sort((a, b) => a.minJobs - b.minJobs).findIndex((r) => r.key === key);
    const promoted = !lastKey || position(rank.current.key) > position(lastKey);
    await recordAndNotify(
      provider,
      {
        // Chained to the previous row: two workers seeing the same change write one row,
        // while a later genuine return to this rank is still recorded.
        key: `${id}:rank:${lastRank?._id || 'first'}:${rank.current.key}`,
        kind: 'rank',
        title: promoted ? `Reached ${rank.current.abbr} - ${rank.current.name}` : `Rank updated to ${rank.current.abbr} - ${rank.current.name}`,
        detail: `${facts.jobs} eligible completed jobs`,
        meta: { rankKey: rank.current.key, from: lastKey, jobs: facts.jobs, rating: facts.rating, promoted },
      },
      promoted
        ? tell(`You are now ${rank.current.abbr}!`, `Congratulations! You reached ${rank.current.name}. See what it unlocks.`, 'ranks')
        : tell('Your career rank was updated', `Your rank is now ${rank.current.name}. Open Growth & Welfare for details.`, 'ranks'),
    );
  }

  for (const count of config.settings.jobMilestones.filter((n) => n <= facts.jobs)) {
    await recordAndNotify(
      provider,
      { key: `${id}:jobs:${count}`, kind: 'jobs', title: `${count.toLocaleString('en-IN')} job${count === 1 ? '' : 's'} completed`, meta: { count } },
      tell('Achievement unlocked', `You completed ${count.toLocaleString('en-IN')} eligible job${count === 1 ? '' : 's'}.`, 'achievements'),
    );
  }

  for (const m of activeMilestones(config).filter((x) => x.years <= loyalty.years)) {
    await recordAndNotify(
      provider,
      { key: `${id}:loyalty:${m.key}`, kind: 'loyalty', title: m.title, detail: `${m.years} year${m.years === 1 ? '' : 's'} with NCC`, meta: { milestoneKey: m.key, years: m.years } },
      tell(`${m.title} - ${m.years} year${m.years === 1 ? '' : 's'} with NCC`, 'Thank you for growing with NCC. See your loyalty journey.', 'loyalty'),
    );
  }

  for (const c of provider.certifications || []) {
    // Certifications have no _id of their own, so the NCC certificate number identifies one.
    if (c.name && c.certificateId) await recordEvent({ partner: provider._id, key: `${id}:cert:${c.certificateId}`, kind: 'certification', title: c.name, detail: c.certificateId });
  }

  for (const b of benefits) {
    const key = `${id}:unlock:${b._id}`;
    const { status } = benefitStanding(b, facts, config, { now, unlocked: await isUnlocked(provider._id, b._id) });
    if (status !== 'Available') continue;
    await recordAndNotify(
      provider,
      { key, kind: 'benefit', title: `${b.name} unlocked`, meta: { benefit: String(b._id), version: b.version } },
      tell('New benefit unlocked', `${b.name} is now available to you. See its terms${b.claimRequired ? ' and apply' : ''}.`, 'benefits'),
    );
    const left = b.endDate ? Math.ceil((new Date(b.endDate) - now) / 86400000) : null;
    if (left !== null && left >= 0 && left <= config.settings.expiryNoticeDays) {
      await recordAndNotify(
        provider,
        { key: `${id}:expiring:${b._id}:${new Date(b.endDate).toISOString().slice(0, 10)}`, kind: 'benefit', title: `${b.name} is ending soon`, meta: { benefit: String(b._id) } },
        tell('Benefit ending soon', `${b.name} ends in ${left} day${left === 1 ? '' : 's'}.`, 'benefits'),
      );
    }
  }

  if (!started) await recordEvent({ partner: provider._id, key: baselineKey, kind: 'admin', title: 'Joined Growth & Welfare' });
}

export const unlockKey = (partnerId, benefitId) => `${partnerId}:admin-unlock:${benefitId}`;
export const isUnlocked = async (partnerId, benefitId) => Boolean(await GrowthEvent.exists({ key: unlockKey(partnerId, benefitId) }));

export async function syncPartner(partnerId) {
  const standing = await partnerStanding(partnerId);
  if (!standing) return;
  const benefits = standing.provider.status === 'Active' ? await PartnerBenefit.find({ status: 'Active' }).lean() : [];
  await syncStanding(standing, benefits);
}

/** Hourly: close ended schemes, then catch anniversaries, unlocks and rank changes. */
export async function runGrowthSweep(now = new Date()) {
  await PartnerBenefit.updateMany({ status: 'Active', endDate: { $ne: null, $lt: now } }, { $set: { status: 'Expired' } });
  const [config, benefits] = await Promise.all([getGrowthConfig(), PartnerBenefit.find({ status: 'Active' }).lean()]);
  let lastId = null;
  let partners = 0;
  for (;;) {
    const batch = await ServiceProvider.find({ status: 'Active', ...(lastId ? { _id: { $gt: lastId } } : {}) })
      .sort({ _id: 1 }).limit(200).populate('city', 'name');
    if (!batch.length) return { partners };
    const counts = await eligibleJobCounts(batch.map((p) => p._id));
    for (const provider of batch) {
      try {
        await syncStanding({ provider, config, ...factsFor(provider, counts.get(String(provider._id)) || 0, config, now) }, benefits, now);
        partners += 1;
      } catch (err) {
        console.warn(`[partner-growth] could not update ${provider._id}:`, err.message);
      }
    }
    lastId = batch[batch.length - 1]._id;
  }
}
