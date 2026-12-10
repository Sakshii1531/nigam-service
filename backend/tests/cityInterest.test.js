// "Coming soon to your city": partners and customers outside NCC's cities leave
// their interest, Super Admins see it, and everyone is told when the city starts.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from '@jest/globals';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { registerAllModels } from '../src/config/registerModels.js';
import { ensureIndexes } from '../src/config/db.js';
import { User } from '../src/modules/auth/user.model.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { issueSession } from '../src/modules/auth/auth.service.js';
import { City } from '../src/modules/super-admin/city.model.js';
import { Category } from '../src/modules/catalog/category.model.js';
import { ProviderOnboarding } from '../src/modules/provider-onboarding/onboarding.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { awaitPendingDeliveries } from '../src/modules/notifications/notification.service.js';
import { runEkycReminders } from '../src/modules/provider-onboarding/partnerApplication.service.js';
import { readOtpCode } from './helpers/otp.js';
import { testDbUri } from './helpers/testDb.js';
import { listenOnLoopback, closeServer } from './helpers/loopbackServer.js';
import { partnerApi } from './helpers/partnerApplication.js';

let server;
beforeAll(async () => { await registerAllModels(); await mongoose.connect(testDbUri('cityInterest')); await ensureIndexes(); server = await listenOnLoopback(createApp()); }, 60000);
beforeEach(async () => { await awaitPendingDeliveries(); await Promise.all(Object.values(mongoose.models).map(m => m.deleteMany({}))); });
afterAll(async () => { await awaitPendingDeliveries(); await closeServer(server); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const bearer = t => ({ Authorization: `Bearer ${t}` });
const jabalpur = { house: '', street: '', village: '', district: 'Jabalpur', city: 'Jabalpur', state: 'Madhya Pradesh', pincode: '482001', landmark: '' };

async function join(phone) {
  const base = '/api/v1/service-provider/register/mobile';
  await request(server).post(`${base}/otp`).send({ phone }).expect(200);
  return (await request(server).post(`${base}/verify`).send({ phone, code: readOtpCode(phone) }).expect(200)).body.data;
}
async function adminSession() {
  await User.create({ role: 'super_admin', name: 'NCC Admin', email: 'ci-admin@test.local', passwordHash: await hashPassword('password123'), status: 'Active' });
  await request(server).post('/api/v1/auth/login').send({ role: 'super_admin', identifier: 'ci-admin@test.local', password: 'password123' }).expect(200);
  return (await request(server).post('/api/v1/auth/otp/verify').send({ role: 'super_admin', identifier: 'ci-admin@test.local', code: readOtpCode('ci-admin@test.local') }).expect(200)).body.data;
}

describe('coming soon to your city', () => {
  it('records partners and customers outside NCC cities, tells Super Admins, and messages everyone when the city starts', async () => {
    const [category] = await Category.create([{ key: 'AC', name: 'AC' }]);
    const indore = await City.create({ name: 'Indore', state: 'Madhya Pradesh', status: 'Active' });
    const admin = await adminSession();
    const adminUser = await User.findOne({ role: 'super_admin' });

    // A partner joins and lives in Jabalpur, where NCC does not work yet.
    const partner = await join('9712340001');
    const api = partnerApi(server, partner.accessToken);
    await api('patch', '/steps/1', { name: 'Sunil Verma', dob: '1994-02-02', gender: 'Male' }).expect(200);
    // A city NCC serves is refused: the partner should just choose it.
    const served = await api('post', '/city-interest', { currentAddress: { ...jabalpur, city: 'indore', district: 'Indore' } }).expect(409);
    expect(served.body.error.message).toMatch(/already works in Indore/);
    await api('post', '/city-interest', { currentAddress: { ...jabalpur, pincode: '12' } }).expect(400);
    const waiting = (await api('post', '/city-interest', { currentAddress: jabalpur }).expect(200)).body.data;
    expect(waiting.application.profile.waitingForCity).toMatchObject({ city: 'Jabalpur', state: 'Madhya Pradesh' });
    expect(waiting.application.profile.currentAddress).toMatchObject({ city: 'Jabalpur', pincode: '482001' });
    expect(waiting.application.events.some(e => e.action === 'city.waitlist' && /Jabalpur/.test(e.message))).toBe(true);

    await awaitPendingDeliveries();
    const told = await Notification.find({ recipient: adminUser._id, title: /^Interest from / });
    expect(told).toHaveLength(1);
    expect(told[0].message).toMatch(/A partner \(Sunil Verma\) wants NCC in Jabalpur, Madhya Pradesh\. First request/);

    // A customer in Jabalpur taps "Notify me"; tapping again does not notify twice.
    const customer = await User.create({ role: 'customer', name: 'Meena Joshi', phone: '9812340002', passwordHash: await hashPassword('password123'), status: 'Active' });
    const c = await issueSession(customer);
    await request(server).post('/api/v1/super-admin/cities/interest').set(bearer(c.accessToken)).send({ city: 'Jabalpur', state: 'Madhya Pradesh' }).expect(200);
    const again = await request(server).post('/api/v1/super-admin/cities/interest').set(bearer(c.accessToken)).send({ city: 'Jabalpur', state: 'Madhya Pradesh' }).expect(200);
    expect(again.body.data.count).toBe(2);
    expect((await request(server).get('/api/v1/super-admin/cities/interest/mine').set(bearer(c.accessToken)).expect(200)).body.data).toMatchObject({ city: 'Jabalpur' });
    await request(server).post('/api/v1/super-admin/cities/interest').set(bearer(c.accessToken)).send({ city: 'Indore', state: 'Madhya Pradesh' }).expect(409);
    await awaitPendingDeliveries();
    expect(await Notification.countDocuments({ recipient: adminUser._id, title: /^Interest from / })).toBe(2);
    // Only customers use the customer route; only Super Admins see the list.
    await request(server).post('/api/v1/super-admin/cities/interest').set(bearer(partner.accessToken)).send({ city: 'Jabalpur' }).expect(403);
    await request(server).get('/api/v1/super-admin/cities/interest').set(bearer(c.accessToken)).expect(403);

    const list = (await request(server).get('/api/v1/super-admin/cities/interest').set(bearer(admin.accessToken)).expect(200)).body.data;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ city: 'Jabalpur', state: 'Madhya Pradesh', partners: 1, customers: 1 });
    expect(list[0].people.map(p => [p.kind, p.name, p.phone])).toEqual(expect.arrayContaining([['partner', 'Sunil Verma', '9712340001'], ['customer', 'Meena Joshi', '9812340002']]));

    // The partner list shows the city they asked for; E-KYC reminders stop while they wait.
    const rows = (await request(server).get('/api/v1/super-admin/service-partners?status=incomplete&search=9712340001').set(bearer(admin.accessToken)).expect(200)).body.data;
    expect(rows[0]).toMatchObject({ city: 'Jabalpur (coming soon)', waitingForCity: { city: 'Jabalpur', state: 'Madhya Pradesh' } });
    const before = (await ProviderOnboarding.findOne({ serviceProvider: rows[0].id })).ekyc?.requestCount || 0;
    await runEkycReminders(new Date(Date.now() + 5 * 864e5));
    expect((await ProviderOnboarding.findOne({ serviceProvider: rows[0].id })).ekyc?.requestCount || 0).toBe(before);

    // NCC starts in Jabalpur: both are told, and the request list empties.
    const created = (await request(server).post('/api/v1/super-admin/cities').set(bearer(admin.accessToken)).send({ name: 'Jabalpur', state: 'Madhya Pradesh', status: 'Active' }).expect(201)).body.data;
    await awaitPendingDeliveries();
    const launched = await Notification.find({ title: /^NCC is now in / });
    expect(launched.map(n => String(n.recipient)).sort()).toEqual([String((await User.findOne({ phone: '9712340001' }))._id), String(customer._id)].sort());
    expect(launched.find(n => String(n.recipient) === String(customer._id)).message).toMatch(/book services/);
    expect((await request(server).get('/api/v1/super-admin/cities/interest').set(bearer(admin.accessToken)).expect(200)).body.data).toEqual([]);

    // The partner now chooses Jabalpur and continues; the wait is cleared.
    const step2 = (await api('patch', '/steps/2', { currentAddress: jabalpur, sameAsCurrent: true, cityId: created.id || created._id, addressProofType: 'Electricity bill' }).expect(200)).body.data;
    expect(step2.application.profile.waitingForCity?.city).toBeFalsy();
    expect(step2.provider).toMatchObject({ city: 'Jabalpur' });
    // A partner with a working city cannot join a waiting list.
    await api('post', '/city-interest', { currentAddress: { ...jabalpur, city: 'Satna', district: 'Satna' } }).expect(409);
    expect(indore.status).toBe('Active');
    expect(category.name).toBe('AC');
  });

  it('starting an inactive city later also tells the people who asked for it', async () => {
    const admin = await adminSession();
    const customer = await User.create({ role: 'customer', name: 'Asha', phone: '9812340003', passwordHash: await hashPassword('password123'), status: 'Active' });
    const c = await issueSession(customer);
    const rewa = await City.create({ name: 'Rewa', state: 'Madhya Pradesh', status: 'Inactive' });
    await request(server).post('/api/v1/super-admin/cities/interest').set(bearer(c.accessToken)).send({ city: 'rewa', state: 'Madhya Pradesh' }).expect(200);
    await request(server).put(`/api/v1/super-admin/cities/${rewa._id}`).set(bearer(admin.accessToken)).send({ status: 'Active' }).expect(200);
    await awaitPendingDeliveries();
    expect(await Notification.countDocuments({ recipient: customer._id, title: /^NCC is now in / })).toBe(1);
    // Saving the city again does not repeat the message.
    await request(server).put(`/api/v1/super-admin/cities/${rewa._id}`).set(bearer(admin.accessToken)).send({ coverageAreaSqkm: 40 }).expect(200);
    await awaitPendingDeliveries();
    expect(await Notification.countDocuments({ recipient: customer._id, title: /^NCC is now in / })).toBe(1);
  });
});
