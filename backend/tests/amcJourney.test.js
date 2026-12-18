// The simple AMC journey (modules/amc): pick appliance, age, plan and units,
// one checkout, pay, book the first visit; the technician checks the product
// on that visit and the cover starts then. Separate from NCC Shield.
import { beforeAll, afterAll, beforeEach, describe, it, expect } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { registerAllModels } from '../src/config/registerModels.js';
import { ensureIndexes } from '../src/config/db.js';
import { testDbUri } from './helpers/testDb.js';
import { listenOnLoopback, closeServer } from './helpers/loopbackServer.js';
import { signAccessToken } from '../src/modules/auth/tokens.js';
import { User } from '../src/modules/auth/user.model.js';
import { Category } from '../src/modules/catalog/category.model.js';
import { CatalogueBrand } from '../src/modules/catalog/catalogueBrand.model.js';
import { AMCPlan } from '../src/modules/warranty-amc-exchange/amcPlan.model.js';
import { AMCSubscription } from '../src/modules/warranty-amc-exchange/amcSubscription.model.js';
import { OwnedAppliance } from '../src/modules/service-requests/ownedAppliance.model.js';
import { ServiceRequest } from '../src/modules/service-requests/serviceRequest.model.js';
import { ServiceProvider } from '../src/modules/service-provider/serviceProvider.model.js';
import { Job } from '../src/modules/service-provider/job.model.js';
import { Payment } from '../src/modules/payments-wallet/payment.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { signForTesting } from '../src/modules/payments-wallet/paymentGateway.js';
import { detectWarrantyForAppliance } from '../src/modules/warranty-amc-exchange/warrantyDetector.service.js';
import { awaitPendingDeliveries } from '../src/modules/notifications/notification.service.js';
import { testPng } from './helpers/protection.js';

let app, png, phone = 9471260000;
beforeAll(async () => { await registerAllModels(); await mongoose.connect(testDbUri('amcJourney')); await ensureIndexes(); app = await listenOnLoopback(createApp()); png = await testPng(); }, 60000);
afterAll(async () => { await awaitPendingDeliveries(); await closeServer(app); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
beforeEach(async () => { await awaitPendingDeliveries(); await Promise.all(Object.values(mongoose.models).map((m) => m.deleteMany({}))); });

async function actor(role = 'customer', extra = {}) {
  const user = await User.create({ name: `${role} user`, phone: String(++phone), email: `a${phone}@test.invalid`, role, passwordHash: 'test-only', status: 'Active', ...extra });
  return { user, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, role })}` } };
}
async function world() {
  await Category.create({ key: 'AC', name: 'Air Conditioner' });
  await CatalogueBrand.create({ name: 'LG', categories: ['AC'] });
  const silver = await AMCPlan.create({ name: 'AC Silver AMC', tier: 'Silver', applianceCategory: 'AC', price: 1999, agePrices: { under2: 1499, from2to5: 1999, over5: 2499 }, visitsTotal: 2, durationMonths: 12, maxUnits: 3, preventiveServices: 2, gasServices: 1, labourCovered: true, partsCovered: false, covered: ['Two jet services'], notCovered: ['Spare parts'] });
  const gold = await AMCPlan.create({ name: 'AC Gold AMC', tier: 'Gold', applianceCategory: 'AC', price: 3999, visitsTotal: 3, durationMonths: 12, partsCovered: true });
  return { silver, gold, customer: await actor() };
}
const order = (plan, extra = {}) => ({
  key: randomUUID(), appliance: 'AC', plan: String(plan._id), ageBand: 'from2to5', units: 2, brand: 'lg', model: '', condition: 'Working',
  contact: { name: 'Meena Joshi', phone: '9876543210', email: '' }, address: { line: '12 MG Road, Vijay Nagar', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
  acceptTerms: true, expectedPrice: 3998, ...extra,
});
async function payFor(c, id) {
  const started = (await request(app).post(`/api/v1/amc/orders/${id}/payment`).set(c.auth).expect(200)).body.data;
  return (await request(app).post(`/api/v1/amc/orders/${id}/verify-payment`).set(c.auth).send({ razorpayPaymentId: `pay_${id.slice(-6)}`, razorpaySignature: signForTesting({ orderId: started.razorpay.orderId, paymentId: `pay_${id.slice(-6)}` }) }).expect(200)).body.data;
}

describe('AMC journey', () => {
  it('shows appliances and plans, prices by age and units, and creates an order with no product details or photos', async () => {
    const { silver, customer: c } = await world();
    const apps = (await request(app).get('/api/v1/amc/appliances').expect(200)).body.data;
    expect(apps).toEqual([expect.objectContaining({ appliance: 'AC', name: 'Air Conditioner', fromPrice: 1499, planCount: 2 })]);
    const page = (await request(app).get('/api/v1/amc/appliances/AC').expect(200)).body.data;
    expect(page.plans.map((p) => p.tier)).toEqual(['Silver', 'Gold']);
    expect(page.brands).toEqual(['LG']);
    expect((await request(app).post('/api/v1/amc/quote').send({ plan: String(silver._id), ageBand: 'over5', units: 2 }).expect(200)).body.data).toEqual({ unitPrice: 2499, units: 2, total: 4998 });
    await request(app).post('/api/v1/amc/quote').send({ plan: String(silver._id), ageBand: 'over5', units: 4 }).expect(400);

    // Only signed-in customers buy; the brand must be offered; the price must agree; terms must be accepted.
    await request(app).post('/api/v1/amc/orders').send(order(silver)).expect(401);
    expect((await request(app).post('/api/v1/amc/orders').set(c.auth).send(order(silver, { brand: 'Unknown' })).expect(400)).body.error.message).toMatch(/brand/);
    await request(app).post('/api/v1/amc/orders').set(c.auth).send(order(silver, { expectedPrice: 100 })).expect(409);
    await request(app).post('/api/v1/amc/orders').set(c.auth).send(order(silver, { acceptTerms: false })).expect(400);
    const body = order(silver);
    const created = (await request(app).post('/api/v1/amc/orders').set(c.auth).send(body).expect(201)).body.data;
    expect(created).toMatchObject({ stage: 'Payment pending', amount: 3998, units: 2, brand: 'LG', visitsTotal: 4, paid: false });
    // Retrying the same checkout returns the same order.
    expect((await request(app).post('/api/v1/amc/orders').set(c.auth).send(body).expect(201)).body.data.id).toBe(created.id);
    expect(await AMCSubscription.countDocuments()).toBe(1);
    // A saved appliance is created for booking visits; serial and model come from the technician.
    const appliance = await OwnedAppliance.findById(created.appliance);
    expect(appliance).toMatchObject({ category: 'AC', brand: 'LG', nickname: 'LG Air Conditioner' });
  });

  it('pays, books the first visit under the AMC, and starts the cover only when the technician passes the check', async () => {
    const { silver, customer: c } = await world();
    const created = (await request(app).post('/api/v1/amc/orders').set(c.auth).send(order(silver)).expect(201)).body.data;
    await request(app).post(`/api/v1/amc/orders/${created.id}/verify-payment`).set(c.auth).send({ razorpayPaymentId: 'pay_x', razorpaySignature: 'x' }).expect(400);
    const paid = await payFor(c, created.id);
    expect(paid).toMatchObject({ stage: 'Book first visit', paid: true, expiryDate: null, canBook: true });
    expect(await Payment.countDocuments({ targetType: 'amc', status: 'Success' })).toBe(1);
    await awaitPendingDeliveries();
    expect(await Notification.countDocuments({ recipient: c.user._id, title: 'AMC payment received' })).toBe(1);

    // The first visit is covered by the AMC even before the cover starts — one at a time.
    const detect = () => detectWarrantyForAppliance({ userId: c.user.id, category: 'AC', applianceId: created.appliance });
    expect((await detect()).coverageStatus).toBe('AMC');
    const sr = await ServiceRequest.create({ user: c.user._id, category: 'AC', description: 'AMC first visit', amcSubscription: created.id });
    expect((await detect()).coverageStatus).not.toBe('AMC');
    expect((await request(app).get(`/api/v1/amc/mine/${created.id}`).set(c.auth).expect(200)).body.data.stage).toBe('First visit booked');

    // The technician's check.
    const tech = await actor('service_provider');
    const sp = await ServiceProvider.create({ user: tech.user._id, name: 'Ravi Technician', phone: tech.user.phone });
    const job = await Job.create({ serviceRequest: sr._id, serviceProvider: sp._id, type: 'AMC Visit', amc: { amcSubscription: created.id, inspectionDue: true } });
    const url = `/api/v1/amc/partner/jobs/${job.id}/inspection`;
    expect((await request(app).post(url).set(tech.auth).field('result', 'Passed').expect(400)).body.error.message).toMatch(/photo of the whole appliance/);
    expect((await request(app).post(url).set(tech.auth).field('result', 'Passed').attach('product', png, 'ac.png').expect(400)).body.error.message).toMatch(/serial/);
    const other = await actor('service_provider');
    await ServiceProvider.create({ user: other.user._id, name: 'Someone Else', phone: other.user.phone });
    await request(app).post(url).set(other.auth).field('result', 'Passed').attach('product', png, 'ac.png').expect(404);
    const passed = (await request(app).post(url).set(tech.auth).field('result', 'Passed').field('serialNumber', 'LG-AC-998877').field('model', 'LG 1.5T 5 Star').attach('product', png, 'ac.png').attach('serial', png, 'serial.png').expect(200)).body.data;
    expect(passed).toMatchObject({ stage: 'Active', serialNumber: 'LG-AC-998877', model: 'LG 1.5T 5 Star' });
    const sub = await AMCSubscription.findById(created.id);
    const year = new Date(sub.startDate); year.setFullYear(year.getFullYear() + 1);
    expect(new Date(sub.expiryDate).toDateString()).toBe(year.toDateString());
    expect(sub.inspection).toMatchObject({ status: 'Passed', byName: 'Ravi Technician' });
    expect((await OwnedAppliance.findById(created.appliance)).serialNumber).toBe('LG-AC-998877');
    expect((await Job.findById(job._id)).amc.inspectionDue).toBe(false);
    // Recorded once only.
    await request(app).post(url).set(tech.auth).field('result', 'Passed').attach('product', png, 'ac.png').field('serialNumber', 'X').expect(409);
    await awaitPendingDeliveries();
    expect(await Notification.countDocuments({ recipient: c.user._id, title: 'Your AMC is active' })).toBe(1);
    const mine = (await request(app).get('/api/v1/amc/mine').set(c.auth).expect(200)).body.data;
    expect(mine).toEqual([expect.objectContaining({ id: created.id, stage: 'Active', visitsRemaining: 4 })]);
  });

  it('a failed check cancels the AMC, tells Super Admin, and the refund is decided on the order desk', async () => {
    const { silver, customer: c } = await world();
    const admin = await actor('super_admin');
    const created = (await request(app).post('/api/v1/amc/orders').set(c.auth).send(order(silver)).expect(201)).body.data;
    await payFor(c, created.id);
    const sr = await ServiceRequest.create({ user: c.user._id, category: 'AC', description: 'AMC first visit', amcSubscription: created.id });
    const tech = await actor('service_provider');
    const sp = await ServiceProvider.create({ user: tech.user._id, name: 'Ravi Technician', phone: tech.user.phone });
    const job = await Job.create({ serviceRequest: sr._id, serviceProvider: sp._id, type: 'AMC Visit', amc: { amcSubscription: created.id, inspectionDue: true } });
    const url = `/api/v1/amc/partner/jobs/${job.id}/inspection`;
    await request(app).post(url).set(tech.auth).field('result', 'Failed').attach('product', png, 'ac.png').expect(400);
    const failed = (await request(app).post(url).set(tech.auth).field('result', 'Failed').field('note', 'Compressor is dead; needs replacement first').attach('product', png, 'ac.png').expect(200)).body.data;
    expect(failed).toMatchObject({ stage: 'Not accepted', refund: { status: 'To decide' } });
    await awaitPendingDeliveries();
    expect(await Notification.countDocuments({ recipient: admin.user._id, title: 'AMC first-visit check failed' })).toBe(1);

    const desk = '/api/v1/super-admin/amc/orders';
    await request(app).get(desk).set(c.auth).expect(403);
    const list = await request(app).get(`${desk}?stage=Refund%20to%20decide`).set(admin.auth).expect(200);
    expect(list.body.data.map((r) => r.id)).toEqual([created.id]);
    expect(list.body.meta.counts).toMatchObject({ 'Refund to decide': 1, 'Not accepted': 1, Active: 0 });
    expect((await request(app).get(`${desk}/${created.id}`).set(admin.auth).expect(200)).body.data.inspection).toMatchObject({ status: 'Failed', note: 'Compressor is dead; needs replacement first' });
    await request(app).post(`${desk}/${created.id}/refund`).set(admin.auth).send({ action: 'skip', note: '' }).expect(400);
    const decided = (await request(app).post(`${desk}/${created.id}/refund`).set(admin.auth).send({ action: 'skip', note: 'Customer took a repair instead; AMC moved to after the repair' }).expect(200)).body.data;
    expect(decided.refund).toMatchObject({ status: 'Not refunded' });
    await request(app).post(`${desk}/${created.id}/refund`).set(admin.auth).send({ action: 'skip', note: 'again' }).expect(409);
  });

  it('keeps AMC out of the NCC Shield checkout', async () => {
    const { silver, customer: c } = await world();
    const res = await request(app).post('/api/v1/warranty-amc/checkouts').set(c.auth).send({ key: randomUUID(), kind: 'amc', plan: String(silver._id), appliance: String(new mongoose.Types.ObjectId()), pincode: '452001', expectedPrice: 1999 }).expect(410);
    expect(res.body.error.message).toMatch(/AMC section/);
    await request(app).post('/api/v1/warranty-amc/amc/subscriptions').set(c.auth).send({}).expect(410);
  });
});
