// Drives a service partner application through the real API: OTPs, the five
// steps, every document, submission, and (optionally) a full verification.
import request from 'supertest';
import { readOtpCode } from './otp.js';
import { ServiceProvider } from '../../src/modules/service-provider/serviceProvider.model.js';
import { ProviderKitOrder } from '../../src/modules/provider-onboarding/kitOrder.model.js';

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n%test document\n');
let seq = 0;

export const address = city => ({ house: '12', street: 'MG Road', village: '', district: `${city.name} District`, city: city.name, state: city.state || 'Maharashtra', pincode: '452001', landmark: 'Near the park' });

async function proof(server, channel, value) {
  await request(server).post('/api/v1/service-provider/register/otp').send({ channel, value }).expect(200);
  const res = await request(server).post('/api/v1/service-provider/register/otp/verify').send({ channel, value, code: readOtpCode(channel === 'email' ? value.toLowerCase() : value) }).expect(200);
  return res.body.data.proof;
}

/** Registers with basic details only and returns the signed-in session. */
export async function startApplicant(server, { city, categories, phone, email, name = 'Ravi Kumar', password = 'password123', dob = '1992-04-10', expect = 201 } = {}) {
  const n = seq++;
  phone ||= `97${String(Date.now()).slice(-6)}${String(n % 100).padStart(2, '0')}`;
  const phoneProof = await proof(server, 'mobile', phone);
  const res = await request(server).post('/api/v1/service-provider/register/start').send({
    name, fatherName: 'Mohan Kumar', dob, gender: 'Male', phone, phoneProof, ...(email ? { email } : {}),
    cityId: String(city._id), district: `${city.name} District`, pincode: '452001', categories: categories.map(c => String(c._id)), skills: ['Split AC'], password,
  }).expect(expect);
  return { ...res.body.data, phone, email, password };
}

export const partnerApi = (server, token) => (method, path, body) => request(server)[method](`/api/v1/service-provider/application${path}`).set('Authorization', `Bearer ${token}`).send(body);

export function upload(server, token, key, sides) {
  let req = request(server).post(`/api/v1/service-provider/application/documents/${key}`).set('Authorization', `Bearer ${token}`);
  for (const side of sides) req = req.attach(side, side === 'photo' ? PNG : PDF, side === 'photo' ? { filename: 'p.png', contentType: 'image/png' } : { filename: `${key}-${side}.pdf`, contentType: 'application/pdf' });
  return req;
}

/** Fills steps 2–5 and uploads every document. */
export async function completeApplicant(server, session, { city, categories, fieldRole = true, pan, licence, account = '123456789012', submit = true } = {}) {
  const call = partnerApi(server, session.accessToken), n = seq++;
  await upload(server, session.accessToken, 'selfie', ['photo']).expect(200);
  await call('patch', '/steps/2', { currentAddress: address(city), sameAsCurrent: true, cityId: String(city._id), addressProofType: 'Electricity bill' }).expect(200);
  await upload(server, session.accessToken, 'addressProof', ['front']).expect(200);
  const licenceNo = licence || `MP09${String(Date.now()).slice(-9)}${n}`;
  await call('patch', '/steps/3', { aadhaarLast4: '4321', panNumber: pan || `ABCDE${String(1000 + (n % 9000)).padStart(4, '0')}F`, fieldRole, ...(fieldRole ? { licence: { number: licenceNo, vehicleClass: 'MCWG', issueDate: '2015-01-01', expiryDate: '2035-01-01', issuingAuthority: 'RTO Indore' } } : {}) }).expect(200);
  await upload(server, session.accessToken, 'aadhaar', ['front', 'back']).expect(200);
  await upload(server, session.accessToken, 'pan', ['front']).expect(200);
  if (fieldRole) await upload(server, session.accessToken, 'drivingLicence', ['front', 'back']).expect(200);
  await call('patch', '/steps/4', {
    experienceYears: 5, previousCompany: 'Cool Services', qualification: 'ITI Refrigeration', certifications: 'ITI 2012',
    categories: categories.map(c => String(c._id)), productSkills: ['Split AC'], brands: ['LG'], languages: ['Hindi'],
    bank: { holderName: 'Ravi Kumar', bankName: 'State Bank of India', ifsc: 'SBIN0001234', accountNumber: account },
    emergencyContact: { name: 'Sita Devi', relation: 'Mother', phone: '9000000001' },
    references: [{ name: 'Anil Verma', phone: '9000000002', relation: 'Former manager' }],
  }).expect(200);
  await upload(server, session.accessToken, 'bankProof', ['front']).expect(200);
  await call('patch', '/steps/5', { consents: { agreement: true, terms: true, privacy: true, declaration: true } }).expect(200);
  if (submit) await call('post', '/submit').expect(200);
  return (await call('get', '').expect(200)).body.data;
}

export const adminApi = (server, token) => (method, path, body) => request(server)[method](`/api/v1/super-admin/service-partners${path}`).set('Authorization', `Bearer ${token}`).send(body);

/** Step 3 done: a paid onboarding kit whose delivery the partner confirmed. */
export async function receiveKit(providerId) {
  const provider = await ServiceProvider.findById(providerId), n = seq++;
  return ProviderKitOrder.create({ serviceProvider: provider._id, user: provider.user, checkoutKey: `test-kit-${n}`, humanId: `KIT-TEST-${Date.now()}-${n}`, items: [{ kit: provider._id, name: 'Onboarding Kit', price: 799, quantity: 1, qualifiesForOnboarding: true }], recipient: { name: provider.name, phone: provider.phone, house: '12 Test Street', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' }, total: 799, paymentStatus: 'Paid', status: 'ReceiptVerified', receiptVerifiedAt: new Date() });
}

const SOURCES = {
  selfie: 'Compared with ID photo',
  aadhaar: 'UIDAI Secure QR (scanned with the official Aadhaar QR Scanner app)',
  pan: 'Income Tax e-filing PAN verification',
  drivingLicence: 'Parivahan Sarathi DL status check',
  addressProof: 'Original seen in person',
  bankProof: 'Penny drop (₹1 test transfer)',
};
/** Records every check an officer makes, leaving only the final decision. */
export async function verifyAll(server, token, providerId, { approveCategories } = {}) {
  const call = adminApi(server, token);
  let profile = (await call('get', `/${providerId}`).expect(200)).body.data;
  for (const key of Object.keys(SOURCES)) {
    if (key === 'drivingLicence' && profile.application.documents.drivingLicence.status === 'Not Submitted') {
      await call('post', `/${providerId}/documents/drivingLicence`, { action: 'not_applicable', remarks: 'Works at the service centre, no vehicle' }).expect(200);
      continue;
    }
    const details = { holderName: key === 'bankProof' ? profile.application.profile.bank.holderName : profile.account.name, ...(['aadhaar', 'pan', 'drivingLicence'].includes(key) ? { dob: '1992-04-10' } : {}), ...(key === 'drivingLicence' ? { vehicleClass: 'MCWG', expiryDate: '2035-01-01' } : {}) };
    await call('post', `/${providerId}/documents/${key}`, { action: 'verify', source: SOURCES[key], authenticity: 'Genuine', details }).expect(200);
  }
  // Personal details and Address are verified automatically from those documents.
  profile = (await call('get', `/${providerId}`).expect(200)).body.data;
  const approve = approveCategories || profile.application.requestedCategories.map(c => c.id);
  await call('post', `/${providerId}/skills`, { categoryDecisions: profile.application.requestedCategories.map(c => ({ category: c.id, approved: approve.includes(c.id), reason: approve.includes(c.id) ? 'Practical test passed' : 'Needs training' })) }).expect(200);
  // The final approval also needs a passed NCC certificate.
  await ServiceProvider.updateOne({ _id: providerId }, { $push: { certifications: { name: 'Split AC Installation', issuer: 'NCC Academy', date: new Date(), status: 'Verified', certificateId: `NCC-CERT-TEST-${seq++}` } } });
  return (await call('get', `/${providerId}`).expect(200)).body.data;
}
