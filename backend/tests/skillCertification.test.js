import { beforeAll, afterAll, beforeEach, it, expect } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { registerAllModels } from '../src/config/registerModels.js';
import { ensureIndexes } from '../src/config/db.js';
import { testDbUri } from './helpers/testDb.js';
import { listenOnLoopback, closeServer } from './helpers/loopbackServer.js';
import { signAccessToken } from '../src/modules/auth/tokens.js';
import { User } from '../src/modules/auth/user.model.js';
import { ServiceProvider } from '../src/modules/service-provider/serviceProvider.model.js';
import { ServiceProviderSkill } from '../src/modules/service-provider/serviceProviderSkill.model.js';
import { SkillQuestion } from '../src/modules/service-provider/skillQuestion.model.js';
import { SkillAssessment } from '../src/modules/service-provider/skillAssessment.model.js';
import { GrowthEvent } from '../src/modules/partner-growth/growthEvent.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { awaitPendingDeliveries } from '../src/modules/notifications/notification.service.js';

// Client requirements V1.0: category -> MCQ test -> 85% -> super admin
// approval -> certificate; and the Academy video library.
let app, phone = 9467100000;
const partnerApi = '/api/v1/service-provider/certifications';
const adminApi = '/api/v1/super-admin/certifications';
beforeAll(async () => { await registerAllModels(); await mongoose.connect(testDbUri('skillCertification')); await ensureIndexes(); app = await listenOnLoopback(createApp()); });
afterAll(async () => { await awaitPendingDeliveries(); await closeServer(app); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
beforeEach(async () => { await awaitPendingDeliveries(); await Promise.all(Object.values(mongoose.models).map((m) => m.deleteMany({}))); });

async function account(role, name = 'Person') {
  const user = await User.create({ name, phone: String(++phone), email: `c${phone}@test.invalid`, role, passwordHash: 'test-only' });
  return { user, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, role })}` } };
}
async function partner(name = 'Ramesh Kumar', status = 'Active') {
  const a = await account('service_provider', name);
  return { ...a, provider: await ServiceProvider.create({ user: a.user._id, name, phone: a.user.phone, status, specs: ['AC'] }) };
}
const call = (method, path, who, body) => request(app)[method](path).set(who.auth).send(body);
const config = (over = {}) => ({ enabled: true, totalQuestions: 20, marksPerQuestion: 2, passPercent: 85, retakeAllowed: true, retakeAfterHours: 0, maxAttempts: 0, ...over });
const question = (i) => ({ text: `AC question ${i}?`, options: [`Wrong ${i}`, `Right ${i}`, `Other ${i}`], correctIndex: 1 });

async function setup(over = {}, bank = 20) {
  const admin = await account('super_admin', 'Admin');
  const skill = (await call('post', '/api/v1/cms/skills', admin, { name: 'Air Conditioner', code: 'AC', group: 'Cooling' }).expect(201)).body.data;
  for (let i = 0; i < bank; i += 1) await call('post', `${adminApi}/categories/${skill.id}/questions`, admin, question(i)).expect(201);
  await call('put', `${adminApi}/categories/${skill.id}/assessment`, admin, config(over)).expect(200);
  return { admin, skill };
}
const start = async (p, skill) => (await call('post', `${partnerApi}/categories/${skill.id}/start`, p).expect(200)).body.data;
/** Answers the first `correct` questions correctly and the rest wrongly. */
const submit = async (p, attempt, correct) => (await call('post', `${partnerApi}/attempts/${attempt.id}/submit`, p, { answers: attempt.questions.map((_, i) => (i < correct ? 1 : 0)) }).expect(200)).body.data;
const category = async (p) => (await call('get', partnerApi, p).expect(200)).body.data.categories[0];

it('passes at exactly 85%, needs super admin approval, then issues one certificate and adds it to the partner record', async () => {
  const { admin, skill } = await setup();
  const p = await partner();
  expect(await category(p)).toMatchObject({ name: 'Air Conditioner', totalQuestions: 20, passPercent: 85, neededToPass: 17, status: 'Not started', canStart: true });

  const attempt = await start(p, skill);
  expect(attempt.questions).toHaveLength(20);
  expect(new Set(attempt.questions.map((q) => q.text)).size).toBe(20);
  expect(JSON.stringify(attempt)).not.toContain('correctIndex');

  const result = await submit(p, attempt, 17);
  expect(result).toMatchObject({ status: 'Pending Approval', correctCount: 17, percentage: 85, score: 34, totalMarks: 40, certificate: null });
  expect((await ServiceProvider.findById(p.provider._id)).certifications).toHaveLength(0);
  expect(await Notification.exists({ recipient: admin.user._id, title: 'Certificate approval waiting' })).toBeTruthy();
  await call('post', `${partnerApi}/categories/${skill.id}/start`, p).expect(409); // waiting for approval

  const list = (await call('get', `${adminApi}/results?status=Pending Approval`, admin).expect(200)).body.data;
  expect(list.items[0]).toMatchObject({ provider: { name: 'Ramesh Kumar', code: p.provider.humanId }, skillName: 'Air Conditioner', score: 34, percentage: 85, result: 'Pass', status: 'Pending Approval' });
  expect(list.items[0].submittedAt).toBeTruthy();
  expect(JSON.stringify(list)).not.toContain('correctIndex');

  // Two admins approving together still issue one certificate.
  const both = await Promise.all([1, 2].map(() => call('post', `${adminApi}/results/${attempt.id}/approve`, admin)));
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  const saved = await ServiceProvider.findById(p.provider._id);
  expect(saved.certifications).toHaveLength(1);
  expect(saved.certifications[0]).toMatchObject({ issuer: 'Nigam Care Company', status: 'Verified' });
  expect(saved.certifications[0].certificateId).toMatch(/^NCC-CERT-\d{4}-\d{6}$/);
  expect(saved.specs).toEqual(['AC']); // job matching is unchanged

  const mine = (await call('get', partnerApi, p).expect(200)).body.data;
  expect(mine.attempts[0].certificate).toMatchObject({ id: saved.certifications[0].certificateId, partnerName: 'Ramesh Kumar', partnerCode: p.provider.humanId, skill: 'Air Conditioner', percentage: 85, score: 34, totalMarks: 40 });
  expect(mine.attempts[0].certificate.issuedAt).toBeTruthy();
  expect(mine.categories[0]).toMatchObject({ status: 'Approved', canStart: false });
  await call('post', `${partnerApi}/categories/${skill.id}/start`, p).expect(409);
  expect(await GrowthEvent.countDocuments({ partner: p.provider._id, kind: 'certification' })).toBe(1);
  expect(await Notification.exists({ recipient: p.user._id, title: 'Your certificate is ready' })).toBeTruthy();

  // Later changes to the partner or category do not alter an issued certificate.
  await ServiceProvider.updateOne({ _id: p.provider._id }, { $set: { name: 'New Name' } });
  await call('put', `/api/v1/cms/skills/${skill.id}`, admin, { name: 'Split AC', isActive: false }).expect(200);
  const kept = (await call('get', `${partnerApi}/attempts/${attempt.id}`, p).expect(200)).body.data.certificate;
  expect(kept).toMatchObject({ partnerName: 'Ramesh Kumar', skill: 'Air Conditioner' });
});

it('fails just below 85%, never sends a failed result for approval, and hides the answers', async () => {
  const { admin, skill } = await setup();
  const p = await partner();
  const attempt = await start(p, skill);
  expect(await submit(p, attempt, 16)).toMatchObject({ status: 'Failed', percentage: 80 });
  expect((await call('get', `${adminApi}/results?status=Pending Approval`, admin).expect(200)).body.data.total).toBe(0);
  expect((await call('get', `${adminApi}/results`, admin).expect(200)).body.data.items[0]).toMatchObject({ result: 'Fail', status: 'Failed' });
  await call('post', `${adminApi}/results/${attempt.id}/approve`, admin).expect(409);
  await call('post', `${adminApi}/results/${attempt.id}/reject`, admin, { reason: 'Not needed' }).expect(409);
  // Sending better answers later does not change the result.
  expect(await submit(p, attempt, 20)).toMatchObject({ status: 'Failed', percentage: 80 });
  expect((await call('get', `${partnerApi}/attempts/${attempt.id}`, p).expect(200)).body.data.questions).toBeUndefined();
});

it('does not round a score up to the pass mark', async () => {
  // 2 of 3 is 66.66%, which must not pass a 67% mark.
  const { skill } = await setup({ totalQuestions: 3, passPercent: 67 }, 3);
  const p = await partner();
  expect(await category(p)).toMatchObject({ neededToPass: 3 });
  expect(await submit(p, await start(p, skill), 2)).toMatchObject({ status: 'Failed', percentage: 66.66 });
});

it('gives the same test on restart and on two taps, and keeps it when the admin edits the bank', async () => {
  const { admin, skill } = await setup({ totalQuestions: 5 }, 20);
  const p = await partner();
  const [a, b] = await Promise.all([start(p, skill), start(p, skill)]);
  expect(a.id).toBe(b.id);
  expect(await SkillAssessment.countDocuments()).toBe(1);

  const bank = (await call('get', `${adminApi}/categories/${skill.id}/questions`, admin).expect(200)).body.data;
  for (const q of bank) await call('patch', `${adminApi}/questions/${q.id}`, admin, { isArchived: true }).expect(200);
  await call('put', `${adminApi}/categories/${skill.id}/assessment`, admin, config({ totalQuestions: 1, passPercent: 100 })).expect(400); // no active questions
  await call('put', `${adminApi}/categories/${skill.id}/assessment`, admin, config({ enabled: false, passPercent: 100 })).expect(200);

  expect((await start(p, skill)).questions).toEqual(a.questions);
  expect(await category(p)).toMatchObject({ status: 'In Progress', attemptId: a.id }); // can still be finished
  expect(await submit(p, a, 5)).toMatchObject({ status: 'Pending Approval', passPercent: 85 });
  const other = await partner('Other Partner');
  expect((await call('get', partnerApi, other).expect(200)).body.data.categories).toEqual([]);
  await call('post', `${partnerApi}/categories/${skill.id}/start`, other).expect(404);
});

it('applies the retake rules: wait time, number of attempts and no retakes', async () => {
  const { admin, skill } = await setup({ totalQuestions: 2, retakeAfterHours: 24, maxAttempts: 2 }, 2);
  const p = await partner();
  await submit(p, await start(p, skill), 0);
  const waiting = await category(p);
  expect(waiting).toMatchObject({ status: 'Failed', canStart: false, attemptsLeft: 1 });
  expect(new Date(waiting.retakeAt).getTime()).toBeGreaterThan(Date.now() + 23 * 3600e3);
  await call('post', `${partnerApi}/categories/${skill.id}/start`, p).expect(409);

  await SkillAssessment.updateMany({}, { $set: { submittedAt: new Date(Date.now() - 25 * 3600e3) } });
  await submit(p, await start(p, skill), 0);
  await SkillAssessment.updateMany({}, { $set: { submittedAt: new Date(Date.now() - 25 * 3600e3) } });
  expect(await category(p)).toMatchObject({ canStart: false, attemptsLeft: 0 });
  expect((await call('post', `${partnerApi}/categories/${skill.id}/start`, p).expect(409)).body.error.message).toMatch(/used all attempts/);

  await call('put', `${adminApi}/categories/${skill.id}/assessment`, admin, config({ totalQuestions: 2, retakeAllowed: false })).expect(200);
  expect((await call('post', `${partnerApi}/categories/${skill.id}/start`, p).expect(409)).body.error.message).toMatch(/not allowed/);
});

it('needs a reason to reject; a rejected partner gets no certificate and can try again under the retake rules', async () => {
  const { admin, skill } = await setup({ totalQuestions: 2 }, 2);
  const p = await partner();
  const attempt = await start(p, skill);
  await submit(p, attempt, 2);
  await call('post', `${adminApi}/results/${attempt.id}/reject`, admin, {}).expect(400);
  const rejected = (await call('post', `${adminApi}/results/${attempt.id}/reject`, admin, { reason: 'Name does not match your ID' }).expect(200)).body.data;
  expect(rejected).toMatchObject({ status: 'Rejected', result: 'Pass', rejectionReason: 'Name does not match your ID' });
  await call('post', `${adminApi}/results/${attempt.id}/approve`, admin).expect(409);
  expect((await ServiceProvider.findById(p.provider._id)).certifications).toHaveLength(0);
  expect((await call('get', partnerApi, p).expect(200)).body.data.attempts[0]).toMatchObject({ status: 'Rejected', rejectionReason: 'Name does not match your ID', certificate: null });
  const again = await start(p, skill);
  expect(again.id).not.toBe(attempt.id);
});

it('checks the saved answers again before issuing a certificate', async () => {
  const { admin, skill } = await setup({ totalQuestions: 2 }, 2);
  const p = await partner();
  const attempt = await start(p, skill);
  await submit(p, attempt, 0);
  // A result changed to "passed" outside the app still cannot be certified.
  await SkillAssessment.updateOne({ _id: attempt.id }, { $set: { status: 'Pending Approval', percentage: 100, score: 4 } });
  await call('post', `${adminApi}/results/${attempt.id}/approve`, admin).expect(409);
  expect((await ServiceProvider.findById(p.provider._id)).certifications).toHaveLength(0);
});

it('keeps tests, answers and admin actions private', async () => {
  const { admin, skill } = await setup({ totalQuestions: 2 }, 2);
  const p = await partner();
  const other = await partner('Other Partner');
  const attempt = await start(p, skill);
  await call('get', `${partnerApi}/attempts/${attempt.id}`, other).expect(404);
  await call('post', `${partnerApi}/attempts/${attempt.id}/submit`, other, { answers: [1, 1] }).expect(404);
  await call('post', `${partnerApi}/attempts/${attempt.id}/submit`, p, { answers: [1] }).expect(400); // one unanswered
  await call('post', `${partnerApi}/attempts/${attempt.id}/submit`, p, { answers: [1, 5] }).expect(400); // no such option
  await call('post', `${partnerApi}/attempts/${attempt.id}/submit`, p, { answers: [1, 1], score: 100 }).expect(400); // the app cannot send a score

  for (const path of ['/categories', '/results', `/categories/${skill.id}/questions`]) {
    await request(app).get(adminApi + path).expect(401);
    await call('get', adminApi + path, p).expect(403);
  }
  await call('post', `${adminApi}/results/${attempt.id}/approve`, p).expect(403);
  await call('get', partnerApi, await account('customer')).expect(403);
  expect(JSON.stringify((await request(app).get('/api/v1/cms/skills').expect(200)).body)).not.toMatch(/AC question|correctIndex|Right/);

  const inactive = await partner('Inactive Partner', 'Inactive');
  await call('post', `${partnerApi}/categories/${skill.id}/start`, inactive).expect(403);
  await call('get', `${adminApi}/results?search=${encodeURIComponent('(')}`, admin).expect(200); // search text is not a pattern
});

it('checks questions, needs enough of them to open a test, and protects categories in use', async () => {
  const admin = await account('super_admin', 'Admin');
  const skill = (await call('post', '/api/v1/cms/skills', admin, { name: 'TV', code: 'TV' }).expect(201)).body.data;
  const spare = (await call('post', '/api/v1/cms/skills', admin, { name: 'Geyser', code: 'GEYSER' }).expect(201)).body.data;
  expect((await call('get', `${adminApi}/categories`, admin).expect(200)).body.data.categories[0].assessment).toMatchObject({ enabled: false, passPercent: 85 });
  const add = (body, status) => call('post', `${adminApi}/categories/${skill.id}/questions`, admin, body).expect(status);
  await add({ text: 'Which one?', options: ['A', 'B'], correctIndex: 2 }, 400);
  await add({ text: 'Which one?', options: ['A', 'a'], correctIndex: 0 }, 400);
  await add({ text: 'Which one?', options: ['A'], correctIndex: 0 }, 400);
  const q = (await add({ text: 'Which one?', options: ['A', 'B'], correctIndex: 0 }, 201)).body.data;
  expect((await call('put', `${adminApi}/questions/${q.id}`, admin, { text: 'Which is right?', options: ['A', 'B', 'C'], correctIndex: 2 }).expect(200)).body.data).toMatchObject({ text: 'Which is right?', correctIndex: 2 });
  await call('put', `${adminApi}/categories/${skill.id}/assessment`, admin, config({ totalQuestions: 2 })).expect(400);
  await call('put', `${adminApi}/categories/${skill.id}/assessment`, admin, config({ totalQuestions: 1 })).expect(200);
  // Archiving its only question takes the test off the partner's list.
  const p = await partner();
  expect(await category(p)).toMatchObject({ name: 'TV' });
  await call('patch', `${adminApi}/questions/${q.id}`, admin, { isArchived: true }).expect(200);
  expect(await category(p)).toBeUndefined();
  await call('post', `${partnerApi}/categories/${skill.id}/start`, p).expect(409);

  await call('put', `/api/v1/cms/skills/${spare.id}`, admin, { code: 'TV' }).expect(409);
  await call('delete', `/api/v1/cms/skills/${skill.id}`, admin).expect(409);
  await call('delete', `/api/v1/cms/skills/${spare.id}`, admin).expect(200);
  expect(await ServiceProviderSkill.countDocuments()).toBe(1);
  expect(await SkillQuestion.countDocuments()).toBe(1);
});

it('Academy: saves every video detail and shows partners only published videos', async () => {
  const admin = await account('super_admin', 'Admin');
  const video = (await call('post', '/api/v1/cms/videos', admin, {
    title: 'AC gas charging', description: 'Step by step', category: 'AC Repair', language: 'English', tags: ['gas', 'r32'],
    url: 'https://www.youtube.com/watch?v=abcdefghijk', thumbnailUrl: '/uploads/thumb.webp', isActive: false,
  }).expect(201)).body.data;
  expect(video).toMatchObject({ description: 'Step by step', language: 'English', tags: ['gas', 'r32'], thumbnailUrl: '/uploads/thumb.webp', isActive: false, isArchived: false });
  const visible = async () => (await request(app).get('/api/v1/cms/videos').expect(200)).body.data.length;
  const edit = (body, status = 200) => call('put', `/api/v1/cms/videos/${video.id}`, admin, body).expect(status);
  expect(await visible()).toBe(0);
  await edit({ isActive: true, title: 'AC gas charging guide' });
  expect(await visible()).toBe(1);
  expect((await edit({ isArchived: true })).body.data).toMatchObject({ isActive: false, isArchived: true });
  expect(await visible()).toBe(0);
  await edit({ isActive: true }, 409);
  await edit({ isArchived: false });
  expect(await visible()).toBe(0); // restored as unpublished
  await edit({ isActive: true });
  expect(await visible()).toBe(1);
  await edit({ language: 'French' }, 400);
  await call('post', '/api/v1/cms/videos', admin, { title: 'Bad link', url: 'javascript:alert(1)' }).expect(400);
  await call('post', '/api/v1/cms/videos', await partner(), { title: 'Mine', url: 'https://example.com/a.mp4' }).expect(403);
});
