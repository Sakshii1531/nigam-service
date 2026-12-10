import { beforeAll, afterAll, beforeEach, it, expect } from '@jest/globals';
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
import { CatalogueBrand } from '../src/modules/catalog/catalogueBrand.model.js';
import { Category } from '../src/modules/catalog/category.model.js';
import { OwnedAppliance } from '../src/modules/service-requests/ownedAppliance.model.js';
import { AMCPlan } from '../src/modules/warranty-amc-exchange/amcPlan.model.js';
import { AMCSubscription } from '../src/modules/warranty-amc-exchange/amcSubscription.model.js';
import { ExtendedWarrantyPlan } from '../src/modules/warranty-amc-exchange/extendedWarrantyPlan.model.js';
import { ExtendedWarrantyOrder } from '../src/modules/warranty-amc-exchange/extendedWarrantyOrder.model.js';
import { Payment } from '../src/modules/payments-wallet/payment.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { signForTesting } from '../src/modules/payments-wallet/paymentGateway.js';
import { detectWarrantyForAppliance } from '../src/modules/warranty-amc-exchange/warrantyDetector.service.js';
import { awaitPendingDeliveries } from '../src/modules/notifications/notification.service.js';
import { superAdminAuth, testPdf, testPng } from './helpers/protection.js';

// Client "Buy Section" brief: NCC Shield and AMC never activate on payment
// alone. NCC checks the invoice, product photos and serial number first.

let app, phone = 9461370000;
const checkouts = '/api/v1/warranty-amc/checkouts';
const activation = (kind, id) => `/api/v1/warranty-amc/activation/${kind}/${id}`;
const queue = '/api/v1/super-admin/protection-verification';
beforeAll(async () => { await registerAllModels(); await mongoose.connect(testDbUri('protectionActivation')); await ensureIndexes(); app = await listenOnLoopback(createApp()); });
afterAll(async () => { await awaitPendingDeliveries(); await closeServer(app); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
beforeEach(async () => { await awaitPendingDeliveries(); await Promise.all(Object.values(mongoose.models).map((m) => m.deleteMany({}))); });

async function customer() {
  const user = await User.create({ name: 'Asha Verma', phone: String(++phone), email: `a${phone}@test.invalid`, role: 'customer', passwordHash: 'test-only' });
  return { user, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, role: 'customer' })}` } };
}
async function setup({ ageDays = 60 } = {}) {
  const c = await customer();
  await Category.create({ key: 'AC', name: 'Air conditioner' });
  await CatalogueBrand.create({ name: 'Cool Brand', categories: ['AC'] });
  const appliance = await OwnedAppliance.create({ user: c.user._id, category: 'AC', brand: 'Cool Brand', modelNumber: 'CB-18', serialNumber: '', purchaseDate: new Date(Date.now() - ageDays * 864e5) });
  return { ...c, appliance };
}
const contact = { name: 'Asha Verma', phone: '9876543210', email: 'asha@test.invalid' };
const address = { line: '12 Lake View Road, Sector 4', city: 'Indore', state: 'Madhya Pradesh' };
async function pay(c, key) {
  const started = (await request(app).post(`${checkouts}/${key}/payment`).set(c.auth).expect(200)).body.data;
  const paymentId = `pay_${key.slice(0, 8)}`;
  return (await request(app).post(`${checkouts}/${key}/verify-payment`).set(c.auth)
    .send({ razorpayPaymentId: paymentId, razorpaySignature: signForTesting({ orderId: started.razorpay.orderId, paymentId }) }).expect(200)).body.data;
}
const upload = (c, kind, id, docKind, buffer, filename, contentType, status = 200) =>
  request(app).post(`${activation(kind, id)}/documents`).set(c.auth).field('kind', docKind).attach('file', buffer, { filename, contentType }).expect(status);

it('NCC Shield: payment alone does not cover; NCC asks for more, then approves and issues a certificate', async () => {
  const c = await setup();
  const plan = await ExtendedWarrantyPlan.create({ name: '2 Years NCC Shield', applianceCategory: 'AC', price: 2499, durationYears: 2, claimsTotal: 3, maxApplianceAgeMonths: 12, requiresInvoice: false, cashlessRepair: true, covered: ['Electrical faults'], notCovered: ['Physical damage'], terms: 'Shield terms' });
  const key = randomUUID();
  await request(app).post(checkouts).set(c.auth).send({ key, kind: 'extended-warranty', plan: plan.id, appliance: c.appliance.id, pincode: '452001', expectedPrice: 2499 }).expect(400); // invoice value missing
  const body = { key, kind: 'extended-warranty', plan: plan.id, appliance: c.appliance.id, pincode: '452001', expectedPrice: 2499, invoiceValue: 41990, contact, address };
  const prepared = (await request(app).post(checkouts).set(c.auth).send(body).expect(200)).body.data;
  expect(prepared.purchase).toMatchObject({ status: 'Pending Activation', invoiceValue: 41990, contact, address: { ...address, pincode: '452001' }, activation: { required: true, status: 'Awaiting Documents' } });
  expect(prepared.purchase.planSnapshot).toMatchObject({ cashlessRepair: true, covered: ['Electrical faults'], notCovered: ['Physical damage'], terms: 'Shield terms' });
  const id = prepared.purchase.id;

  await request(app).post(`${activation('extended-warranty', id)}/submit`).set(c.auth).send({ serialNumber: 'SN12345' }).expect(400); // not paid
  await pay(c, key);
  const detail = async () => (await request(app).get(`/api/v1/warranty-amc/extended-warranty/orders/${id}`).set(c.auth).expect(200)).body.data;
  expect((await detail()).state).toBe('Verification needed');
  const covered = async () => (await detectWarrantyForAppliance({ userId: c.user._id, category: 'AC', brandName: 'Cool Brand', applianceId: c.appliance.id })).extendedWarrantyOrderId;
  expect(await covered()).toBeNull();
  expect(await Notification.exists({ recipient: c.user._id, title: 'Activate your NCC Shield' })).toBeTruthy();

  const missing = await request(app).post(`${activation('extended-warranty', id)}/submit`).set(c.auth).send({ serialNumber: 'SN12345' }).expect(400);
  expect(missing.body.error.message).toMatch(/purchase invoice.*photo of the product.*serial number label or IMEI/);
  await upload(c, 'extended-warranty', id, 'product', testPdf(), 'p.pdf', 'application/pdf', 400); // photos must be images
  await upload(c, 'extended-warranty', id, 'invoice', testPdf(), 'invoice.pdf', 'application/pdf');
  const png = await testPng();
  await upload(c, 'extended-warranty', id, 'product', png, 'front.png', 'image/png');
  const withSerial = (await upload(c, 'extended-warranty', id, 'serial', png, 'label.png', 'image/png')).body.data;
  expect(withSerial.documents.map((d) => d.kind)).toEqual(['invoice', 'product', 'serial']);

  // Another customer cannot see or touch these files.
  const other = await customer();
  await request(app).get(`${activation('extended-warranty', id)}/documents/${withSerial.documents[0].fileId}`).set(other.auth).expect(404);
  await request(app).get(`${queue}?kind=extended-warranty`).set(c.auth).expect(403);

  await request(app).post(`${activation('extended-warranty', id)}/submit`).set(c.auth).send({ serialNumber: 'SN12345' }).expect(200);
  expect((await detail()).state).toBe('Under review');
  await upload(c, 'extended-warranty', id, 'other', png, 'x.png', 'image/png', 409); // locked while NCC reviews

  const admin = await superAdminAuth();
  const listed = (await request(app).get(`${queue}?kind=extended-warranty&status=Under Review`).set(admin).expect(200)).body;
  expect(listed.data).toHaveLength(1);
  expect(listed.data[0]).toMatchObject({ id, serialNumber: 'SN12345', documents: 3, customer: { name: 'Asha Verma' } });
  expect((await request(app).get(`${queue}/summary`).set(admin).expect(200)).body.data['extended-warranty']['Under Review']).toBe(1);
  const adminDoc = await request(app).get(`${queue}/extended-warranty/${id}/documents/${withSerial.documents[1].fileId}`).set(admin).expect(200);
  expect(adminDoc.headers['content-type']).toContain('image/png');

  await request(app).post(`${queue}/extended-warranty/${id}/decision`).set(admin).send({ action: 'request-info' }).expect(400); // needs a note
  await request(app).post(`${queue}/extended-warranty/${id}/decision`).set(admin).send({ action: 'request-info', note: 'The invoice date is not readable. Upload a clearer copy.' }).expect(200);
  expect((await detail()).state).toBe('More information needed');
  expect((await detail()).purchase.activation.customerNote).toContain('invoice date');
  await request(app).post(`${queue}/extended-warranty/${id}/decision`).set(admin).send({ action: 'approve' }).expect(409); // not under review
  await upload(c, 'extended-warranty', id, 'invoice', testPdf(), 'invoice-clear.pdf', 'application/pdf');
  await request(app).post(`${activation('extended-warranty', id)}/submit`).set(c.auth).send({ serialNumber: 'SN12345', note: 'Clearer invoice added' }).expect(200);

  const approved = (await request(app).post(`${queue}/extended-warranty/${id}/decision`).set(admin).send({ action: 'approve', note: 'Invoice and serial match' }).expect(200)).body.data;
  expect(approved.purchase).toMatchObject({ status: 'Active', verificationStatus: 'Approved', activation: { status: 'Approved' } });
  expect(approved.purchase.activation.certificateNumber).toMatch(/^NCC-SH-/);
  // Cover is the full two years from approval (after the brand warranty).
  expect(new Date(approved.purchase.validTill).getTime()).toBeGreaterThan(Date.now() + 700 * 864e5);
  // A 2-month-old device is still under its brand warranty, so Shield starts after it.
  const after = await detail();
  expect(after.state).toBe('Starts after brand warranty');
  await OwnedAppliance.updateOne({ _id: c.appliance._id }, { $set: { purchaseDate: new Date(Date.now() - 400 * 864e5) } });
  await ExtendedWarrantyOrder.updateOne({ _id: id }, { $set: { validFrom: new Date(Date.now() - 864e5), purchaseDate: new Date(Date.now() - 400 * 864e5) } });
  expect(await covered()).toBeTruthy();
  expect(after.purchase.activation.history.map((h) => h.action)).toEqual(['Plan purchase started', 'Sent for verification', 'Asked the customer for more information', 'Sent more information', 'Approved and activated']);
  expect((await OwnedAppliance.findById(c.appliance._id)).serialNumber).toBe('SN12345');
  await request(app).post(`${queue}/extended-warranty/${id}/decision`).set(admin).send({ action: 'reject', note: 'Changed my mind' }).expect(409);
  // The older registration screen cannot overrule Plan Verification.
  await request(app).patch(`/api/v1/super-admin/warranty-registrations/${id}/verification`).set(admin).send({ verificationStatus: 'Rejected' }).expect(409);
});

it('a purchase started under the old rules but paid for now also waits for verification; one already paid keeps working', async () => {
  const c = await setup({ ageDays: 3 * 365 });
  const find = () => detectWarrantyForAppliance({ userId: c.user._id, category: 'AC', brandName: 'Cool Brand', applianceId: c.appliance.id });
  const oldRules = { $set: { status: 'Active' }, $unset: { activation: 1 } };

  // Through the checkout.
  const plan = await ExtendedWarrantyPlan.create({ name: 'Old Shield', applianceCategory: 'AC', price: 999, durationYears: 1, claimsTotal: 2, maxApplianceAgeMonths: null, requiresInvoice: false });
  const key = randomUUID();
  const started = (await request(app).post(checkouts).set(c.auth).send({ key, kind: 'extended-warranty', plan: plan.id, appliance: c.appliance.id, pincode: '452001', expectedPrice: 999, invoiceValue: 20000 }).expect(200)).body.data;
  await ExtendedWarrantyOrder.updateOne({ _id: started.purchase.id }, oldRules);
  expect((await pay(c, key)).purchase).toMatchObject({ paid: true, status: 'Pending Activation', activation: { required: true, status: 'Awaiting Documents' } });
  expect((await find()).extendedWarrantyOrderId).toBeNull();

  // Through the older direct purchase routes.
  for (const [kind, path, Model, oldPlan] of [
    ['amc', 'amc/subscriptions', AMCSubscription, await AMCPlan.create({ name: 'Old AMC', applianceCategory: 'AC', price: 500, visitsTotal: 2, durationMonths: 12 })],
    ['extended-warranty', 'extended-warranty/orders', ExtendedWarrantyOrder, plan],
  ]) {
    const base = `/api/v1/warranty-amc/${path}`;
    const made = (await request(app).post(base).set(c.auth).send({ plan: oldPlan.id, category: 'AC', brand: 'Cool Brand', model: 'CB-18', modelName: 'CB-18', appliance: c.appliance.id, purchaseDate: c.appliance.purchaseDate }).expect(201)).body.data;
    const id = (made.subscription || made.order).id;
    await Model.updateOne({ _id: id }, oldRules);
    const paymentId = `pay_old_${kind}`;
    const body = { razorpayPaymentId: paymentId, razorpaySignature: signForTesting({ orderId: made.razorpay.orderId, paymentId }) };
    await request(app).post(`${base}/${id}/verify-payment`).set(c.auth).send(body).expect(200);
    expect(await Model.findById(id)).toMatchObject({ paid: true, status: 'Pending Activation' });

    // Already paid under the old rules: a repeated payment message changes nothing.
    await Model.updateOne({ _id: id }, oldRules);
    await request(app).post(`${base}/${id}/verify-payment`).set(c.auth).send(body).expect(200);
    const kept = await Model.findById(id);
    expect(kept.status).toBe('Active');
    expect(kept.activation?.required).toBeFalsy();
    await Model.deleteOne({ _id: id });
  }
});

it('NCC Shield refuses devices past the age limit with the client wording', async () => {
  const c = await setup({ ageDays: 500 });
  const plan = await ExtendedWarrantyPlan.create({ name: '1 Year NCC Shield', applianceCategory: 'AC', price: 1499, durationYears: 1, claimsTotal: 2, maxApplianceAgeMonths: 12, requiresInvoice: false });
  const res = await request(app).post(`${checkouts}/eligibility`).set(c.auth).send({ kind: 'extended-warranty', plan: plan.id, appliance: c.appliance.id, pincode: '452001' }).expect(400);
  expect(res.body.error.message).toBe('Your device is not eligible for NCC Shield. You can explore our AMC plans for continued product support.');
});

it('AMC: priced by age and units, needs photos before payment, goes to review on payment; rejection leads to a refund decision', async () => {
  const c = await setup({ ageDays: 3 * 365 });
  const plan = await AMCPlan.create({ name: 'Gold Comprehensive AMC', tier: 'Gold', applianceCategory: 'AC', price: 2999, visitsTotal: 3, durationMonths: 12, gasServices: 2, partsCovered: true, agePrices: { under2: 2499, from2to5: 3499, over5: 4499 }, maxUnits: 3, covered: ['Gas top-up'], notCovered: ['Compressor'] });
  const base = { kind: 'amc', plan: plan.id, appliance: c.appliance.id, pincode: '452001', units: 2, condition: 'Working well', contact, address };
  // No product photo and no serial number yet.
  expect((await request(app).post(`${checkouts}/eligibility`).set(c.auth).send(base).expect(400)).body.error.message).toMatch(/photo of the product/);
  await request(app).post(`/api/v1/appliances/${c.appliance.id}/documents`).set(c.auth).field('kind', 'photo').attach('file', await testPng(), { filename: 'ac.png', contentType: 'image/png' }).expect(201);
  expect((await request(app).post(`${checkouts}/eligibility`).set(c.auth).send(base).expect(400)).body.error.message).toMatch(/serial number/);
  await OwnedAppliance.updateOne({ _id: c.appliance._id }, { $set: { serialNumber: 'AC-SER-9' } });
  const quote = (await request(app).post(`${checkouts}/eligibility`).set(c.auth).send(base).expect(200)).body.data;
  expect(quote).toMatchObject({ ageBand: 'from2to5', unitPrice: 3499, total: 6998 });
  await request(app).post(`${checkouts}/eligibility`).set(c.auth).send({ ...base, units: 4 }).expect(400); // above the plan's limit

  const key = randomUUID();
  await request(app).post(checkouts).set(c.auth).send({ ...base, key, expectedPrice: 2999 }).expect(409); // base price is not what they pay
  const prepared = (await request(app).post(checkouts).set(c.auth).send({ ...base, key, expectedPrice: 6998 }).expect(200)).body.data;
  expect(prepared.amount).toBe(6998);
  expect(prepared.purchase).toMatchObject({ units: 2, ageBand: 'from2to5', condition: 'Working well', visitsTotal: 6, visitsRemaining: 6, status: 'Pending Activation' });
  expect(prepared.purchase.activation.documents.map((d) => [d.kind, d.source])).toEqual([['product', 'appliance']]);
  const id = prepared.purchase.id;

  await pay(c, key);
  const saved = await AMCSubscription.findById(id);
  expect(saved.activation.status).toBe('Under Review'); // photos were added before paying
  expect(saved.status).toBe('Pending Activation');
  expect((await detectWarrantyForAppliance({ userId: c.user._id, category: 'AC', brandName: 'Cool Brand', applianceId: c.appliance.id })).amcSubscriptionId).toBeNull();

  const admin = await superAdminAuth();
  await request(app).post(`${queue}/amc/${id}/decision`).set(admin).send({ action: 'reject' }).expect(400); // needs a reason
  const rejected = (await request(app).post(`${queue}/amc/${id}/decision`).set(admin).send({ action: 'reject', note: 'The photo shows a different appliance.' }).expect(200)).body.data;
  expect(rejected.purchase).toMatchObject({ status: 'Cancelled', activation: { status: 'Rejected', refund: { status: 'To decide', amount: 6998 } } });
  expect((await request(app).get(`/api/v1/warranty-amc/amc/subscriptions/${id}`).set(c.auth).expect(200)).body.data.state).toBe('Verification rejected');
  expect((await request(app).get(`${queue}?kind=amc&status=Refund to decide`).set(admin).expect(200)).body.data).toHaveLength(1);

  const refunded = (await request(app).post(`${queue}/amc/${id}/refund`).set(admin).send({ action: 'refund' }).expect(200)).body.data;
  expect(refunded.purchase.activation.refund).toMatchObject({ status: 'Refunded', amount: 6998 });
  expect(refunded.purchase.activation.refund.reference).toMatch(/^rfnd_/);
  expect((await Payment.findOne({ targetId: id })).status).toBe('Refunded');
  await request(app).post(`${queue}/amc/${id}/refund`).set(admin).send({ action: 'refund' }).expect(409);
});

it('AMC approval runs the full term from approval and covers the appliance', async () => {
  const c = await setup({ ageDays: 100 });
  const plan = await AMCPlan.create({ name: 'Silver AMC', tier: 'Silver', applianceCategory: 'AC', price: 1499, visitsTotal: 2, durationMonths: 12 });
  await OwnedAppliance.updateOne({ _id: c.appliance._id }, { $set: { serialNumber: 'AC-SER-1' } });
  await request(app).post(`/api/v1/appliances/${c.appliance.id}/documents`).set(c.auth).field('kind', 'photo').attach('file', await testPng(), { filename: 'ac.png', contentType: 'image/png' }).expect(201);
  const key = randomUUID();
  const prepared = (await request(app).post(checkouts).set(c.auth).send({ key, kind: 'amc', plan: plan.id, appliance: c.appliance.id, pincode: '452001', expectedPrice: 1499, condition: 'Needs minor repair' }).expect(200)).body.data;
  await pay(c, key);
  const admin = await superAdminAuth();
  const approved = (await request(app).post(`${queue}/amc/${prepared.purchase.id}/decision`).set(admin).send({ action: 'approve' }).expect(200)).body.data;
  expect(approved.purchase.status).toBe('Active');
  expect(approved.purchase.activation.certificateNumber).toMatch(/^NCC-AMC-/);
  expect(new Date(approved.purchase.expiryDate).getTime()).toBeGreaterThan(Date.now() + 360 * 864e5);
  const covered = await detectWarrantyForAppliance({ userId: c.user._id, category: 'AC', brandName: 'Cool Brand', applianceId: c.appliance.id });
  expect(String(covered.amcSubscriptionId)).toBe(prepared.purchase.id);
  // Plans sold before verification existed keep working as before.
  const legacy = await ExtendedWarrantyOrder.create({ user: c.user._id, applianceCategory: 'AC', brand: 'Cool Brand', price: 999, paid: true, claimsTotal: 1, claimsRemaining: 1, validTill: new Date(Date.now() + 864e7) });
  expect((await request(app).get(`/api/v1/warranty-amc/extended-warranty/orders/${legacy.id}`).set(c.auth).expect(200)).body.data.state).toBe('Active');
});
