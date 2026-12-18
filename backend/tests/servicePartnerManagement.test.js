import { describe, it, expect, beforeAll, beforeEach, afterAll } from '@jest/globals';
import request from 'supertest';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { createApp } from '../src/app.js';
import { registerAllModels } from '../src/config/registerModels.js';
import { ensureIndexes } from '../src/config/db.js';
import { User } from '../src/modules/auth/user.model.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { Permission } from '../src/modules/auth/permission.model.js';
import { City } from '../src/modules/super-admin/city.model.js';
import { Category } from '../src/modules/catalog/category.model.js';
import { ServiceProvider } from '../src/modules/service-provider/serviceProvider.model.js';
import { ProviderOnboarding } from '../src/modules/provider-onboarding/onboarding.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { AuditLog } from '../src/modules/super-admin/auditLog.model.js';
import { awaitPendingDeliveries } from '../src/modules/notifications/notification.service.js';
import { eligibilityFor } from '../src/modules/provider-onboarding/eligibility.service.js';
import { sweepExpiredLicences, migrateApplications, runEkycReminders } from '../src/modules/provider-onboarding/partnerApplication.service.js';
import { removePrivateKyc } from '../src/modules/provider-onboarding/kycStorage.js';
import { readOtpCode } from './helpers/otp.js';
import { testDbUri } from './helpers/testDb.js';
import { listenOnLoopback, closeServer } from './helpers/loopbackServer.js';
import { startApplicant, completeApplicant, partnerApi, adminApi, verifyAll, receiveKit, upload, PNG } from './helpers/partnerApplication.js';

let server, seq = 0;
async function login(role, identifier) {
  const res = await request(server).post('/api/v1/auth/login').send({ role, identifier, password: 'password123' }).expect(200);
  if (role === 'service_provider') return res.body.data;
  return (await request(server).post('/api/v1/auth/otp/verify').send({ role, identifier, code: readOtpCode(identifier) }).expect(200)).body.data;
}
async function clearDocs() {
  for (const app of await ProviderOnboarding.find()) for (const doc of Object.values(app.toObject().documents || {})) for (const f of doc?.files || []) if (f.ref?.startsWith('kyc-')) await removePrivateKyc(f.ref);
}
beforeAll(async () => { await registerAllModels(); await mongoose.connect(testDbUri('servicePartners')); await ensureIndexes(); server = await listenOnLoopback(createApp()); }, 60000);
beforeEach(async () => { await awaitPendingDeliveries(); await clearDocs(); await Promise.all(Object.values(mongoose.models).map(m => m.deleteMany({}))); });
afterAll(async () => { await awaitPendingDeliveries(); await clearDocs(); await closeServer(server); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

async function world({ withAsm = true } = {}) {
  const categories = await Category.create(['AC', 'Washing Machine'].map(key => ({ key, name: key })));
  const city = await City.create({ name: 'Indore', state: 'Madhya Pradesh', status: 'Active' });
  const quietCity = await City.create({ name: 'Bhopal', state: 'Madhya Pradesh', status: 'Active' });
  const otherCity = await City.create({ name: 'Ujjain', state: 'Madhya Pradesh', status: 'Active' });
  const adminEmail = `sp-admin-${seq++}@test.local`;
  await User.create({ role: 'super_admin', name: 'NCC Admin', email: adminEmail, passwordHash: await hashPassword('password123'), status: 'Active' });
  const admin = await login('super_admin', adminEmail);
  await Permission.create([{ key: 'techs:view' }, { key: 'techs:manage' }]);
  const asms = {};
  if (withAsm) for (const [key, area] of [['asm', city], ['otherAsm', otherCity]]) {
    const email = `sp-asm-${seq++}@test.local`;
    await request(server).post('/api/v1/super-admin/asms').set('Authorization', `Bearer ${admin.accessToken}`).send({ name: `${area.name} Manager`, email, password: 'password123', city: String(area._id), permissions: ['techs:view', 'techs:manage'] }).expect(201);
    asms[key] = await login('asm', email);
  }
  return { categories, city, quietCity, otherCity, admin, ...asms };
}
async function applicant(w, opts = {}) {
  const session = await startApplicant(server, { city: opts.city || w.city, categories: w.categories, ...opts });
  const data = await completeApplicant(server, session, { city: opts.city || w.city, categories: w.categories, ...opts });
  return { session, id: data.provider.id, data };
}

describe('short registration and E-KYC', () => {
  it('joins with only a mobile number and OTP, and signs the same partner in again by OTP', async () => {
    await world();
    const phone = '9712345699', join = '/api/v1/service-provider/register/mobile';
    expect((await request(server).post(`${join}/otp`).send({ phone }).expect(200)).body.data.existing).toBe(false);
    await request(server).post(`${join}/verify`).send({ phone, code: '000000' }).expect(400);
    const first = (await request(server).post(`${join}/verify`).send({ phone, code: readOtpCode(phone) }).expect(200)).body.data;
    expect(first).toMatchObject({ existing: false });
    expect(first.accessToken).toBeTruthy();

    // Straight into E-KYC: a placeholder name NCC can recognise, the mobile already verified, nothing else.
    const own = (await partnerApi(server, first.accessToken)('get', '').expect(200)).body.data;
    expect(own.provider).toMatchObject({ name: 'New partner 5699', cityId: null });
    expect(own.application).toMatchObject({ state: 'DRAFT', step: 1 });
    expect(own.application.profile.mobileVerifiedAt).toBeTruthy();
    expect(own.missing.map(m => m.label)).toEqual(expect.arrayContaining(['Date of birth (you must be 18 or older)', 'Gender', 'Operating city', 'Live selfie']));
    expect(own.missing.map(m => m.label)).not.toContain("Father's name");
    expect(own.missing.find(m => m.label === 'Live selfie').step).toBe(3);
    // There is no usable password: a guess is refused normally, not with a server error.
    await request(server).post('/api/v1/auth/login').send({ role: 'service_provider', identifier: phone, password: 'password123' }).expect(401);

    // Step 1 as in the reference: father's name optional.
    const api = partnerApi(server, first.accessToken);
    await api('patch', '/steps/1', { name: 'Sunil Verma', fatherName: '', dob: '1994-02-02', gender: 'Male' }).expect(200);

    // The same number again signs in instead of registering twice.
    expect((await request(server).post(`${join}/otp`).send({ phone }).expect(200)).body.data.existing).toBe(true);
    const again = (await request(server).post(`${join}/verify`).send({ phone, code: readOtpCode(phone) }).expect(200)).body.data;
    expect(again).toMatchObject({ existing: true });
    expect((await partnerApi(server, again.accessToken)('get', '').expect(200)).body.data.provider.name).toBe('Sunil Verma');
    expect(await User.countDocuments({ role: 'service_provider', phone })).toBe(1);
  });

  it('verifies personal details and address automatically from the documents that prove them', async () => {
    const w = await world({ withAsm: false });
    const { id, data } = await applicant(w);
    const call = adminApi(server, w.admin.accessToken);
    const verify = (key, details = {}, extra = {}) => call('post', `/${id}/documents/${key}`, { action: 'verify', authenticity: 'Genuine', ...extra, details, source: { selfie: 'Compared with ID photo', aadhaar: 'UIDAI Secure QR (scanned with the official Aadhaar QR Scanner app)', pan: 'Income Tax e-filing PAN verification', addressProof: 'Original seen in person' }[key] }).expect(200).then(r => r.body.data);
    const status = p => [p.application.checks.personal.status, p.application.checks.address.status];
    const name = data.provider.name;

    // A PAN accepted despite a different name does not prove the personal details.
    await verify('selfie');
    let p = await verify('pan', { holderName: 'Someone Else', dob: '1992-04-10' }, { remarks: 'Married name, checked by phone' });
    expect(status(p)).toEqual(['Pending', 'Pending']);
    // Selfie + Aadhaar with matching name and date of birth do.
    p = await verify('aadhaar', { holderName: name, dob: '1992-04-10' });
    expect(p.application.checks.personal).toMatchObject({ status: 'Verified', auto: true });
    expect(p.checks.find(c => c.key === 'personal').done).toBe(true);
    p = await verify('addressProof');
    expect(status(p)).toEqual(['Verified', 'Verified']);
    expect(p.application.events.filter(e => e.action === 'check.auto').map(e => e.message)).toEqual(['Personal details verified automatically', 'Address verified automatically']);

    // When a proving document fails, the automatic tick is withdrawn.
    p = (await call('post', `/${id}/documents/aadhaar`, { action: 'reupload', partnerMessage: 'Blurred photo' }).expect(200)).body.data;
    expect(status(p)).toEqual(['Pending', 'Verified']);
    // An officer's own decision is never overridden.
    p = (await call('post', `/${id}/checks/address`, { action: 'reject', note: 'Address is a shop, not a home' }).expect(200)).body.data;
    p = (await call('post', `/${id}/documents/addressProof`, { action: 'reupload', partnerMessage: 'Upload a home address proof' }).expect(200)).body.data;
    expect(p.application.checks.address.status).toBe('Rejected');
  });

  it('registers with basic details only, opens the app and leaves E-KYC pending', async () => {
    const w = await world();
    const phone = '9712345601';
    await request(server).post('/api/v1/service-provider/register/otp').send({ channel: 'mobile', value: phone }).expect(200);
    await request(server).post('/api/v1/service-provider/register/otp/verify').send({ channel: 'mobile', value: phone, code: '000000' }).expect(400);
    const body = { name: 'Ravi Kumar', dob: '1990-01-01', gender: 'Male', phone, cityId: String(w.city._id), district: 'Indore', pincode: '452001', categories: [String(w.categories[0]._id)], password: 'password123' };
    await request(server).post('/api/v1/service-provider/register/start').send({ ...body, phoneProof: '123.abc0000000' }).expect(400);
    const forged = await request(server).post('/api/v1/service-provider/register/start').send({ ...body, categories: [], phoneProof: 'x'.repeat(20) }).expect(400);
    expect(forged.body.error.message).toMatch(/Verify your mobile number/);
    await request(server).post('/api/v1/service-provider/register').send({}).expect(410);

    const session = await startApplicant(server, { city: w.city, categories: w.categories });
    expect(session.user.providerAccess.eligible).toBe(false);
    const call = partnerApi(server, session.accessToken);
    const mine = (await call('get', '').expect(200)).body.data;
    expect(mine.application).toMatchObject({ state: 'DRAFT', step: 1, stateLabel: 'E-KYC pending' });
    expect(mine.application.applicationId).toMatch(/^NCC-APP-\d{4}-\d{6}$/);
    expect(mine.application.requestedCategories).toHaveLength(2);
    expect(mine.application.profile.currentAddress).toMatchObject({ city: 'Indore', district: 'Indore District', pincode: '452001' });
    expect(mine.application.documents.selfie.status).toBe('Not Submitted');
    expect(mine.ekyc.status).toBe('Not started');
    expect(mine.progress.map(p => [p.key, p.done])).toEqual([['registered', true], ['ekyc', false], ['kit', false], ['verification', false], ['active', false]]);
    // Profile, skill tests and the Academy are open; work is locked.
    for (const path of ['/academy/courses', '/certifications']) expect((await request(server).get(`/api/v1/service-provider${path}`).set('Authorization', `Bearer ${session.accessToken}`)).status).not.toBe(409);
    await request(server).get('/api/v1/service-provider/earnings/summary').set('Authorization', `Bearer ${session.accessToken}`).expect(409);
    await call('post', '/submit').expect(400);
    const app = await ProviderOnboarding.findOne({ serviceProvider: mine.provider.id });
    expect(app.ekyc.requestCount).toBe(1);
    expect(await Notification.countDocuments({ recipient: session.user.id, title: 'Complete your E-KYC' })).toBe(1);
    const summary = (await adminApi(server, w.admin.accessToken)('get', '/summary').expect(200)).body.data;
    expect(summary).toMatchObject({ pending: 0, incomplete: 1, active: 0 });
    await request(server).post('/api/v1/service-provider/register/otp').send({ channel: 'mobile', value: session.phone }).expect(409);
  });

  it('lets an onboarding executive follow up and complete E-KYC for the partner, but not verify or approve', async () => {
    const w = await world();
    const admin = adminApi(server, w.admin.accessToken);
    await request(server).post('/api/v1/super-admin/onboarding-executives').set('Authorization', `Bearer ${w.admin.accessToken}`).send({ name: 'Priya Onboarding', email: 'priya.exec@test.local', password: 'password123' }).expect(201);
    await request(server).post('/api/v1/super-admin/onboarding-executives').set('Authorization', `Bearer ${w.asm.accessToken}`).send({ name: 'X', email: 'x@test.local', password: 'password123' }).expect(403);
    const exec = await login('onboarding_executive', 'priya.exec@test.local');
    const helper = adminApi(server, exec.accessToken);
    const session = await startApplicant(server, { city: w.city, categories: w.categories, name: 'Gopal Das' });
    const id = (await partnerApi(server, session.accessToken)('get', '').expect(200)).body.data.provider.id;

    const assignees = (await helper('get', '/ekyc/assignees').expect(200)).body.data;
    const me = assignees.find(a => a.role === 'onboarding_executive');
    expect(me.label).toBe('Priya Onboarding · Onboarding Executive');
    await admin('post', `/${id}/ekyc/assign`, { userId: me.id }).expect(200);
    expect((await helper('get', '?status=incomplete&assignee=me').expect(200)).body.data.map(r => r.id)).toEqual([id]);
    expect((await helper('get', '/summary').expect(200)).body.data.assignedToMe).toBe(1);
    const next = new Date(Date.now() + 864e5).toISOString();
    let profile = (await helper('post', `/${id}/ekyc/follow-ups`, { outcome: 'Call back later', note: 'At a job site', nextAt: next }).expect(200)).body.data;
    expect(profile.ekyc).toMatchObject({ assignedName: 'Priya Onboarding', status: 'Not started' });
    expect(profile.ekyc.followUps[0]).toMatchObject({ outcome: 'Call back later', byName: 'Priya Onboarding' });
    await helper('post', `/${id}/ekyc/follow-ups`, { outcome: 'Something else' }).expect(400);
    await helper('post', `/${id}/ekyc/request`, {}).expect(200);
    expect((await ProviderOnboarding.findOne({ serviceProvider: id })).ekyc.requestCount).toBe(2);

    // Assisted E-KYC: the executive fills the steps and uploads for the partner.
    const base = `/api/v1/super-admin/service-partners/${id}/ekyc`, auth = ['Authorization', `Bearer ${exec.accessToken}`];
    // A damaged or renamed file is the uploader's problem: a clear 400, not a server error.
    const fake = await request(server).post(`${base}/documents/selfie`).set(...auth).attach('photo', Buffer.from('not really a picture'), { filename: 's.png', contentType: 'image/png' }).expect(400);
    expect(fake.body.error.message).toMatch(/damaged or is not a real picture/);
    await request(server).post(`${base}/documents/selfie`).set(...auth).attach('photo', PNG, { filename: 's.png', contentType: 'image/png' }).expect(200);
    await request(server).patch(`${base}/steps/2`).set(...auth).send({ currentAddress: { house: '4', street: 'Palasia', village: '', district: 'Indore', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001', landmark: '' }, sameAsCurrent: true, cityId: String(w.city._id), addressProofType: 'Water bill' }).expect(200);
    expect((await helper('get', `/${id}`).expect(200)).body.data.ekyc.status).toBe('In progress');
    const app = await ProviderOnboarding.findOne({ serviceProvider: id });
    expect(app.events.filter(e => e.action === 'ekyc.assisted').map(e => e.message)).toEqual(['Live selfie uploaded by Priya Onboarding on the partner\'s behalf', "Step 2 saved by Priya Onboarding on the partner's behalf"]);
    expect(app.documents.selfie.history[0].byRole).toBe('onboarding_executive');
    // Everything else stays with officers.
    await helper('post', `/${id}/documents/selfie`, { action: 'verify', source: 'Compared with ID photo', authenticity: 'Genuine' }).expect(403);
    await helper('post', `/${id}/decision`, { action: 'reject', reason: 'Not allowed' }).expect(403);
    await request(server).get('/api/v1/super-admin/service-partners/export').set(...auth).expect(403);
    await request(server).get('/api/v1/super-admin/service-providers').set(...auth).expect(403);
    await request(server).patch(`/api/v1/super-admin/onboarding-executives/${me.id}`).set('Authorization', `Bearer ${w.admin.accessToken}`).send({ status: 'Suspended' }).expect(200);
    expect((await request(server).get('/api/v1/super-admin/onboarding-executives').set('Authorization', `Bearer ${w.admin.accessToken}`).expect(200)).body.data[0]).toMatchObject({ status: 'Suspended', openPartners: 1 });
  });

  it('reminds on day 3 and day 7, then flags the partner for a call', async () => {
    const w = await world();
    const session = await startApplicant(server, { city: w.city, categories: w.categories });
    const id = (await partnerApi(server, session.accessToken)('get', '').expect(200)).body.data.provider.id;
    const day = 864e5, t0 = Date.now();
    expect((await runEkycReminders(new Date(t0 + day))).sent).toBe(0);
    await ProviderOnboarding.updateOne({ serviceProvider: id }, { 'ekyc.lastRequestAt': new Date(t0) });
    expect(await runEkycReminders(new Date(t0 + 3 * day))).toEqual({ sent: 1, flagged: 0 });
    expect((await runEkycReminders(new Date(t0 + 6 * day))).sent).toBe(0);
    expect(await runEkycReminders(new Date(t0 + 7 * day))).toEqual({ sent: 1, flagged: 1 });
    expect((await runEkycReminders(new Date(t0 + 30 * day))).sent).toBe(0);
    const app = await ProviderOnboarding.findOne({ serviceProvider: id });
    expect(app.ekyc).toMatchObject({ requestCount: 3, needsCall: true });
    const due = (await adminApi(server, w.admin.accessToken)('get', '?followUp=due').expect(200)).body.data;
    expect(due.map(r => [r.id, r.needsCall, r.ekycRequests])).toEqual([[id, true, 3]]);
    expect((await adminApi(server, w.admin.accessToken)('get', '/summary').expect(200)).body.data.followUpsDue).toBe(1);
  });

  it('also reminds partners who started registering before E-KYC existed', async () => {
    const w = await world();
    const session = await startApplicant(server, { city: w.city, categories: w.categories });
    const id = (await partnerApi(server, session.accessToken)('get', '').expect(200)).body.data.provider.id;
    await ProviderOnboarding.collection.updateOne({ serviceProvider: new mongoose.Types.ObjectId(id) }, { $unset: { ekyc: '' } });
    const day = 864e5, t0 = Date.now();
    expect(await runEkycReminders(new Date(t0))).toEqual({ sent: 1, flagged: 0 });
    expect((await runEkycReminders(new Date(t0 + day))).sent).toBe(0);
    expect(await runEkycReminders(new Date(t0 + 3 * day))).toEqual({ sent: 1, flagged: 0 });
    expect(await runEkycReminders(new Date(t0 + 7 * day))).toEqual({ sent: 1, flagged: 1 });
    expect((await ProviderOnboarding.findOne({ serviceProvider: id })).ekyc).toMatchObject({ requestCount: 3, needsCall: true });
  });

  it('rejects an applicant under 18 and a duplicate PAN', async () => {
    const w = await world();
    await startApplicant(server, { city: w.city, categories: w.categories, dob: '2012-01-01', expect: 400 });
    const first = await applicant(w, { pan: 'AAAAA1111A' });
    expect(first.data.application.state).toBe('ASM_REVIEW');
    const second = await startApplicant(server, { city: w.city, categories: w.categories });
    await partnerApi(server, second.accessToken)('patch', '/steps/3', { aadhaarLast4: '1111', panNumber: 'AAAAA1111A', fieldRole: false }).expect(409);
  });

  it('locks the application once submitted and puts it in the area manager pending list', async () => {
    const w = await world();
    const a = await applicant(w);
    await partnerApi(server, a.session.accessToken)('patch', '/steps/5', { consents: { agreement: true, terms: true, privacy: true, declaration: true } }).expect(409);
    const list = (await adminApi(server, w.asm.accessToken)('get', '?status=pending').expect(200)).body;
    expect(list.data.map(r => r.id)).toEqual([a.id]);
    expect(list.data[0]).toMatchObject({ partnerStatus: 'Pending', partnerId: null, asm: { name: 'Indore Manager' }, kycStatus: 'Pending' });
    expect((await adminApi(server, w.otherAsm.accessToken)('get', '').expect(200)).body.data).toHaveLength(0);
    await adminApi(server, w.otherAsm.accessToken)('get', `/${a.id}`).expect(404);
    // No area manager in Bhopal: the application waits in the Super Admin queue.
    const b = await applicant(w, { city: w.quietCity });
    const row = (await adminApi(server, w.admin.accessToken)('get', `?search=${b.data.application.applicationId}`).expect(200)).body.data[0];
    expect(row.asm).toBeNull();
    expect((await adminApi(server, w.admin.accessToken)('get', `/${b.id}`).expect(200)).body.data.asm).toBeNull();
  });
});

describe('verification and approval', () => {
  it('never treats an Aadhaar photo as verified and blocks approval until every check is done', async () => {
    const w = await world();
    const a = await applicant(w);
    const officer = adminApi(server, w.asm.accessToken), admin = adminApi(server, w.admin.accessToken);
    await officer('post', `/${a.id}/documents/aadhaar`, { action: 'verify', source: 'Photo of the card looks fine', authenticity: 'Genuine', details: { holderName: 'Ravi Kumar' } }).expect(400);
    await officer('post', `/${a.id}/documents/aadhaar`, { action: 'verify', source: 'UIDAI Secure QR (scanned with the official Aadhaar QR Scanner app)', authenticity: 'Not checked', details: { holderName: 'Ravi Kumar' } }).expect(400);
    const mismatch = await officer('post', `/${a.id}/documents/pan`, { action: 'verify', source: 'Income Tax e-filing PAN verification', authenticity: 'Genuine', details: { holderName: 'Someone Else' } }).expect(400);
    expect(mismatch.body.error.message).toMatch(/does not match/);
    const blocked = await admin('post', `/${a.id}/decision`, { action: 'approve', reason: 'Looks good' }).expect(409);
    expect(blocked.body.error.message).toMatch(/Aadhaar/);
    await officer('post', `/${a.id}/decision`, { action: 'recommend', reason: 'All good' }).expect(409);

    await receiveKit(a.id);
    const profile = await verifyAll(server, w.asm.accessToken, a.id, { approveCategories: [String(w.categories[0]._id)] });
    expect(profile.checks.every(c => c.done)).toBe(true);
    expect(profile.application.documents.pan).toMatchObject({ status: 'Verified', nameMatch: 'Match', dobMatch: 'Match', verifiedByName: 'Indore Manager' });
    expect(profile.application.profile.bank.accountMasked).toBe('XXXXXX9012');
    expect(JSON.stringify(profile)).not.toMatch(/123456789012|accountEncrypted|accountHash|kyc-local/);

    await officer('post', `/${a.id}/decision`, { action: 'approve', reason: 'ASM cannot approve' }).expect(403);
    await officer('post', `/${a.id}/decision`, { action: 'recommend', reason: 'Verified in person' }).expect(200);
    await admin('post', `/${a.id}/decision`, { action: 'approve', reason: 'Approved', approvedCategories: [String(w.categories[1]._id)] }).expect(400);
    const approved = (await admin('post', `/${a.id}/decision`, { action: 'approve', reason: 'Welcome aboard' }).expect(200)).body.data;
    expect(approved.account).toMatchObject({ partnerStatus: 'Active', status: 'Active', availability: 'Offline' });
    expect(approved.account.partnerId).toMatch(/^PROV-/);
    const provider = await ServiceProvider.findById(a.id).select('+payoutMethods.accountNo');
    expect(provider.specs).toEqual(['AC']);
    expect(provider.payoutMethods[0]).toMatchObject({ type: 'bank', accountNo: '123456789012', detail: 'XXXXXX9012', isPrimary: true });
    // The kit came before approval, so approval opens jobs at once.
    expect((await eligibilityFor(a.id)).eligible).toBe(true);
    const audit = await AuditLog.find({ entityType: 'ProviderOnboarding' }).lean();
    expect(audit.some(e => e.toStatus === 'APPROVED')).toBe(true);
    expect(audit.filter(e => /document verify/.test(e.action)).length).toBeGreaterThanOrEqual(5);
  });

  it('asks for a new copy, lets the applicant correct and resubmit, and keeps rejected applications on record', async () => {
    const w = await world();
    const a = await applicant(w), officer = adminApi(server, w.asm.accessToken), partner = partnerApi(server, a.session.accessToken);
    await officer('post', `/${a.id}/documents/bankProof`, { action: 'reupload', partnerMessage: 'The cheque is blurred. Upload a clearer photo.' }).expect(200);
    let profile = (await officer('get', `/${a.id}`).expect(200)).body.data;
    await officer('post', `/${a.id}/decision`, { revision: profile.application.revision, action: 'request_correction', reason: 'Please upload a clear bank proof' }).expect(200);
    await officer('post', `/${a.id}/decision`, { revision: profile.application.revision, action: 'reject', reason: 'stale' }).expect(409);
    let mine = (await partner('get', '').expect(200)).body.data;
    expect(mine.application).toMatchObject({ state: 'CHANGES_REQUESTED', stateLabel: 'Correction required' });
    expect(mine.application.documents.bankProof).toMatchObject({ status: 'Re-upload Required', partnerMessage: 'The cheque is blurred. Upload a clearer photo.' });
    expect(mine.application.documents.bankProof.remarks).toBeUndefined();
    await partner('post', '/submit').expect(400);
    await upload(server, a.session.accessToken, 'bankProof', ['front']).expect(200);
    await partner('post', '/submit').expect(200);
    mine = (await partner('get', '').expect(200)).body.data;
    expect(mine.application.state).toBe('ASM_REVIEW');
    expect(mine.application.events.map(e => e.action)).toContain('application.resubmitted');

    await adminApi(server, w.admin.accessToken)('post', `/${a.id}/decision`, { action: 'reject', reason: 'References could not be confirmed' }).expect(200);
    const rejected = (await adminApi(server, w.admin.accessToken)('get', '?status=rejected').expect(200)).body.data;
    expect(rejected.map(r => r.id)).toEqual([a.id]);
    expect(rejected[0].remarks).toBe('References could not be confirmed');
    expect((await eligibilityFor(a.id)).eligible).toBe(false);
  });

  it('marks a licence as not needed only with a reason, and asks for a renewed licence when it expires', async () => {
    const w = await world();
    const bench = await applicant(w, { fieldRole: false });
    expect(bench.data.application.documents.drivingLicence.required).toBe(false);
    await adminApi(server, w.asm.accessToken)('post', `/${bench.id}/documents/drivingLicence`, { action: 'not_applicable' }).expect(400);
    await adminApi(server, w.asm.accessToken)('post', `/${bench.id}/documents/selfie`, { action: 'not_applicable', remarks: 'x' }).expect(400);

    const rider = await applicant(w);
    await receiveKit(rider.id);
    await verifyAll(server, w.admin.accessToken, rider.id);
    await adminApi(server, w.admin.accessToken)('post', `/${rider.id}/decision`, { action: 'approve', reason: 'Approved' }).expect(200);
    await ProviderOnboarding.updateOne({ serviceProvider: rider.id }, { 'documents.drivingLicence.details.expiryDate': new Date(Date.now() - 86400000) });
    expect((await sweepExpiredLicences()).expired).toBe(1);
    const mine = (await partnerApi(server, rider.session.accessToken)('get', '').expect(200)).body.data;
    expect(mine.application.documents.drivingLicence.status).toBe('Re-upload Required');
    await upload(server, rider.session.accessToken, 'drivingLicence', ['front', 'back']).expect(200);
    await upload(server, rider.session.accessToken, 'pan', ['front']).expect(409);
  });
});

describe('service categories', () => {
  const ids = list => list.map(c => String(c._id || c.id));
  const decision = (c, approved = true, reason = 'Practical test passed') => ({ category: String(c._id), approved, reason });

  it('lets NCC add a listed category before activation, and only a listed one', async () => {
    const w = await world(), [ac, washer] = w.categories;
    const tv = await Category.create({ key: 'TV', name: 'Television' }), old = await Category.create({ key: 'Old', name: 'Old', isActive: false });
    const session = await startApplicant(server, { city: w.city, categories: [ac] });
    const id = (await completeApplicant(server, session, { city: w.city, categories: [ac] })).provider.id;
    const officer = adminApi(server, w.asm.accessToken), admin = adminApi(server, w.admin.accessToken);
    await receiveKit(id);
    await verifyAll(server, w.asm.accessToken, id);

    // The partner's own choice must still be decided; unlisted or repeated ones are refused.
    for (const bad of [[decision(washer)], [decision(ac), decision(old)], [decision(ac), decision(washer), decision(washer)]]) await officer('post', `/${id}/skills`, { categoryDecisions: bad }).expect(400);
    const reviewed = (await officer('post', `/${id}/skills`, { categoryDecisions: [decision(ac), decision(washer, true, 'Added by NCC'), decision(tv, false, 'Not needed')] }).expect(200)).body.data;
    expect(reviewed.application.requestedCategories.map(c => c.name)).toEqual(['AC']);
    expect(reviewed.application.approvedCategories.map(c => c.name)).toEqual(['AC', 'Washing Machine']);
    expect(reviewed.application.categoryDecisions).toMatchObject([{ name: 'AC', added: false }, { name: 'Washing Machine', approved: true, added: true }]);
    expect(reviewed.application.events.at(-1).message).toBe('Skills reviewed: 1 of 1 requested categories approved. Added by NCC: Washing Machine');
    // The change for active partners is not a way around approval.
    await admin('post', `/${id}/categories`, { categories: ids([ac, washer]) }).expect(409);

    await officer('post', `/${id}/decision`, { action: 'recommend', reason: 'Verified' }).expect(200);
    await admin('post', `/${id}/decision`, { action: 'approve', reason: 'Welcome' }).expect(200);
    expect((await ServiceProvider.findById(id)).specs).toEqual(['AC', 'Washing Machine']);
    expect((await eligibilityFor(id, { category: 'Washing Machine' })).eligible).toBe(true);
  });

  it('lets a Super Admin add and remove categories of an active partner, and offers follow at once', async () => {
    const w = await world(), [ac, washer] = w.categories;
    const old = await Category.create({ key: 'Old', name: 'Old', isActive: false });
    const a = await applicant(w), officer = adminApi(server, w.asm.accessToken), admin = adminApi(server, w.admin.accessToken);
    await receiveKit(a.id); await verifyAll(server, w.asm.accessToken, a.id, { approveCategories: ids([ac]) });
    let data = (await admin('post', `/${a.id}/decision`, { action: 'approve', reason: 'Welcome' }).expect(200)).body.data;
    expect(data.account.categories.map(c => c.name)).toEqual(['AC']);
    expect((await eligibilityFor(a.id, { category: 'Washing Machine' })).eligible).toBe(false);
    const inCategory = async c => (await admin('get', `?category=${c._id}`).expect(200)).body.meta.total;
    expect(await inCategory(washer)).toBe(0);

    const change = (call, body) => call('post', `/${a.id}/categories`, body);
    await change(officer, { categories: ids([ac, washer]) }).expect(403);
    await change(admin, { categories: [] }).expect(400);
    await change(admin, { categories: ids([ac]) }).expect(400);
    await change(admin, { categories: ids([ac, old]) }).expect(400);
    await change(admin, { categories: ids([ac, washer]), revision: 0 }).expect(409);
    data = (await change(admin, { categories: ids([ac, washer]), revision: data.application.revision, note: 'Training done' }).expect(200)).body.data;
    expect(data.account.categories.map(c => c.name)).toEqual(['AC', 'Washing Machine']);
    expect(data.application.events.at(-1)).toMatchObject({ action: 'categories.changed', message: 'Added: Washing Machine (Training done)', actorName: 'NCC Admin' });
    expect(await ServiceProvider.findById(a.id)).toMatchObject({ jobEligible: true, status: 'Active' });
    expect((await eligibilityFor(a.id, { category: 'Washing Machine' })).eligible).toBe(true);
    expect(await inCategory(washer)).toBe(1);

    await change(admin, { categories: ids([washer]) }).expect(200);
    expect((await ServiceProvider.findById(a.id)).specs).toEqual(['Washing Machine']);
    expect((await eligibilityFor(a.id, { category: 'AC' })).eligible).toBe(false);
    expect((await eligibilityFor(a.id, { category: 'Washing Machine' })).eligible).toBe(true);
    expect(await inCategory(ac)).toBe(0);
    await awaitPendingDeliveries();
    const told = await Notification.find({ recipient: a.session.user.id, title: { $in: ['You can now get more jobs', 'Your service categories have changed'] } }).sort({ createdAt: 1 });
    expect(told.map(n => n.message)).toEqual(['NCC added Washing Machine. You get jobs in: AC, Washing Machine.', 'NCC removed AC. You get jobs in: Washing Machine.']);
    expect(await AuditLog.countDocuments({ action: /^Service categories changed for/ })).toBe(2);
    // A category that later leaves the catalogue can stay, but cannot be newly given.
    await Category.updateOne({ _id: washer._id }, { isActive: false });
    await change(admin, { categories: ids([washer, ac]) }).expect(200);
  });

  it('works for partners from before applications, keeping skills that match no category', async () => {
    const w = await world({ withAsm: false }), [ac, washer] = w.categories;
    const user = await User.create({ role: 'service_provider', name: 'Old Partner', phone: '9800000077', passwordHash: 'x', status: 'Active' });
    const sp = await ServiceProvider.create({ user: user._id, name: 'Old Partner', phone: '9800000077', city: w.city._id, serviceCityName: 'Indore', specs: ['AC Repair', 'Chimney work'], status: 'Active', onboardingPolicyVersion: 0, legacyExemption: { recordedAt: new Date(), reason: 'Existing' } });
    const admin = adminApi(server, w.admin.accessToken);
    expect((await admin('get', `/${sp.id}`).expect(200)).body.data.account).toMatchObject({ categories: [{ name: 'AC' }], otherSkills: ['Chimney work'] });
    await admin('post', `/${sp.id}/categories`, { categories: ids([ac, washer]) }).expect(200);
    expect((await ServiceProvider.findById(sp.id)).specs).toEqual(['AC', 'Washing Machine', 'Chimney work']);
    for (const category of ['AC', 'Washing Machine']) expect((await eligibilityFor(sp.id, { category })).eligible).toBe(true);
  });
});

describe('list and export', () => {
  it('filters, exports only matching records with the 21 columns, hides sensitive data and logs the export', async () => {
    const w = await world();
    const a = await applicant(w, { name: 'Ravi Kumar' });
    await applicant(w, { city: w.quietCity, name: 'Suresh Patel' });
    const admin = adminApi(server, w.admin.accessToken);
    const filtered = (await admin('get', `?city=Indore&status=pending&category=${w.categories[0]._id}`).expect(200)).body;
    expect(filtered.data.map(r => r.name)).toEqual(['Ravi Kumar']);
    expect(filtered.meta.total).toBe(1);
    expect((await admin('get', '?pincode=452001&district=Bhopal').expect(200)).body.data.map(r => r.name)).toEqual(['Suresh Patel']);

    const csv = await request(server).get('/api/v1/super-admin/service-partners/export?format=csv&city=Indore&status=pending').set('Authorization', `Bearer ${w.admin.accessToken}`).expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    const lines = csv.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0].split(',')).toHaveLength(21);
    expect(lines[0]).toBe('Partner ID,Application ID,Full Name,Mobile Number,Email Address,City,District,State,PIN Code,Service Categories,Assigned ASM,Registration Date,KYC Status,Aadhaar Verification Status,PAN Verification Status,Driving Licence Status,Skill Verification Status,Bank Verification Status,Partner Status,Approval Date,Remarks');
    expect(lines[1]).toContain('Ravi Kumar');
    expect(csv.text).not.toMatch(/4321|123456789012|password|kyc-/);

    const xlsx = await request(server).get('/api/v1/super-admin/service-partners/export?format=xlsx').set('Authorization', `Bearer ${w.admin.accessToken}`).buffer(true).parse((res, cb) => { const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
    const book = new ExcelJS.Workbook(); await book.xlsx.load(xlsx.body);
    expect(book.getWorksheet('Service Partners').rowCount).toBe(3);
    const logs = await AuditLog.find({ entityType: 'ServicePartnerExport' }).lean();
    expect(logs.map(l => l.meta.format).sort()).toEqual(['csv', 'xlsx']);
    expect(logs.find(l => l.meta.format === 'csv').meta).toMatchObject({ count: 1, filters: { city: 'Indore', status: 'pending' } });

    // An area manager exports only their own area.
    const asmCsv = await request(server).get('/api/v1/super-admin/service-partners/export?format=csv').set('Authorization', `Bearer ${w.asm.accessToken}`).expect(200);
    expect(asmCsv.text).toContain('Ravi Kumar');
    expect(asmCsv.text).not.toContain('Suresh Patel');
    await request(server).get('/api/v1/super-admin/service-partners/export').expect(401);
    expect(a.id).toBeTruthy();
  });

  it('gives older applications an Application ID and carries their Aadhaar copies over without calling them verified', async () => {
    const w = await world({ withAsm: false });
    const user = await User.create({ role: 'service_provider', name: 'Old Applicant', phone: '9800000001', passwordHash: await hashPassword('password123'), status: 'Active' });
    const provider = await ServiceProvider.create({ user: user._id, name: 'Old Applicant', phone: '9800000001', city: w.city._id, serviceCityName: 'Indore', onboardingPolicyVersion: 1, status: 'Pending', verification: { aadharFrontUrl: '/uploads/front.png', aadharBackUrl: '/uploads/back.png' } });
    await ProviderOnboarding.create({ serviceProvider: provider._id, state: 'ASM_REVIEW', requestedCategories: [w.categories[0]._id] });
    expect((await migrateApplications()).updated).toBe(1);
    expect((await migrateApplications()).updated).toBe(0);
    const app = await ProviderOnboarding.findOne({ serviceProvider: provider._id });
    expect(app.applicationId).toMatch(/^NCC-APP-/);
    expect(app.documents.aadhaar.status).toBe('Submitted');
    const profile = (await adminApi(server, w.admin.accessToken)('get', `/${provider.id}`).expect(200)).body.data;
    expect(profile.missing.length).toBeGreaterThan(5);
    expect(profile.checks.find(c => c.key === 'mobile').done).toBe(false);
  });
});
