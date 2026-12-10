// Pure rank, loyalty and benefit rules. The partner app, claims and the
// admin's "Preview as Partner" all use these same functions, so what an admin
// previews is exactly what partners get.

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const ist = (date) => new Date(new Date(date).getTime() + IST_OFFSET_MS);
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

export const activeRanks = (config) => (config.ranks || []).filter((r) => r.isActive).sort((a, b) => a.minJobs - b.minJobs);
export const activeMilestones = (config) => (config.milestones || []).filter((m) => m.isActive).sort((a, b) => a.years - b.years);

/** The rank reached: each step needs its jobs and its rating, with none skipped. */
export function rankFor({ jobs = 0, rating = 0 }, config) {
  const ranks = activeRanks(config);
  let index = 0;
  while (index + 1 < ranks.length && jobs >= ranks[index + 1].minJobs && rating >= (ranks[index + 1].minRating || 0)) index += 1;
  const current = ranks[index] || null;
  const next = ranks[index + 1] || null;
  const span = next ? Math.max(1, next.minJobs - current.minJobs) : 1;
  return {
    index,
    current,
    next,
    jobsToGo: next ? Math.max(0, next.minJobs - jobs) : 0,
    ratingNeeded: next && rating < (next.minRating || 0) ? next.minRating : null,
    percent: next ? Math.max(0, Math.min(100, Math.round(((jobs - current.minJobs) / span) * 100))) : 100,
  };
}

/** Anniversary number `years` of a joining date, on the Indian calendar. */
export function anniversary(joinedAt, years) {
  const j = ist(joinedAt);
  const target = new Date(Date.UTC(j.getUTCFullYear() + years, j.getUTCMonth(), j.getUTCDate()));
  // 29 February falls back to 28 February in other years.
  if (target.getUTCMonth() !== j.getUTCMonth()) target.setUTCDate(0);
  return new Date(target.getTime() - IST_OFFSET_MS);
}

export function completedYears(joinedAt, now = new Date()) {
  if (!joinedAt) return 0;
  let years = Math.max(0, ist(now).getUTCFullYear() - ist(joinedAt).getUTCFullYear());
  while (years > 0 && anniversary(joinedAt, years) > now) years -= 1;
  return years;
}

/** Loyalty depends only on time with NCC, never on rank. */
export function loyaltyFor(joinedAt, config, now = new Date()) {
  const years = completedYears(joinedAt, now);
  const list = activeMilestones(config);
  const next = list.find((m) => m.years > years) || null;
  const nextDate = next && joinedAt ? anniversary(joinedAt, next.years) : null;
  return {
    joinedAt: joinedAt || null,
    years,
    current: [...list].reverse().find((m) => m.years <= years) || null,
    next,
    nextDate,
    daysToGo: nextDate ? Math.max(0, Math.ceil((nextDate - now) / 86400000)) : null,
  };
}

/** The claim window `now` falls in, in Indian time. */
export function periodKey(benefit, now = new Date()) {
  const d = ist(now);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  if (benefit.frequency === 'monthly') return `${y}-${String(m + 1).padStart(2, '0')}`;
  if (benefit.frequency === 'quarterly') return `${y}-Q${Math.floor(m / 3) + 1}`;
  if (benefit.frequency === 'annual') return String(y);
  if (benefit.frequency === 'custom') {
    const days = Math.max(1, benefit.customDays || 1);
    return `c${Math.floor((now - new Date(benefit.startDate || 0)) / (days * 86400000))}`;
  }
  return 'once';
}

function checkCondition({ type, value }, facts, config) {
  if (type === 'min_rank') {
    const ranks = activeRanks(config);
    const need = ranks.findIndex((r) => r.key === value);
    const have = ranks.findIndex((r) => r.key === facts.rankKey);
    // A missing or switched-off rank never passes.
    return { label: need < 0 ? 'A rank that is not available now' : `Rank ${ranks[need].abbr} or above`, met: need >= 0 && have >= need, fixed: need < 0 };
  }
  if (type === 'min_years') return { label: `${value} year${Number(value) === 1 ? '' : 's'} with NCC`, met: facts.years >= Number(value) };
  if (type === 'min_jobs') return { label: `${Number(value).toLocaleString('en-IN')} eligible completed jobs`, met: facts.jobs >= Number(value) };
  if (type === 'min_rating') return { label: `Rating of ${value} or above`, met: facts.rating >= Number(value) };
  const wanted = Array.isArray(value) ? value : [value];
  if (type === 'categories') return { label: `Service: ${wanted.join(' / ')}`, met: wanted.some((w) => (facts.categories || []).some((c) => same(c, w))), fixed: true };
  if (type === 'cities') return { label: `Area: ${wanted.join(' / ')}`, met: wanted.some((w) => (facts.cities || []).some((c) => same(c, w))), fixed: true };
  return { label: 'Unknown condition', met: false, fixed: true };
}

const join = (logic, results) => !results.length || (logic === 'OR' ? results.some(Boolean) : results.every(Boolean));

export function evaluateRules(benefit, facts, config) {
  const groups = (benefit.eligibility?.groups || [])
    .filter((g) => g.conditions?.length)
    .map((g) => {
      const conditions = g.conditions.map((c) => checkCondition(c, facts, config));
      return { logic: g.logic, conditions, met: join(g.logic, conditions.map((c) => c.met)) };
    });
  const active = { label: 'Active NCC partner', met: Boolean(facts.active) };
  // Could time and work alone satisfy this, or does service/area rule it out?
  const reachable = join(benefit.eligibility?.logic, groups.map((g) => join(g.logic, g.conditions.map((c) => c.met || !c.fixed))));
  return {
    met: active.met && join(benefit.eligibility?.logic, groups.map((g) => g.met)),
    reachable: active.met && reachable,
    logic: benefit.eligibility?.logic || 'AND',
    active,
    groups,
  };
}

/** What this partner would look like at their next rank, and at their next milestone. */
function nextSteps(facts, config) {
  const ranks = activeRanks(config);
  const nextRank = ranks[ranks.findIndex((r) => r.key === facts.rankKey) + 1];
  const nextMilestone = activeMilestones(config).find((m) => m.years > facts.years);
  return [
    nextRank && { label: `Unlocks at ${nextRank.abbr}`, facts: { ...facts, rankKey: nextRank.key, jobs: Math.max(facts.jobs, nextRank.minJobs), rating: Math.max(facts.rating, nextRank.minRating || 0) } },
    nextMilestone && { label: `Unlocks at ${nextMilestone.title} (${nextMilestone.years} years)`, facts: { ...facts, years: nextMilestone.years } },
  ].filter(Boolean);
}

/**
 * The benefit's standing before claims are considered: Expired, Upcoming,
 * Locked, Not Eligible, Eligible (qualifies, awaiting admin unlock) or Available.
 */
export function benefitStanding(benefit, facts, config, { now = new Date(), unlocked = false } = {}) {
  const rules = evaluateRules(benefit, facts, config);
  const result = (status, unlockHint = '') => ({ status, unlockHint, rules });
  if (benefit.endDate && new Date(benefit.endDate) < now) return result('Expired');
  if (!rules.met) {
    if (!rules.reachable) return result('Not Eligible');
    const step = nextSteps(facts, config).find((s) => evaluateRules(benefit, s.facts, config).met);
    return step ? result('Upcoming', step.label) : result('Locked');
  }
  if (benefit.startDate && new Date(benefit.startDate) > now) return result('Upcoming', 'Opens on its start date');
  return result(benefit.autoUnlock || unlocked ? 'Available' : 'Eligible');
}

export const isFinancial = (b) =>
  b.valueType === 'amount' || ((b.valueType === 'percentage' || b.valueType === 'coverage') && ['reimbursement', 'direct_payout'].includes(b.claimType));
