import request from 'supertest';
import sharp from 'sharp';
import { User } from '../../src/modules/auth/user.model.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';

// NCC Shield / AMC purchases activate only after NCC verifies the product.
// These helpers walk a paid purchase through that verification.

let adminPhone = 9399100000;
export const testPng = () => sharp({ create: { width: 8, height: 8, channels: 3, background: '#3366aa' } }).png().toBuffer();
export const testPdf = () => Buffer.from('%PDF-1.4\n%%EOF');

export async function superAdminAuth() {
  const user = await User.create({ name: 'Plan Checker', phone: String(++adminPhone), email: `checker${adminPhone}@test.invalid`, role: 'super_admin', passwordHash: 'test-only' });
  return { Authorization: `Bearer ${signAccessToken({ sub: user.id, role: 'super_admin' })}` };
}

/** Adds the photos (and invoice for NCC Shield) a purchase still needs, then sends it for review. */
export async function submitForVerification(app, { kind, id, auth, serialNumber = 'SN-TEST-1' }) {
  const base = `/api/v1/warranty-amc/activation/${kind}/${id}`;
  const add = async (docKind, buffer, filename, contentType) => request(app).post(`${base}/documents`).set(auth).field('kind', docKind)
    .attach('file', buffer, { filename, contentType }).expect(200);
  const png = await testPng();
  await add('product', png, 'product.png', 'image/png');
  await add('serial', png, 'serial.png', 'image/png');
  if (kind !== 'amc') await add('invoice', testPdf(), 'invoice.pdf', 'application/pdf');
  return request(app).post(`${base}/submit`).set(auth).send({ serialNumber }).expect(200);
}

export async function approve(app, { kind, id, adminAuth }) {
  const auth = adminAuth || await superAdminAuth();
  return request(app).post(`/api/v1/super-admin/protection-verification/${kind}/${id}/decision`).set(auth).send({ action: 'approve' }).expect(200);
}

/** Paid purchase -> documents -> NCC approval, as one step for tests about later behaviour. */
export async function verifyAndApprove(app, args) {
  await submitForVerification(app, args);
  return approve(app, args);
}
