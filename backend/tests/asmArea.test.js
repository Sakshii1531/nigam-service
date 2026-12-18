// Area Service Managers: a base city plus zones, one manager per city, and
// permissions module by module.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from '@jest/globals';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { registerAllModels } from '../src/config/registerModels.js';
import { ensureIndexes } from '../src/config/db.js';
import { User } from '../src/modules/auth/user.model.js';
import { Role } from '../src/modules/auth/role.model.js';
import { Permission } from '../src/modules/auth/permission.model.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { City } from '../src/modules/super-admin/city.model.js';
import { ASM } from '../src/modules/super-admin/asm.model.js';
import { ServiceProvider } from '../src/modules/service-provider/serviceProvider.model.js';
import { ServiceRequest } from '../src/modules/service-requests/serviceRequest.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { ensureAsmPermissions, ASM_PERMISSIONS } from '../src/modules/super-admin/asmArea.js';
import { alertAreaManager } from '../src/modules/partner-warranty/claimDispatch.js';
import { notifyJourney } from '../src/modules/provider-onboarding/onboarding.service.js';
import { awaitPendingDeliveries } from '../src/modules/notifications/notification.service.js';
import { readOtpCode } from './helpers/otp.js';
import { testDbUri } from './helpers/testDb.js';
import { listenOnLoopback, closeServer } from './helpers/loopbackServer.js';

let server, seq = 0;
const ALL = ASM_PERMISSIONS.map(p => p.key);
beforeAll(async () => { await registerAllModels(); await mongoose.connect(testDbUri('asmArea')); await ensureIndexes(); server = await listenOnLoopback(createApp()); }, 60000);
beforeEach(async () => { await awaitPendingDeliveries(); await Promise.all(Object.values(mongoose.models).map(m => m.deleteMany({}))); });
afterAll(async () => { await awaitPendingDeliveries(); await closeServer(server); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

async function login(role, identifier) {
  await request(server).post('/api/v1/auth/login').send({ role, identifier, password: 'password123' }).expect(200);
  return (await request(server).post('/api/v1/auth/otp/verify').send({ role, identifier, code: readOtpCode(identifier) }).expect(200)).body.data.accessToken;
}
async function world() {
  await ensureAsmPermissions();
  const [indore, dewas, ujjain, bhopal] = await City.create(['Indore', 'Dewas', 'Ujjain', 'Bhopal'].map(name => ({ name, state: 'Madhya Pradesh', status: 'Active' })));
  const email = `area-admin-${seq++}@test.local`;
  await User.create({ role: 'super_admin', name: 'NCC Admin', email, passwordHash: await hashPassword('password123'), status: 'Active' });
  return { indore, dewas, ujjain, bhopal, admin: await login('super_admin', email) };
}
const as = (token, method, path, body) => request(server)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body);
async function manager(w, { city, zones = [], permissions = ALL, name = `Manager ${seq}` }) {
  const email = `area-asm-${seq++}@test.local`;
  const res = await as(w.admin, 'post', '/super-admin/asms', { name, email, password: 'password123', city: String(city._id), zones: zones.map(z => String(z._id)), permissions }).expect(201);
  return { ...res.body.data, token: await login('asm', email) };
}
async function partner(city, name) {
  const user = await User.create({ role: 'service_provider', name, phone: `98${String(20000000 + seq++)}`, passwordHash: 'x', status: 'Active' });
  return ServiceProvider.create({ user: user._id, name, phone: user.phone, city: city._id, serviceCityName: city.name, status: 'Active', onboardingPolicyVersion: 0, legacyExemption: { recordedAt: new Date(), reason: 'Existing' }, specs: ['AC'] });
}
const names = res => res.body.data.map(r => r.name).sort();

describe('area manager areas', () => {
  it('has a base city and zones; a city belongs to one manager, so a zone can be handed to a new manager', async () => {
    const w = await world();
    const ravi = await manager(w, { city: w.indore, zones: [w.dewas, w.ujjain, w.indore], name: 'Ravi' });
    expect(ravi.city.name).toBe('Indore');
    expect(ravi.zones.map(z => z.name)).toEqual(['Dewas', 'Ujjain']);

    const clash = await as(w.admin, 'post', '/super-admin/asms', { name: 'Sunil', email: 'sunil@test.local', password: 'password123', city: String(w.dewas._id) }).expect(409);
    expect(clash.body.error.message).toBe("Dewas is already in Ravi's area. Remove it there first.");
    await as(w.admin, 'post', '/super-admin/asms', { name: 'Sunil', email: 'sunil@test.local', password: 'password123', city: String(w.bhopal._id), zones: [String(w.ujjain._id)] }).expect(409);
    await as(w.admin, 'post', '/super-admin/asms', { name: 'Sunil', email: 'sunil@test.local', password: 'password123', city: String(w.bhopal._id), zones: [String(new mongoose.Types.ObjectId())] }).expect(400);

    // Dewas grows: it leaves Ravi's area and gets its own manager.
    await as(w.admin, 'put', `/super-admin/asms/${ravi.id}`, { zones: [String(w.ujjain._id)] }).expect(200);
    const sunil = await manager(w, { city: w.dewas, name: 'Sunil' });
    expect(sunil.city.name).toBe('Dewas');
    const list = (await as(w.admin, 'get', `/super-admin/asms?city=${w.ujjain._id}`).expect(200)).body.data;
    expect(list.map(a => a.name)).toEqual(['Ravi']);
    expect((await as(w.admin, 'get', '/super-admin/asms/permissions').expect(200)).body.data.map(p => p.module)).toEqual(['Service partners', 'Service partners', 'Bookings and brand jobs', 'Bookings and brand jobs', 'Live tracking']);
  });

  it('sees partners, bookings and brand jobs in the base city and every zone, and nothing outside', async () => {
    const w = await world();
    const ravi = await manager(w, { city: w.indore, zones: [w.dewas] });
    const [inBase, inZone, outside] = [await partner(w.indore, 'Indore Partner'), await partner(w.dewas, 'Dewas Partner'), await partner(w.bhopal, 'Bhopal Partner')];
    expect(names(await as(ravi.token, 'get', '/super-admin/service-partners').expect(200))).toEqual(['Dewas Partner', 'Indore Partner']);
    expect(names(await as(ravi.token, 'get', '/super-admin/service-providers').expect(200))).toEqual(['Dewas Partner', 'Indore Partner']);
    await as(ravi.token, 'get', `/super-admin/service-partners/${inZone.id}`).expect(200);
    await as(ravi.token, 'get', `/super-admin/service-partners/${outside.id}`).expect(404);
    await as(ravi.token, 'get', `/super-admin/service-providers/${outside.id}`).expect(404);

    const customer = await User.create({ role: 'customer', name: 'C', phone: '9700000001', passwordHash: 'x' });
    const [ownJob, zoneBrandJob, otherJob] = await ServiceRequest.create([
      { user: customer._id, category: 'AC', zone: 'Indore', status: 'New' },
      { user: customer._id, category: 'AC', zone: 'Dewas', status: 'New', requestMode: 'B2B2C', warranty: 'In Warranty' },
      { user: customer._id, category: 'AC', zone: 'Bhopal', status: 'New' },
    ]);
    const seen = (await as(ravi.token, 'get', '/service-requests').expect(200)).body.data.map(r => r.id).sort();
    expect(seen).toEqual([ownJob.id, zoneBrandJob.id].sort());
    await as(ravi.token, 'get', `/service-requests/${zoneBrandJob.id}`).expect(200);
    await as(ravi.token, 'get', `/service-requests/${otherJob.id}`).expect(403);
    await as(ravi.token, 'get', `/service-requests/${otherJob.id}/assignment-check`).expect(404);
    await as(ravi.token, 'get', `/service-requests/${zoneBrandJob.id}/assignment-check`).expect(200);
    expect(inBase).toBeTruthy();
  });

  it('opens each module only with its permission', async () => {
    const w = await world();
    const viewer = await manager(w, { city: w.indore, permissions: ['techs:view', 'bookings:view'] });
    const none = await manager(w, { city: w.bhopal, permissions: [] });
    const customer = await User.create({ role: 'customer', name: 'C', phone: '9700000002', passwordHash: 'x' });
    const job = await ServiceRequest.create({ user: customer._id, category: 'AC', zone: 'Indore', status: 'New' });
    await as(viewer.token, 'get', '/service-requests').expect(200);
    await as(viewer.token, 'get', `/service-requests/${job.id}/assignment-check`).expect(403);
    await as(viewer.token, 'patch', `/service-requests/${job.id}/assign`, {}).expect(403);
    await as(viewer.token, 'get', '/super-admin/tracking').expect(403);
    await as(viewer.token, 'get', '/super-admin/service-partners').expect(200);
    for (const path of ['/service-requests', '/super-admin/service-partners', '/super-admin/tracking']) await as(none.token, 'get', path).expect(403);
    // Assigning includes seeing the bookings.
    const assigner = await manager(w, { city: w.dewas, permissions: ['bookings:assign', 'tracking:view'] });
    await as(assigner.token, 'get', '/service-requests').expect(200);
    await as(assigner.token, 'get', '/super-admin/tracking').expect(200);
  });

  it('tells the area manager when something in a zone needs them', async () => {
    const w = await world();
    const ravi = await manager(w, { city: w.indore, zones: [w.dewas] });
    const zonePartner = await partner(w.dewas, 'Dewas Partner');
    await notifyJourney(zonePartner, 'New partner application', 'Dewas Partner applied.', { managers: true, partner: false });
    // A brand job in a zone (typed loosely) that found no partner; one outside any area reaches nobody.
    const alert = { jobId: 'NCCJ-1', humanId: 'NCCW-1', brandName: 'LG', productName: 'AC', pincode: '455001', reason: 'No eligible service partner available' };
    expect(await alertAreaManager({ address: { city: ' dewas ' } }, alert)).toBe(true);
    expect(await alertAreaManager({ address: { city: 'Bhopal' } }, alert)).toBe(false);
    await awaitPendingDeliveries();
    const titles = (await Notification.find({ recipient: ravi.user }).lean()).map(n => n.title).sort();
    expect(titles).toEqual(['New partner application', 'Warranty Job Needs Manual Assignment']);
    expect((await Notification.findOne({ recipient: ravi.user, title: /Warranty/ })).cta.route).toBe('/super-admin/assignment');
  });

  it('existing managers keep bookings, assignment and tracking once, and a later removal sticks', async () => {
    await Permission.create([{ key: 'techs:view' }, { key: 'techs:manage' }]);
    const old = await Role.create({ name: 'ASM — Old Manager', scope: 'platform', permissions: await Permission.find({ key: 'techs:view' }).distinct('_id') });
    expect((await ensureAsmPermissions()).granted).toBe(1);
    const keys = async () => (await Role.findById(old._id).populate('permissions')).permissions.map(p => p.key).sort();
    expect(await keys()).toEqual(['bookings:assign', 'bookings:view', 'techs:view', 'tracking:view']);
    await Role.updateOne({ _id: old._id }, { permissions: await Permission.find({ key: 'techs:view' }).distinct('_id') });
    expect((await ensureAsmPermissions()).granted).toBe(0);
    expect(await keys()).toEqual(['techs:view']);
    expect(await ASM.countDocuments()).toBe(0);
  });
});
