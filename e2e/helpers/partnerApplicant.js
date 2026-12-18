// Creates and completes a service partner application through the real API,
// for browser tests that start after registration.
import { expect } from '@playwright/test';

export const API = 'http://localhost:4111/api/v1';
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n%e2e document\n');

export async function call(request, method, path, token, data) {
  const response = await request[method](`${API}${path}`, { headers: { Authorization: `Bearer ${token || ''}` }, ...(data ? { data } : {}) });
  const result = await response.json();
  expect(response.ok(), JSON.stringify(result.error)).toBe(true);
  return result.data;
}
export const lastOtp = async (request, identifier) => (await (await request.get(`${API}/_dev/last-otp/${encodeURIComponent(identifier)}`)).json()).data.code;
export const uniquePhone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

async function proof(request, channel, value) {
  await call(request, 'post', '/service-provider/register/otp', '', { channel, value });
  return (await call(request, 'post', '/service-provider/register/otp/verify', '', { channel, value, code: await lastOtp(request, value.toLowerCase()) })).proof;
}

/** Registration (basic details only) through the API: returns the partner's session. */
export async function startApplicant(request, { city, categories, name = 'Ravi Kumar', phone = uniquePhone() } = {}) {
  const response = await request.post(`${API}/service-provider/register/start`, { data: {
    name, fatherName: 'Mohan Kumar', dob: '1992-04-10', gender: 'Male', phone, password: 'password123',
    phoneProof: await proof(request, 'mobile', phone),
    cityId: city.id, district: `${city.name} District`, pincode: '452001', categories: categories.map(c => c.id),
  } });
  const result = await response.json();
  expect(response.status(), JSON.stringify(result.error)).toBe(201);
  return { ...result.data, phone };
}

async function upload(request, token, key, sides) {
  const multipart = Object.fromEntries(sides.map(side => [side, side === 'photo' ? { name: 'p.png', mimeType: 'image/png', buffer: PNG } : { name: `${key}-${side}.pdf`, mimeType: 'application/pdf', buffer: PDF }]));
  const response = await request.post(`${API}/service-provider/application/documents/${key}`, { headers: { Authorization: `Bearer ${token}` }, multipart });
  expect(response.ok(), await response.text()).toBe(true);
}

/** Steps 2–5 and every document, then submit. */
export async function completeApplicant(request, session, { city, categories, submit = true }) {
  const t = session.accessToken, n = session.phone.slice(-4);
  await upload(request, t, 'selfie', ['photo']);
  await call(request, 'patch', '/service-provider/application/steps/2', t, { currentAddress: { house: '12', street: 'MG Road', village: '', district: `${city.name} District`, city: city.name, state: city.state, pincode: '452001', landmark: '' }, sameAsCurrent: true, cityId: city.id, addressProofType: 'Electricity bill' });
  await upload(request, t, 'addressProof', ['front']);
  await call(request, 'patch', '/service-provider/application/steps/3', t, { aadhaarLast4: '4321', panNumber: `ABCDE${n}F`, fieldRole: true, licence: { number: `MP09${session.phone}`, vehicleClass: 'MCWG', issueDate: '2015-01-01', expiryDate: '2035-01-01', issuingAuthority: 'RTO' } });
  for (const [key, sides] of [['aadhaar', ['front', 'back']], ['pan', ['front']], ['drivingLicence', ['front', 'back']]]) await upload(request, t, key, sides);
  await call(request, 'patch', '/service-provider/application/steps/4', t, { experienceYears: 5, previousCompany: 'Cool Services', qualification: 'ITI', certifications: '', categories: categories.map(c => c.id), productSkills: [], brands: [], languages: ['Hindi'], bank: { holderName: 'Ravi Kumar', bankName: 'State Bank of India', ifsc: 'SBIN0001234', accountNumber: '123456789012' }, emergencyContact: { name: 'Sita Devi', relation: 'Mother', phone: '9000000001' }, references: [{ name: 'Anil Verma', phone: '9000000002', relation: 'Manager' }] });
  await upload(request, t, 'bankProof', ['front']);
  await call(request, 'patch', '/service-provider/application/steps/5', t, { consents: { agreement: true, terms: true, privacy: true, declaration: true } });
  if (submit) await call(request, 'post', '/service-provider/application/submit', t);
  return call(request, 'get', '/service-provider/application', t);
}

const SOURCES = { selfie: 'Compared with ID photo', aadhaar: 'UIDAI Secure QR (scanned with the official Aadhaar QR Scanner app)', pan: 'Income Tax e-filing PAN verification', drivingLicence: 'Parivahan Sarathi DL status check', addressProof: 'Original seen in person', bankProof: 'Penny drop (₹1 test transfer)' };
/** Every officer check except the final decision. */
export async function verifyAll(request, token, id, { approve } = {}) {
  let profile = await call(request, 'get', `/super-admin/service-partners/${id}`, token);
  for (const key of Object.keys(SOURCES)) {
    if (profile.application.documents[key].status === 'Verified') continue;
    const details = { holderName: key === 'bankProof' ? profile.application.profile.bank.holderName : profile.account.name, ...(['aadhaar', 'pan', 'drivingLicence'].includes(key) ? { dob: '1992-04-10' } : {}), ...(key === 'drivingLicence' ? { vehicleClass: 'MCWG', expiryDate: '2035-01-01' } : {}) };
    await call(request, 'post', `/super-admin/service-partners/${id}/documents/${key}`, token, { action: 'verify', source: SOURCES[key], authenticity: 'Genuine', details });
  }
  for (const check of ['personal', 'address']) await call(request, 'post', `/super-admin/service-partners/${id}/checks/${check}`, token, { action: 'verify' });
  profile = await call(request, 'get', `/super-admin/service-partners/${id}`, token);
  const ok = approve || profile.application.requestedCategories.map(c => c.id);
  await call(request, 'post', `/super-admin/service-partners/${id}/skills`, token, { categoryDecisions: profile.application.requestedCategories.map(c => ({ category: c.id, approved: ok.includes(c.id), reason: ok.includes(c.id) ? 'Practical test passed' : 'Needs training' })) });
  await request.post(`${API}/_dev/certify-partner/${id}`); // final approval needs an NCC certificate
  return call(request, 'get', `/super-admin/service-partners/${id}`, token);
}
