import { describe, it, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { registerAllModels } from '../src/config/registerModels.js';
import { ensureIndexes } from '../src/config/db.js';
import { User } from '../src/modules/auth/user.model.js';
import { signAccessToken } from '../src/modules/auth/tokens.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { ServiceProvider } from '../src/modules/service-provider/serviceProvider.model.js';
import { Job } from '../src/modules/service-provider/job.model.js';
import { ServiceRequest } from '../src/modules/service-requests/serviceRequest.model.js';
import { Booking } from '../src/modules/booking/booking.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { AuditLog } from '../src/modules/super-admin/auditLog.model.js';
import { GrowthConfig, DEFAULT_MILESTONES, DEFAULT_RANKS, getGrowthConfig } from '../src/modules/partner-growth/growthConfig.model.js';
import { PartnerBenefit } from '../src/modules/partner-growth/partnerBenefit.model.js';
import { BenefitClaim } from '../src/modules/partner-growth/benefitClaim.model.js';
import { GrowthEvent } from '../src/modules/partner-growth/growthEvent.model.js';
import { benefitStanding, completedYears, loyaltyFor, periodKey, rankFor } from '../src/modules/partner-growth/eligibility.js';
import { eligibleJobCounts, runGrowthSweep, syncPartner } from '../src/modules/partner-growth/progress.service.js';
import { ROLES } from '../src/config/constants.js';
import { listenOnLoopback, closeServer } from './helpers/loopbackServer.js';
import { testDbUri } from './helpers/testDb.js';
import { readOtpCode } from './helpers/otp.js';

// Partner Growth & Welfare (client brief, Nov 2026).

const ADMIN = '/api/v1/super-admin/partner-growth';
const PARTNER = '/api/v1/service-provider/growth';
const PDF = Buffer.from('%PDF-1.4 test receipt');
const config = { ranks: DEFAULT_RANKS, milestones: DEFAULT_MILESTONES };
let app;
let seq = 0;
const api = () => request(app);
const bearer = (token) => ({ Authorization: `Bearer ${token}` });

// A super admin with no roles at all: the account itself gives full access.
async function admin() {
  const email = `growth-${(seq += 1)}@test.local`;
  await User.create({ role: ROLES.SUPER_ADMIN, name: `Admin ${seq}`, email, passwordHash: await hashPassword('password123'), status: 'Active' });
  await api().post('/api/v1/auth/login').send({ role: 'super_admin', identifier: email, password: 'password123' }).expect(200);
  const res = await api().post('/api/v1/auth/otp/verify').send({ role: 'super_admin', identifier: email, code: readOtpCode(email) }).expect(200);
  return bearer(res.body.data.accessToken);
}

async function partner({ years = 0, ...fields } = {}) {
  const phone = String(9400000000 + (seq += 1));
  const user = await User.create({ role: ROLES.SERVICE_PROVIDER, phone, name: 'Partner', passwordHash: await hashPassword('password123') });
  const joinedAt = new Date();
  joinedAt.setFullYear(joinedAt.getFullYear() - years);
  joinedAt.setDate(joinedAt.getDate() - 3);
  const doc = await ServiceProvider.create({ user: user._id, name: `Partner ${seq}`, phone, status: 'Active', specs: ['AC'], serviceCityName: 'Indore', rating: 4.5, joinedAt, ...fields });
  const res = await api().post('/api/v1/auth/login').send({ role: 'service_provider', identifier: phone, password: 'password123' }).expect(200);
  return { doc, user, auth: bearer(res.body.data.accessToken) };
}

/** Completed jobs written straight in: only the fields the count reads. */
async function jobs(doc, count, { srStatus = 'Customer Confirmation', bookingStatus = 'Completed', ...job } = {}) {
  const rows = Array.from({ length: count }, () => ({ sr: new mongoose.Types.ObjectId(), booking: new mongoose.Types.ObjectId() }));
  await Booking.collection.insertMany(rows.map((r) => ({ _id: r.booking, status: bookingStatus })));
  await ServiceRequest.collection.insertMany(rows.map((r) => ({ _id: r.sr, status: srStatus, booking: r.booking })));
  await Job.collection.insertMany(rows.map((r) => ({ serviceRequest: r.sr, serviceProvider: doc._id, activeStep: 'completed', type: 'NCC Paid Service', humanId: `JOB-T${(seq += 1)}`, ...job })));
}

const benefitBody = (changes = {}) => ({
  kind: 'benefit', name: `Fuel Support ${(seq += 1)}`, category: 'Fuel/Travel Support', valueType: 'amount', amount: 2000, valueText: 'Rs. 2,000/month',
  frequency: 'monthly', eligibility: { logic: 'AND', groups: [{ logic: 'AND', conditions: [{ type: 'min_jobs', value: 2 }] }] },
  budget: 10000, perPartnerCap: 5000, claimRequired: true, claimType: 'reimbursement', requiredDocuments: ['Fuel bill'],
  financeApproval: true, autoUnlock: true, visibility: 'all', terms: 'Reimbursed against valid bills.', ...changes,
});
const sample = { jobs: 5, years: 0, rating: 4, category: 'AC', city: 'Indore', active: true };

async function activeBenefit(manager, changes) {
  const b = (await api().post(`${ADMIN}/benefits`).set(manager).send(benefitBody(changes)).expect(201)).body.data;
  await api().post(`${ADMIN}/benefits/${b.id}/preview`).set(manager).send(sample).expect(200);
  return (await api().post(`${ADMIN}/benefits/${b.id}/status`).set(manager).send({ status: 'Active', version: b.version }).expect(200)).body.data;
}
const apply = (p, id, amount = 1500, file = PDF) => {
  const req = api().post(`${PARTNER}/benefits/${id}/claims`).set(p.auth).field('acceptTerms', 'true').field('requestedAmount', String(amount));
  return file ? req.attach('documents', file, { filename: 'bill.pdf', contentType: 'application/pdf' }) : req;
};
const act = (who, id, action, body = {}) => api().post(`${ADMIN}/claims/${id}/actions`).set(who).send({ action, ...body });
async function toReview(who, id) {
  await act(who, id, 'check').expect(200);
  await act(who, id, 'review').expect(200);
}

beforeAll(async () => {
  await registerAllModels();
  await mongoose.connect(testDbUri('partner_growth'));
  await ensureIndexes();
  app = await listenOnLoopback(createApp());
});
afterAll(async () => {
  await closeServer(app);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
beforeEach(async () => {
  await Promise.all([User, ServiceProvider, Job, ServiceRequest, Booking, Notification, AuditLog, GrowthConfig, PartnerBenefit, BenefitClaim, GrowthEvent].map((m) => m.deleteMany({})));
});

describe('rules', () => {
  it('uses the client\'s exact rank thresholds', () => {
    const cases = [[0, 'TSP'], [99, 'TSP'], [100, 'SP'], [999, 'SP'], [1000, 'SSP'], [2499, 'SSP'], [2500, 'LSSP'], [4999, 'LSSP'], [5000, 'MSP'], [9999, 'MSP'], [10000, 'ESP'], [19999, 'ESP'], [20000, 'NCP']];
    for (const [n, abbr] of cases) expect([n, rankFor({ jobs: n, rating: 0 }, config).current.abbr]).toEqual([n, abbr]);
    expect(rankFor({ jobs: 1245, rating: 0 }, config)).toMatchObject({ jobsToGo: 1255, next: { abbr: 'LSSP' } });
  });

  it('counts loyalty on the Indian calendar, whatever the rank', () => {
    const joined = new Date('2020-11-29T00:30:00+05:30');
    expect(completedYears(joined, new Date('2025-11-28T23:59:00+05:30'))).toBe(4);
    expect(completedYears(joined, new Date('2025-11-29T00:01:00+05:30'))).toBe(5);
    expect(completedYears(new Date('2024-02-29T10:00:00+05:30'), new Date('2025-02-28T12:00:00+05:30'))).toBe(1);
    expect(loyaltyFor(joined, config, new Date('2026-01-01T00:00:00Z'))).toMatchObject({ years: 5, current: { title: 'Loyal Partner' }, next: { title: 'Legacy Partner' } });
    expect(periodKey({ frequency: 'monthly' }, new Date('2026-11-30T20:00:00Z'))).toBe('2026-12');
    expect(periodKey({ frequency: 'quarterly' }, new Date('2026-11-29T00:00:00Z'))).toBe('2026-Q4');
  });

  it('works out each benefit standing, including nested AND / OR', () => {
    const facts = { active: true, jobs: 1200, rating: 4.2, rankKey: 'ssp', years: 2, categories: ['AC'], cities: ['Indore'] };
    const standing = (groups, extra = {}) => benefitStanding({ autoUnlock: true, eligibility: { logic: extra.logic || 'AND', groups: groups.map(([logic, ...conditions]) => ({ logic, conditions })) }, ...extra }, { ...facts, ...extra.facts }, config).status;
    const rank = (value) => ({ type: 'min_rank', value });
    const years = (value) => ({ type: 'min_years', value });
    expect(standing([['AND', rank('ssp'), { type: 'min_jobs', value: 1000 }]])).toBe('Available');
    expect(standing([['AND', rank('ssp')]], { autoUnlock: false })).toBe('Eligible');
    expect(standing([['AND', rank('lssp')]])).toBe('Upcoming');
    expect(standing([['AND', years(3)]])).toBe('Upcoming');
    expect(standing([['AND', rank('ncp')]])).toBe('Locked');
    expect(standing([['AND', { type: 'cities', value: ['Delhi'] }]])).toBe('Not Eligible');
    expect(standing([['OR', rank('ncp'), { type: 'cities', value: ['indore'] }]])).toBe('Available');
    expect(standing([['AND', rank('ncp')], ['AND', years(1)]], { logic: 'OR' })).toBe('Available');
    expect(standing([['AND', rank('ssp')]], { facts: { active: false } })).toBe('Not Eligible');
    expect(standing([['AND', rank('ssp')]], { endDate: new Date(Date.now() - 1000) })).toBe('Expired');
    expect(standing([['AND', rank('ssp')]], { startDate: new Date(Date.now() + 86400000) })).toBe('Upcoming');
    expect(standing([['AND', rank('removed-rank')]])).toBe('Not Eligible');
  });
});

describe('eligible jobs, rank and history', () => {
  it('counts only completed jobs that are not cancelled or disqualified', async () => {
    const p = await partner({ completedJobsCount: 9999 });
    await jobs(p.doc, 3);
    await jobs(p.doc, 2, { srStatus: 'Cancelled' });
    await jobs(p.doc, 2, { bookingStatus: 'Cancelled' });
    await jobs(p.doc, 2, { activeStep: 'billing' });
    await jobs(p.doc, 1, { disqualified: { at: new Date() } });
    expect((await eligibleJobCounts([p.doc._id])).get(String(p.doc._id))).toBe(3);
    const me = (await api().get(PARTNER).set(p.auth).expect(200)).body.data;
    expect(me).toMatchObject({ profile: { jobs: 3 }, rank: { current: { abbr: 'TSP' }, next: { abbr: 'SP' }, jobsToGo: 97 } });
    expect(me.rank.list.map((r) => r.state)).toEqual(['current', ...Array(6).fill('locked')]);
  });

  it('an admin can disqualify a job with a reason; rank and history follow', async () => {
    const manager = await admin();
    const p = await partner();
    await jobs(p.doc, 100);
    await syncPartner(p.doc._id);
    const job = await Job.findOne({ serviceProvider: p.doc._id }).lean();
    const url = `${ADMIN}/jobs/${job.humanId}/eligibility`;
    await api().post(url).set(manager).send({ disqualified: true, reason: '' }).expect(400);
    await api().post(url).set(manager).send({ disqualified: true, reason: 'Duplicate visit' }).expect(200);
    await api().post(url).set(manager).send({ disqualified: true, reason: 'Again' }).expect(409);
    expect((await api().get(PARTNER).set(p.auth)).body.data.rank.current.abbr).toBe('TSP');
    await api().post(url).set(manager).send({ disqualified: false, reason: 'Checked, genuine' }).expect(200);
    const ranks = await GrowthEvent.find({ partner: p.doc._id, kind: 'rank' }).sort({ createdAt: 1 });
    expect(ranks.map((e) => e.meta.rankKey)).toEqual(['sp', 'tsp', 'sp']);
    expect(await AuditLog.countDocuments({ action: { $in: ['job.disqualified', 'job.requalified'] } })).toBe(2);
  });

  it('existing partners start quietly; a later promotion notifies exactly once', async () => {
    const p = await partner({ years: 5 });
    await jobs(p.doc, 99);
    await Promise.all([syncPartner(p.doc._id), syncPartner(p.doc._id)]);
    expect(await Notification.countDocuments({ recipient: p.user._id })).toBe(0);
    expect(await GrowthEvent.countDocuments({ partner: p.doc._id, kind: 'loyalty' })).toBe(3);
    await jobs(p.doc, 1);
    await Promise.all([syncPartner(p.doc._id), syncPartner(p.doc._id), runGrowthSweep()]);
    const sent = await Notification.find({ recipient: p.user._id });
    expect(sent.filter((n) => n.title.includes('You are now SP'))).toHaveLength(1);
    await expect(GrowthEvent.updateOne({ partner: p.doc._id }, { title: 'changed' })).rejects.toThrow(/append-only/);
  });
});

describe('admin configuration and benefits', () => {
  it('gives every super admin full access, and nobody else any', async () => {
    const [boss, p] = [await admin(), await partner()];
    for (const path of ['config', 'options', 'benefits', 'claims', 'history', 'reports']) {
      await api().get(`${ADMIN}/${path}`).set(boss).expect(200);
      await api().get(`${ADMIN}/${path}`).set(p.auth).expect(403);
      for (const role of [ROLES.ASM, ROLES.BRAND_ADMIN, ROLES.CUSTOMER]) {
        // Even holding the old keys, other roles stay out.
        const token = signAccessToken({ sub: String(p.user._id), role, permissions: ['welfare:manage', 'welfare:review', 'welfare:finance'] });
        await api().get(`${ADMIN}/${path}`).set(bearer(token)).expect(403);
      }
      await api().get(`${ADMIN}/${path}`).expect(401);
    }
    await api().post(`${ADMIN}/benefits`).set(boss).send(benefitBody()).expect(201);
    await api().post(`${ADMIN}/benefits`).set(p.auth).send(benefitBody()).expect(403);
    await api().get(PARTNER).set(boss).expect(403);
  });

  it('saves ranks, keeps their keys when renamed, and refuses unsafe or stale changes', async () => {
    const manager = await admin();
    const c = (await api().get(`${ADMIN}/config`).set(manager).expect(200)).body.data;
    expect(c.ranks.map((r) => r.abbr)).toEqual(['TSP', 'SP', 'SSP', 'LSSP', 'MSP', 'ESP', 'NCP']);
    expect(c.milestones.map((m) => m.years)).toEqual([1, 3, 5, 10, 15, 20]);
    const body = { revision: c.revision, ranks: c.ranks, milestones: c.milestones, settings: c.settings };
    const put = (changes) => api().put(`${ADMIN}/config`).set(manager).send({ ...body, ...changes });
    expect((await put({ ranks: c.ranks.slice(1) }).expect(400)).body.error.message).toMatch(/start at 0 jobs/);
    await put({ ranks: c.ranks.map((r) => (r.abbr === 'SP' ? { ...r, minJobs: 1000 } : r)) }).expect(400);
    await activeBenefit(manager, { eligibility: { logic: 'AND', groups: [{ logic: 'AND', conditions: [{ type: 'min_rank', value: 'ssp' }] }] } });
    expect((await put({ ranks: c.ranks.filter((r) => r.key !== 'ssp') }).expect(409)).body.error.message).toMatch(/SSP is used by/);
    const saved = (await put({ ranks: c.ranks.map((r) => (r.abbr === 'SP' ? { ...r, name: 'Skilled Partner' } : r)) }).expect(200)).body.data;
    expect(saved.ranks[1]).toMatchObject({ key: 'sp', name: 'Skilled Partner' });
    await put({}).expect(409); // stale revision
  });

  it('activates only a previewed, funded version; any edit takes it off air', async () => {
    const manager = await admin();
    const p = await partner();
    await jobs(p.doc, 5);
    const visible = async () => (await api().get(PARTNER).set(p.auth).expect(200)).body.data.benefits.length;
    const b = (await api().post(`${ADMIN}/benefits`).set(manager).send(benefitBody({ budget: null })).expect(201)).body.data;
    const setStatus = (status, version) => api().post(`${ADMIN}/benefits/${b.id}/status`).set(manager).send({ status, version });
    expect((await setStatus('Active', 1).expect(400)).body.error.message).toMatch(/needs a budget/);
    await api().put(`${ADMIN}/benefits/${b.id}`).set(manager).send({ ...benefitBody({ name: b.name }), version: 1 }).expect(200);
    expect((await setStatus('Active', 2).expect(409)).body.error.message).toMatch(/Preview as Partner/);
    expect(await visible()).toBe(0);
    const preview = (await api().post(`${ADMIN}/benefits/${b.id}/preview`).set(manager).send(sample).expect(200)).body.data;
    expect(preview.results[0]).toMatchObject({ current: true, status: 'Available' });
    const notYet = (await api().post(`${ADMIN}/benefits/${b.id}/preview`).set(manager).send({ ...sample, jobs: 0, active: false }).expect(200)).body.data;
    expect(notYet.results[0].status).toBe('Not Eligible');
    await setStatus('Active', 2).expect(200);
    expect(await visible()).toBe(1);
    const edited = (await api().put(`${ADMIN}/benefits/${b.id}`).set(manager).send({ ...benefitBody({ name: b.name, amount: 1000 }), version: 2 }).expect(200)).body.data;
    expect(edited).toMatchObject({ status: 'Paused', version: 3 });
    expect(await visible()).toBe(0);
    await api().put(`${ADMIN}/benefits/${b.id}`).set(manager).send({ ...benefitBody(), version: 2 }).expect(409);
  });

  it('adds the client\'s example schemes once, only as drafts partners cannot see', async () => {
    const manager = await admin();
    const p = await partner({ years: 21 });
    expect((await api().post(`${ADMIN}/benefits/examples`).set(manager).expect(200)).body.data.added).toHaveLength(6);
    expect((await api().post(`${ADMIN}/benefits/examples`).set(manager).expect(200)).body.data.added).toHaveLength(0);
    expect(await PartnerBenefit.distinct('status')).toEqual(['Draft']);
    expect((await api().get(PARTNER).set(p.auth)).body.data.benefits).toEqual([]);
  });

  it('manual unlock, recognition (once per form) and an ended scheme', async () => {
    const manager = await admin();
    const [p, newcomer] = [await partner(), await partner()];
    await jobs(p.doc, 5);
    const b = await activeBenefit(manager, { autoUnlock: false });
    const mine = async () => (await api().get(PARTNER).set(p.auth)).body.data;
    expect((await mine()).benefits[0]).toMatchObject({ status: 'Eligible', canApply: false });
    const unlock = (who) => api().post(`${ADMIN}/benefits/${b.id}/unlock`).set(manager).send({ partner: who.doc.humanId });
    await unlock(newcomer).expect(409);
    await unlock(p).expect(200);
    expect((await mine()).benefits[0]).toMatchObject({ status: 'Available', canApply: true });

    const award = { partner: p.doc.humanId, kind: 'award', title: 'Partner of the Month', hallOfFame: true, requestId: randomUUID() };
    await api().post(`${ADMIN}/recognition`).set(manager).send(award).expect(201);
    await api().post(`${ADMIN}/recognition`).set(manager).send(award).expect(409);
    expect((await mine()).history.filter((h) => h.hallOfFame)).toHaveLength(1);

    await PartnerBenefit.updateOne({ _id: b.id }, { endDate: new Date(Date.now() - 1000) });
    await runGrowthSweep();
    expect((await PartnerBenefit.findById(b.id)).status).toBe('Expired');
    expect((await mine()).benefits).toEqual([]);
    expect((await mine()).history.some((h) => h.title.includes('unlocked'))).toBe(true);
  });
});

describe('claims', () => {
  it('lets one super admin set up, approve and record the payout by default', async () => {
    const boss = await admin();
    const p = await partner();
    await jobs(p.doc, 5);
    const b = await activeBenefit(boss);
    const { id } = (await apply(p, b.id, 1000).expect(201)).body.data;
    await toReview(boss, id);
    await act(boss, id, 'approve', { amount: 1000 }).expect(200);
    const paid = (await act(boss, id, 'fulfil', { method: 'UPI', reference: 'UTR9' }).expect(200)).body.data;
    expect(paid.status).toBe('Paid/Fulfilled');
    await act(boss, id, 'close').expect(200);
    expect(await AuditLog.countDocuments({ entityType: 'BenefitClaim', action: /^benefit_claim\.(approve|fulfil)$/ })).toBe(2);
  });

  it('runs the whole workflow under the frozen rules, with the optional two-person rule and a full trail', async () => {
    await getGrowthConfig();
    await GrowthConfig.updateOne({ singleton: 'partner-growth' }, { $set: { 'settings.separateFinanceApprover': true } });
    const [manager, reviewer, finance] = [await admin(), await admin(), await admin()];
    const p = await partner();
    await jobs(p.doc, 5);
    const b = await activeBenefit(manager);
    expect((await apply(p, b.id, 1500, null).expect(400)).body.error.message).toMatch(/Fuel bill/);
    await apply(p, b.id, 2500).expect(400);
    const claim = (await apply(p, b.id).expect(201)).body.data;
    expect(claim.humanId).toMatch(/^NCCB-\d{4}-\d{6}$/);
    expect(claim.status).toBe('Submitted');
    expect((await api().get(PARTNER).set(p.auth)).body.data.benefits[0]).toMatchObject({ status: 'Applied', canApply: false });

    // The scheme changes after the claim: the claim keeps what it was made under.
    await api().put(`${ADMIN}/benefits/${b.id}`).set(manager).send({ ...benefitBody({ name: 'Renamed', amount: 100, financeApproval: false, eligibility: { logic: 'AND', groups: [{ logic: 'AND', conditions: [{ type: 'min_jobs', value: 5000 }] }] } }), version: b.version }).expect(200);

    await act(reviewer, claim.id, 'approve').expect(409); // cannot skip the review
    const checked = (await act(reviewer, claim.id, 'check').expect(200)).body.data;
    expect(checked.eligibilityCheck.met).toBe(true);
    await act(reviewer, claim.id, 'request_info').expect(400);
    await act(reviewer, claim.id, 'request_info', { message: 'Please add the date on the bill' }).expect(200);
    await api().post(`${PARTNER}/claims/${claim.id}/respond`).set(p.auth).field('note', 'Added').attach('documents', PDF, { filename: 'bill2.pdf', contentType: 'application/pdf' }).expect(200);
    await act(reviewer, claim.id, 'approve', { amount: 1600 }).expect(400); // more than was claimed
    const approved = (await act(reviewer, claim.id, 'approve', { amount: 1200 }).expect(200)).body.data;
    expect(approved).toMatchObject({ status: 'Finance Processing', approvedAmount: 1200 });
    expect(approved.snapshot).toMatchObject({ amount: 2000, financeApproval: true });
    expect(await PartnerBenefit.findById(b.id)).toMatchObject({ reserved: 1200, spent: 0 });

    const payment = { method: 'UPI', reference: 'UTR123' };
    expect((await act(reviewer, claim.id, 'fulfil', payment).expect(403)).body.error.message).toMatch(/approved this claim/);
    await act(finance, claim.id, 'fulfil', { method: 'UPI' }).expect(400);
    const results = await Promise.all([act(finance, claim.id, 'fulfil', payment), act(finance, claim.id, 'fulfil', payment)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await PartnerBenefit.findById(b.id)).toMatchObject({ reserved: 0, spent: 1200 });
    await act(reviewer, claim.id, 'close').expect(200);

    const mine = (await api().get(`${PARTNER}/claims`).set(p.auth).expect(200)).body.data[0];
    expect(mine.timeline.map((t) => t.status)).toEqual(['Submitted', 'Eligibility Check', 'Information Required', 'Under Review', 'Finance Processing', 'Paid/Fulfilled', 'Closed']);
    expect(JSON.stringify(mine)).not.toMatch(/kyc-local|actorName/);
    expect(await AuditLog.countDocuments({ entityType: 'BenefitClaim', action: /^benefit_claim\.(check|request_info|approve|fulfil|close)$/ })).toBe(5);
    expect(await Notification.countDocuments({ recipient: p.user._id, title: 'Payment completed' })).toBe(1);
    const report = (await api().get(`${ADMIN}/reports`).set(manager).expect(200)).body.data;
    expect(report.totals).toMatchObject({ claims: 1, approved: 1, paidAmount: 1200, costPerPaidPartner: 1200 });
    expect(report.byRank[0]).toMatchObject({ abbr: 'TSP', partners: 1, paid: 1200 });
  });

  it('allows one claim per period however many times Apply is tapped; a rejected one can be retried', async () => {
    const [manager, reviewer] = [await admin(), await admin()];
    const p = await partner();
    await jobs(p.doc, 5);
    const b = await activeBenefit(manager);
    const results = await Promise.all([apply(p, b.id), apply(p, b.id), apply(p, b.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const claim = results.find((r) => r.status === 201).body.data;
    await act(reviewer, claim.id, 'reject').expect(400);
    await act(reviewer, claim.id, 'reject', { message: 'Bill is not readable' }).expect(200);
    expect((await api().get(PARTNER).set(p.auth)).body.data.benefits[0]).toMatchObject({ status: 'Rejected', canApply: true });
    await apply(p, b.id).expect(201);
  });

  it('never approves past the budget or the partner cap, and rejecting releases the money', async () => {
    const [manager, reviewer, finance] = [await admin(), await admin(), await admin()];
    const people = [await partner(), await partner()];
    for (const p of people) await jobs(p.doc, 5);
    const b = await activeBenefit(manager, { budget: 2500, perPartnerCap: 2500 });
    const ids = [];
    for (const p of people) {
      const { id } = (await apply(p, b.id, 2000).expect(201)).body.data;
      await toReview(reviewer, id);
      ids.push(id);
    }
    // Only one of the two Rs. 2,000 claims fits in Rs. 2,500, even approved together.
    const results = await Promise.all(ids.map((id) => act(reviewer, id, 'approve')));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await PartnerBenefit.findById(b.id)).reserved).toBe(2000);
    const [won, lost] = results[0].status === 200 ? ids : [...ids].reverse();
    await api().put(`${ADMIN}/benefits/${b.id}`).set(manager).send({ ...benefitBody({ budget: 1000 }), version: b.version }).expect(400);
    await act(finance, won, 'reject', { message: 'Bank details do not match' }).expect(200);
    expect((await PartnerBenefit.findById(b.id)).reserved).toBe(0);
    await act(reviewer, lost, 'approve').expect(200);

    const capped = await activeBenefit(manager, { perPartnerCap: 1500 });
    const { id } = (await apply(people[0], capped.id, 2000).expect(201)).body.data;
    await toReview(reviewer, id);
    expect((await act(reviewer, id, 'approve').expect(409)).body.error.message).toMatch(/limit/);
    await act(reviewer, id, 'approve', { amount: 1500 }).expect(200);
  });

  it('refuses ineligible partners, paused schemes, missing consent and fake files', async () => {
    const manager = await admin();
    const [p, newcomer] = [await partner(), await partner()];
    await jobs(p.doc, 5);
    const b = await activeBenefit(manager);
    await apply(newcomer, b.id).expect(409);
    await apply(p, b.id, 1500, Buffer.from('<script>not a pdf</script>')).expect(400);
    await apply(p, b.id, 1500, Buffer.concat([PDF, Buffer.alloc(6 * 1024 * 1024)])).expect((r) => expect([400, 413]).toContain(r.status));
    await api().post(`${PARTNER}/benefits/${b.id}/claims`).set(p.auth).field('acceptTerms', 'false').field('requestedAmount', '100')
      .attach('documents', PDF, { filename: 'b.pdf', contentType: 'application/pdf' }).expect(400);
    await api().post(`${ADMIN}/benefits/${b.id}/status`).set(manager).send({ status: 'Paused', version: b.version }).expect(200);
    await apply(p, b.id).expect(404);
    expect(await BenefitClaim.countDocuments()).toBe(0);
  });

  it('keeps documents private to the partner and the claims team, and logs each admin view', async () => {
    const [manager, reviewer] = [await admin(), await admin()];
    const [p, other] = [await partner(), await partner()];
    await jobs(p.doc, 5);
    const b = await activeBenefit(manager);
    const claim = (await apply(p, b.id).expect(201)).body.data;
    const path = `claims/${claim.id}/documents/${claim.documents[0].id}`;
    expect((await api().get(`${PARTNER}/${path}`).set(p.auth).expect(200)).body.data.contentType).toBe('application/pdf');
    await api().get(`${PARTNER}/${path}`).set(other.auth).expect(404);
    await api().post(`${PARTNER}/claims/${claim.id}/respond`).set(other.auth).field('note', 'hi').expect(404);
    await api().get(`${ADMIN}/${path}`).expect(401);
    const res = await api().get(`${ADMIN}/${path}`).set(reviewer).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(await AuditLog.countDocuments({ action: 'benefit_claim.document_viewed' })).toBe(1);
    expect(JSON.stringify((await api().get(`${ADMIN}/claims/${claim.id}`).set(reviewer)).body)).not.toContain('kyc-local');
    expect((await api().get(`${ADMIN}/claims?search=${claim.humanId}`).set(reviewer)).body.data).toMatchObject({ total: 1, counts: { Submitted: 1 } });
  });
});
