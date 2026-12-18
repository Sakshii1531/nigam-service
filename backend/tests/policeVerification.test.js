// Police verification every 2 months: due dates, upload, NCC's check, the
// follow-up lists and the automatic reminders.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from '@jest/globals';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { registerAllModels } from '../src/config/registerModels.js';
import { ensureIndexes } from '../src/config/db.js';
import { User } from '../src/modules/auth/user.model.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { signAccessToken } from '../src/modules/auth/tokens.js';
import { Permission } from '../src/modules/auth/permission.model.js';
import { City } from '../src/modules/super-admin/city.model.js';
import { ServiceProvider } from '../src/modules/service-provider/serviceProvider.model.js';
import { ProviderOnboarding } from '../src/modules/provider-onboarding/onboarding.model.js';
import { PoliceVerification } from '../src/modules/provider-onboarding/policeVerification.model.js';
import { runPoliceReminders } from '../src/modules/provider-onboarding/policeVerification.service.js';
import { policeView } from '../src/modules/provider-onboarding/policeVerification.js';
import { removePrivateKyc } from '../src/modules/provider-onboarding/kycStorage.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { awaitPendingDeliveries } from '../src/modules/notifications/notification.service.js';
import { readOtpCode } from './helpers/otp.js';
import { testDbUri } from './helpers/testDb.js';
import { listenOnLoopback, closeServer } from './helpers/loopbackServer.js';

const DAY = 864e5, ago = n => new Date(Date.now() - n * DAY);
const PDF = Buffer.from('%PDF-1.4\n%police\n');
let server, seq = 0;
const clearFiles = async () => { for (const row of await PoliceVerification.find()) await removePrivateKyc(row.file.ref); };
beforeAll(async () => { await registerAllModels(); await mongoose.connect(testDbUri('policeVerification')); await ensureIndexes(); server = await listenOnLoopback(createApp()); }, 60000);
beforeEach(async () => { await awaitPendingDeliveries(); await clearFiles(); await Promise.all(Object.values(mongoose.models).map(m => m.deleteMany({}))); });
afterAll(async () => { await awaitPendingDeliveries(); await clearFiles(); await closeServer(server); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

async function staff(role, email) {
  await request(server).post('/api/v1/auth/login').send({ role, identifier: email, password: 'password123' }).expect(200);
  return (await request(server).post('/api/v1/auth/otp/verify').send({ role, identifier: email, code: readOtpCode(email) }).expect(200)).body.data.accessToken;
}
async function world() {
  const [city, other] = await City.create([{ name: 'Indore', state: 'Madhya Pradesh', status: 'Active' }, { name: 'Ujjain', state: 'Madhya Pradesh', status: 'Active' }]);
  const email = `police-admin-${seq++}@test.local`;
  await User.create({ role: 'super_admin', name: 'NCC Admin', email, passwordHash: await hashPassword('password123'), status: 'Active' });
  const admin = await staff('super_admin', email);
  await Permission.create([{ key: 'techs:view' }, { key: 'techs:manage' }]);
  const asm = async (area, permissions) => {
    const mail = `police-asm-${seq++}@test.local`;
    await request(server).post('/api/v1/super-admin/asms').set('Authorization', `Bearer ${admin}`).send({ name: `${area.name} Manager`, email: mail, password: 'password123', city: String(area._id), permissions }).expect(201);
    return staff('asm', mail);
  };
  return { city, other, admin, asm };
}
async function partner(w, { joined = 10, name = 'Ravi Kumar', status = 'Active', city = w.city, state = 'APPROVED', ...extra } = {}) {
  const phone = `98${String(10000000 + seq++)}`;
  const user = await User.create({ role: 'service_provider', name, phone, passwordHash: 'x', status: 'Active' });
  const sp = await ServiceProvider.create({ user: user._id, name, phone, city: city._id, serviceCityName: city.name, status, joinedAt: ago(joined), onboardingPolicyVersion: state ? 1 : 0, ...extra });
  if (state) await ProviderOnboarding.create({ serviceProvider: sp._id, state, applicationId: `APP-${phone}` });
  return { id: sp.id, user: user.id, token: signAccessToken({ sub: user.id, role: 'service_provider' }) };
}
const own = (p, method = 'get', path = '') => request(server)[method](`/api/v1/service-provider/application/police${path}`).set('Authorization', `Bearer ${p.token}`);
const send = (p, file = PDF, type = 'application/pdf') => own(p, 'post').attach('file', file, { filename: 'police.pdf', contentType: type });
const admin = (token, method, path, body) => request(server)[method](`/api/v1/super-admin/service-partners${path}`).set('Authorization', `Bearer ${token}`).send(body);
const names = res => res.body.data.map(r => r.name);
const notes = async user => { await awaitPendingDeliveries(); return (await Notification.find({ recipient: user }).sort({ createdAt: 1 })).map(n => n.title); };

describe('police verification', () => {
  it('is due 2 months after joining, then 2 months after the last accepted upload', async () => {
    const at = (joined, police) => policeView({ joinedAt: ago(joined), policeVerification: police });
    expect(at(10).status).toBe('Not due yet');
    expect(at(51).status).toBe('Due soon');
    expect(at(61).status).toBe('Overdue');
    expect(at(400, { status: 'Verified', validFrom: ago(5) })).toMatchObject({ status: 'Up to date', daysLeft: 55 });
    expect(at(400, { status: 'Verified', validFrom: ago(61) }).status).toBe('Overdue');
    expect(at(400, { status: 'Submitted' })).toMatchObject({ status: 'Waiting for check', canUpload: false });
    expect(at(10, { status: 'Rejected', message: 'Blurred' })).toMatchObject({ status: 'Upload again', message: 'Blurred' });
  });

  it('lets an active partner upload, and NCC accept it or ask for a new copy', async () => {
    const w = await world(), p = await partner(w, { joined: 70 });
    expect((await own(p).expect(200)).body.data).toMatchObject({ applies: true, status: 'Overdue', canUpload: true, history: [] });
    await own(p, 'post').expect(400);
    await send(p, Buffer.from('not a pdf')).expect(400);
    const first = (await send(p).expect(201)).body.data;
    expect(first).toMatchObject({ status: 'Waiting for check', canUpload: false });
    expect(JSON.stringify(first)).not.toContain('kyc-');
    await send(p).expect(409);
    expect((await own(p, 'get', `/${first.history[0].id}`).expect(200)).body.data.url).toContain('data:application/pdf');

    let profile = (await admin(w.admin, 'get', `/${p.id}`).expect(200)).body.data;
    expect(profile.police).toMatchObject({ applies: true, status: 'Waiting for check' });
    const doc = `/${p.id}/police/${profile.police.history[0].id}`;
    expect((await admin(w.admin, 'get', doc).expect(200)).body.data.contentType).toBe('application/pdf');
    await admin(w.admin, 'post', doc, { action: 'reupload' }).expect(400);
    await admin(w.admin, 'post', doc, { action: 'reupload', message: 'The photo is blurred' }).expect(200);
    await admin(w.admin, 'post', doc, { action: 'accept' }).expect(409);
    // Asking again does not move the due date, and is not followed by an automatic reminder as well.
    expect((await own(p).expect(200)).body.data).toMatchObject({ status: 'Overdue', message: 'The photo is blurred', canUpload: true });
    expect((await runPoliceReminders()).sent).toBe(0);

    const second = (await send(p).expect(201)).body.data;
    // NCC checks it 4 days later: the 2 months still count from the upload.
    await PoliceVerification.updateOne({ _id: second.history[0].id }, { uploadedAt: ago(4) });
    profile = (await admin(w.admin, 'post', `/${p.id}/police/${second.history[0].id}`, { action: 'accept' }).expect(200)).body.data;
    expect(profile.police).toMatchObject({ status: 'Up to date', daysLeft: 56, remindersSent: 0 });
    expect(profile.police.history).toHaveLength(2);
    expect(await notes(p.user)).toEqual(['Please upload your police verification again', 'Police verification accepted']);
    const told = await Notification.find({ title: 'Police verification uploaded' });
    expect(told).toHaveLength(2);
    expect(told[0].cta.route).toBe(`/super-admin/service-partners/${p.id}?tab=police`);
  });

  it('accepts only one of two uploads sent at the same moment', async () => {
    const w = await world(), p = await partner(w);
    const codes = (await Promise.all([send(p), send(p)])).map(r => r.status).sort();
    expect(codes).toEqual([201, 409]);
    expect(await PoliceVerification.countDocuments()).toBe(1);
  });

  it('is not asked of applicants or suspended partners', async () => {
    const w = await world();
    const applicant = await partner(w, { status: 'Pending', state: 'ASM_REVIEW', joined: 90 });
    const suspended = await partner(w, { status: 'Inactive', joined: 90 });
    expect((await own(applicant).expect(200)).body.data).toEqual({ applies: false, history: [] });
    await send(applicant).expect(409);
    expect((await admin(w.admin, 'get', '?police=overdue').expect(200)).body.data).toEqual([]);
    expect((await admin(w.admin, 'post', '/police/remind', { ids: [applicant.id, suspended.id] }).expect(200)).body.data).toEqual({ sent: 0, skipped: 2 });
    expect((await runPoliceReminders()).sent).toBe(0);
  });

  it('lists who is overdue (longest first), waiting for a check or due soon, with counts, reminders and an export', async () => {
    const w = await world();
    const late = await partner(w, { name: 'Late Partner', joined: 65 });
    await partner(w, { name: 'Older Partner', joined: 200, state: null, legacyExemption: { recordedAt: new Date(), reason: 'Existing' } });
    await partner(w, { name: 'Soon Partner', joined: 55 });
    await partner(w, { name: 'New Partner', joined: 5 });
    await partner(w, { name: 'Good Partner', joined: 300, policeVerification: { status: 'Verified', validFrom: ago(3) } });
    await send(await partner(w, { name: 'Waiting Partner', joined: 100 })).expect(201);

    expect(names(await admin(w.admin, 'get', '?police=overdue').expect(200))).toEqual(['Older Partner', 'Late Partner']);
    expect(names(await admin(w.admin, 'get', '?police=check').expect(200))).toEqual(['Waiting Partner']);
    expect(names(await admin(w.admin, 'get', '?police=soon').expect(200))).toEqual(['Soon Partner']);
    expect((await admin(w.admin, 'get', '?police=all').expect(200)).body.meta.total).toBe(6);
    expect((await admin(w.admin, 'get', '/summary').expect(200)).body.data.police).toEqual({ overdue: 2, check: 1, soon: 1 });

    expect((await admin(w.admin, 'post', '/police/remind', { ids: [late.id, late.id] }).expect(200)).body.data).toEqual({ sent: 1, skipped: 0 });
    const row = (await admin(w.admin, 'get', '?police=overdue').expect(200)).body.data[1];
    expect(row.police).toMatchObject({ status: 'Overdue', remindersSent: 1, lastReminderBy: 'NCC Admin' });
    const note = await Notification.findOne({ recipient: late.user });
    expect(note).toMatchObject({ title: 'Upload your police verification document', cta: { label: 'Upload document', route: '/service-provider/verification' } });

    const csv = (await admin(w.admin, 'get', '/export?format=csv&police=overdue').expect(200)).text.replace(/^﻿/, '').trim().split('\r\n');
    expect(csv).toHaveLength(3);
    expect(csv[0]).toMatch(/Remarks,Police Verification,Police Verification Due,Last Police Upload,Reminders Sent$/);
    expect(csv[1]).toContain('Overdue');
  });

  it('keeps an area manager to their own area and their permissions', async () => {
    const w = await world();
    const mine = await partner(w, { name: 'Indore Partner', joined: 90 }), other = await partner(w, { name: 'Ujjain Partner', joined: 90, city: w.other });
    const manager = await w.asm(w.city, ['techs:view', 'techs:manage']), viewer = await w.asm(w.other, ['techs:view']);
    expect(names(await admin(manager, 'get', '?police=overdue').expect(200))).toEqual(['Indore Partner']);
    expect((await admin(manager, 'post', '/police/remind', { ids: [mine.id, other.id] }).expect(200)).body.data).toEqual({ sent: 1, skipped: 1 });
    const theirs = (await send(other).expect(201)).body.data.history[0].id;
    await admin(manager, 'get', `/${other.id}/police/${theirs}`).expect(404);
    await admin(manager, 'post', `/${other.id}/police/${theirs}`, { action: 'accept' }).expect(404);
    await admin(viewer, 'get', `/${other.id}/police/${theirs}`).expect(200);
    await admin(viewer, 'post', `/${other.id}/police/${theirs}`, { action: 'accept' }).expect(403);
    await admin(viewer, 'post', '/police/remind', { ids: [other.id] }).expect(403);
    // One partner can never open another's document.
    await own(mine, 'get', `/${theirs}`).expect(404);
  });

  it('reminds 10 days before, on the due date and a week after, once each, then starts again after a new copy', async () => {
    const w = await world(), p = await partner(w, { joined: 0 });
    const joined = (await ServiceProvider.findById(p.id)).joinedAt.getTime(), on = n => new Date(joined + n * DAY);
    const run = async n => (await runPoliceReminders(on(n))).sent;
    expect([await run(49), await run(50), await run(51), await run(60), await run(62), await run(67), await run(120)]).toEqual([0, 1, 0, 1, 0, 1, 0]);
    expect(await notes(p.user)).toEqual(['Upload your police verification document', 'Your police verification is overdue', 'Your police verification is overdue']);
    // Several server processes run this together: one message only.
    const q = await partner(w, { joined: 300 });
    expect((await Promise.all([runPoliceReminders(), runPoliceReminders(), runPoliceReminders()])).reduce((s, r) => s + r.sent, 0)).toBe(1);
    expect(await notes(q.user)).toHaveLength(1);
    const doc = (await send(q).expect(201)).body.data.history[0].id;
    expect((await runPoliceReminders(new Date(Date.now() + 100 * DAY))).sent).toBe(0);
    await admin(w.admin, 'post', `/${q.id}/police/${doc}`, { action: 'accept' }).expect(200);
    expect((await runPoliceReminders(new Date(Date.now() + 51 * DAY))).sent).toBe(1);
  });
});
