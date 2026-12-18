// Settings → Sidebar: Super Admins save how the sidebar menu is arranged.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from '@jest/globals';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { registerAllModels } from '../src/config/registerModels.js';
import { ensureIndexes } from '../src/config/db.js';
import { User } from '../src/modules/auth/user.model.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { issueSession } from '../src/modules/auth/auth.service.js';
import { AuditLog } from '../src/modules/super-admin/auditLog.model.js';
import { testDbUri } from './helpers/testDb.js';
import { listenOnLoopback, closeServer } from './helpers/loopbackServer.js';

let server;
beforeAll(async () => { await registerAllModels(); await mongoose.connect(testDbUri('sidebarLayout')); await ensureIndexes(); server = await listenOnLoopback(createApp()); }, 60000);
beforeEach(async () => { await Promise.all(Object.values(mongoose.models).map((m) => m.deleteMany({}))); });
afterAll(async () => { await closeServer(server); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const URL = '/api/v1/super-admin/settings/sidebar-layout';
async function session(role, extra = {}) {
  const user = await User.create({ role, name: `${role} user`, email: `${role}-${Date.now()}@test.local`, passwordHash: await hashPassword('password123'), status: 'Active', ...extra });
  return { user, auth: { Authorization: `Bearer ${(await issueSession(user)).accessToken}` } };
}
const layout = {
  sections: [
    { id: 'top', label: '', items: ['/super-admin/dashboard'] },
    { id: 'c-daily', label: 'Daily work', items: ['/super-admin/requests', '/super-admin/warranty-verification'] },
    { id: 'system', label: 'SYSTEM', items: ['/super-admin/settings'] },
  ],
};

describe('sidebar layout', () => {
  it('saves, returns and resets the arrangement for every Super Admin, with an audit entry', async () => {
    const a = await session('super_admin'), b = await session('super_admin');
    expect((await request(server).get(URL).set(a.auth).expect(200)).body.data).toBeNull();
    const saved = (await request(server).put(URL).set(a.auth).send({ layout }).expect(200)).body.data;
    expect(saved.sections[1]).toEqual({ id: 'c-daily', label: 'Daily work', items: ['/super-admin/requests', '/super-admin/warranty-verification'] });
    // Another Super Admin sees the same menu.
    expect((await request(server).get(URL).set(b.auth).expect(200)).body.data).toEqual(saved);
    expect(await AuditLog.countDocuments({ action: 'Sidebar menu rearranged', user: a.user._id })).toBe(1);
    // Saving other settings leaves the menu alone.
    await request(server).put('/api/v1/super-admin/settings').set(a.auth).send({ supportEmail: 'help@ncc.test' }).expect(200);
    expect((await request(server).get(URL).set(b.auth).expect(200)).body.data).toEqual(saved);

    expect((await request(server).put(URL).set(b.auth).send({ layout: null }).expect(200)).body.data).toBeNull();
    expect((await request(server).get(URL).set(a.auth).expect(200)).body.data).toBeNull();
    expect(await AuditLog.countDocuments({ action: 'Sidebar menu reset to default' })).toBe(1);
  });

  it('refuses broken layouts and other roles', async () => {
    const a = await session('super_admin');
    const bad = (sections) => request(server).put(URL).set(a.auth).send({ layout: { sections } }).expect(400);
    // A link in two categories, two categories with one id, a link outside the panel, an odd id, no categories.
    await bad([{ id: 'one', label: 'One', items: ['/super-admin/requests'] }, { id: 'two', label: 'Two', items: ['/super-admin/requests'] }]);
    await bad([{ id: 'one', label: 'One', items: [] }, { id: 'one', label: 'Again', items: [] }]);
    await bad([{ id: 'one', label: 'One', items: ['https://evil.example/'] }]);
    await bad([{ id: 'Not Valid!', label: 'One', items: [] }]);
    await bad([]);
    await bad([{ id: 'one', label: 'x'.repeat(41), items: [] }]);
    await request(server).put(URL).set(a.auth).send({ layout: { sections: layout.sections, extra: 1 } }).expect(400);

    const asm = await session('asm');
    await request(server).get(URL).set(asm.auth).expect(403);
    await request(server).put(URL).set(asm.auth).send({ layout }).expect(403);
    await request(server).get(URL).expect(401);
  });
});
