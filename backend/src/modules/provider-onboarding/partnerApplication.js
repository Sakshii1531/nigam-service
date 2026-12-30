// Rules for the service partner application: which documents exist, what an
// applicant must fill before submitting, and which checks must be complete
// before anyone can approve. Kept free of database calls so the partner app,
// the admin profile, the list and the export all read the same rules.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { env } from '../../config/env.js';

export const DOCUMENTS = {
  selfie: { label: 'Live selfie', sides: ['photo'], step: 3, imageOnly: true },
  addressProof: { label: 'Address proof', sides: ['front'], step: 2 },
  aadhaar: { label: 'Aadhaar', sides: ['front', 'back'], step: 3 },
  pan: { label: 'PAN card', sides: ['front'], step: 3 },
  drivingLicence: { label: 'Driving licence', sides: ['front', 'back'], step: 3, canBeNotApplicable: true },
  bankProof: { label: 'Bank proof', sides: ['front'], step: 4 },
  qualification: { label: 'Qualification certificate', sides: ['front'], step: 4, optional: true, canBeNotApplicable: true },
};
export const DOCUMENT_KEYS = Object.keys(DOCUMENTS);

// Ways an officer can genuinely check an Aadhaar. A photo of the card is not
// one of them: it only becomes "Verified" through one of these.
export const AADHAAR_METHODS = [
  'UIDAI Secure QR (scanned with the official Aadhaar QR Scanner app)',
  'Aadhaar Paperless Offline e-KYC (XML with share code)',
  'DigiLocker Aadhaar',
];
export const VERIFICATION_SOURCES = {
  selfie: ['Compared with ID photo', 'Video call with applicant', 'In-person meeting'],
  aadhaar: AADHAAR_METHODS,
  pan: ['Income Tax e-filing PAN verification', 'NSDL / UTIITSL PAN check', 'DigiLocker PAN', 'Original seen in person'],
  drivingLicence: ['Parivahan Sarathi DL status check', 'DigiLocker driving licence', 'mParivahan app', 'Original seen in person'],
  addressProof: ['Original seen in person', 'Utility provider check', 'Field visit by ASM', 'DigiLocker document'],
  bankProof: ['Penny drop (₹1 test transfer)', 'Cancelled cheque checked', 'Bank statement checked'],
  qualification: ['Original seen in person', 'Issuing institute confirmed', 'DigiLocker document'],
};

export const STATE_LABELS = {
  DRAFT: 'E-KYC pending',
  ASM_REVIEW: 'Pending verification',
  INTERVIEW_SCHEDULED: 'Pending verification',
  CHANGES_REQUESTED: 'Correction required',
  SUPER_ADMIN_REVIEW: 'Ready for final approval',
  APPROVED: 'Approved',
  ASM_REJECTED: 'Rejected',
  SUPER_ADMIN_REJECTED: 'Rejected',
};
export const REVIEW_STATES = ['ASM_REVIEW', 'INTERVIEW_SCHEDULED', 'SUPER_ADMIN_REVIEW'];
export const EDITABLE_STATES = ['DRAFT', 'CHANGES_REQUESTED'];
export const REJECTED_STATES = ['ASM_REJECTED', 'SUPER_ADMIN_REJECTED'];

/** The one status shown in lists, cards and exports. */
export function partnerStatusOf(provider, app) {
  if (app?.state === 'DRAFT') return 'Incomplete';
  if (REJECTED_STATES.includes(app?.state)) return 'Rejected';
  if (app && app.state !== 'APPROVED') return 'Pending';
  if (provider?.status === 'Active') return 'Active';
  if (provider?.status === 'Inactive') return 'Inactive';
  return 'Pending';
}

const normaliseName = value => String(value || '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
/** Same person if every word of the shorter name appears in the longer one ("Ravi Kumar" vs "Ravi Kumar Sharma"). */
export function nameMatch(a, b) {
  const x = normaliseName(a).split(' ').filter(Boolean), y = normaliseName(b).split(' ').filter(Boolean);
  if (!x.length || !y.length) return 'Not checked';
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every(word => long.includes(word)) ? 'Match' : 'Mismatch';
}
const day = value => (value ? new Date(value).toISOString().slice(0, 10) : '');
export function dobMatch(a, b) { return !a || !b ? 'Not checked' : day(a) === day(b) ? 'Match' : 'Mismatch'; }

export function ageOn(dob, now = new Date()) {
  const d = new Date(dob);
  let age = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) age--;
  return age;
}

const filled = value => (typeof value === 'string' ? value.trim().length > 0 : value != null);
const hasFiles = (app, key) => DOCUMENTS[key].sides.every(side => app.documents?.[key]?.files?.some(f => f.side === side && f.ref));
export const licenceRequired = app => app.profile?.fieldRole !== false;
// House and street are optional: many village addresses have neither.
function addressComplete(a) { return a && ['city', 'district', 'state', 'pincode'].every(k => filled(a[k])) && /^\d{6}$/.test(a.pincode); }

/** What the applicant still has to fill before they can submit, by step. */
export function missingForSubmit(app, provider) {
  const p = app.profile || {}, missing = [];
  const need = (step, ok, label) => { if (!ok) missing.push({ step, label }); };
  need(1, filled(provider.name), 'Full name');
  need(1, p.dob && ageOn(p.dob) >= 18, 'Date of birth (you must be 18 or older)');
  need(1, filled(p.gender), 'Gender');
  need(1, p.mobileVerifiedAt, 'Mobile number verified by OTP');
  // Email is optional; one that was given must be confirmed.
  if (provider.email) need(1, p.emailVerifiedAt, 'Email address verified by OTP (or remove it)');
  need(2, addressComplete(p.currentAddress), 'Current address');
  need(2, p.sameAsCurrent || addressComplete(p.permanentAddress), 'Permanent address');
  need(2, provider.city || filled(p.waitingForCity?.city), 'Operating city');
  need(2, hasFiles(app, 'addressProof') && filled(app.documents?.addressProof?.details?.proofType), 'Address proof');
  need(3, /^\d{4}$/.test(app.documents?.aadhaar?.details?.aadhaarLast4 || ''), 'Last 4 digits of Aadhaar');
  need(3, hasFiles(app, 'aadhaar'), 'Aadhaar front and back');
  need(3, hasFiles(app, 'selfie'), 'Live selfie');
  need(3, filled(app.panNumber), 'PAN number');
  need(3, hasFiles(app, 'pan'), 'PAN card');
  if (licenceRequired(app)) {
    const dl = app.documents?.drivingLicence?.details || {};
    need(3, filled(app.licenceNumber), 'Driving licence number');
    need(3, filled(dl.vehicleClass) && dl.expiryDate, 'Driving licence vehicle class and expiry date');
    need(3, hasFiles(app, 'drivingLicence'), 'Driving licence front and back');
  }
  need(4, p.experienceYears != null, 'Total work experience');
  need(4, filled(p.qualification), 'Technical qualification');
  need(4, app.requestedCategories?.length > 0, 'At least one service category');
  need(4, p.languages?.length > 0, 'Languages known');
  need(4, filled(p.bank?.holderName) && filled(p.bank?.bankName) && filled(p.bank?.ifsc) && filled(p.bank?.accountLast4), 'Bank account details');
  need(4, hasFiles(app, 'bankProof'), 'Bank proof (cancelled cheque or passbook)');
  need(4, filled(p.emergencyContact?.name) && /^\d{10}$/.test(p.emergencyContact?.phone || ''), 'Emergency contact');
  need(4, p.references?.length > 0, 'At least one reference');
  const c = p.consents || {};
  need(5, c.agreement && c.terms && c.privacy && c.declaration, 'Partner agreement, terms, privacy consent and declaration');
  return missing;
}

const docOk = (app, key) => app.documents?.[key]?.status === 'Verified';
export const licenceExpired = app => {
  const expiry = app.documents?.drivingLicence?.details?.expiryDate;
  return Boolean(expiry) && new Date(expiry) < new Date();
};

/** Every mandatory check. Final approval is refused until all are done. */
export function approvalChecks(app, { certified = false, hasEmail = true, kit = { received: false, status: 'Not ordered' } } = {}) {
  const p = app.profile || {}, c = p.consents || {}, docs = app.documents || {};
  const requested = (app.requestedCategories || []).map(String);
  const decided = new Set((app.categoryDecisions || []).map(d => String(d.category)));
  const dlStatus = docs.drivingLicence?.status;
  const status = key => docs[key]?.status || 'Not Submitted';
  return [
    { key: 'personal', label: 'Personal details', done: app.checks?.personal?.status === 'Verified', status: app.checks?.personal?.status || 'Pending' },
    { key: 'mobile', label: 'Mobile OTP', done: Boolean(p.mobileVerifiedAt), status: p.mobileVerifiedAt ? 'Verified' : 'Pending' },
    { key: 'email', label: 'Email OTP', done: Boolean(p.emailVerifiedAt) || !hasEmail, status: p.emailVerifiedAt ? 'Verified' : hasEmail ? 'Pending' : 'Not provided' },
    { key: 'selfie', label: 'Live selfie', done: docOk(app, 'selfie'), status: status('selfie') },
    { key: 'aadhaar', label: 'Aadhaar', done: docOk(app, 'aadhaar'), status: status('aadhaar') },
    { key: 'pan', label: 'PAN', done: docOk(app, 'pan'), status: status('pan') },
    { key: 'address', label: 'Address and address proof', done: app.checks?.address?.status === 'Verified' && docOk(app, 'addressProof'), status: app.checks?.address?.status === 'Verified' ? status('addressProof') : app.checks?.address?.status || 'Pending' },
    { key: 'drivingLicence', label: 'Driving licence', done: !licenceRequired(app) || dlStatus === 'Not Applicable' || (dlStatus === 'Verified' && !licenceExpired(app)), status: !licenceRequired(app) ? 'Not Applicable' : dlStatus === 'Verified' && licenceExpired(app) ? 'Expired' : status('drivingLicence') },
    { key: 'bank', label: 'Bank account', done: docOk(app, 'bankProof'), status: status('bankProof') },
    { key: 'agreement', label: 'Agreement and consent', done: Boolean(c.agreement && c.terms && c.privacy && c.declaration), status: c.agreement && c.terms && c.privacy && c.declaration ? 'Accepted' : 'Pending' },
    { key: 'kit', label: 'Partner kit received', done: kit.received, status: kit.status },
    { key: 'skills', label: 'Skills and service categories', done: requested.length > 0 && requested.every(id => decided.has(id)) && (app.approvedCategories || []).length > 0, status: !decided.size ? 'Pending' : (app.approvedCategories || []).length ? 'Verified' : 'Rejected' },
    { key: 'certification', label: 'NCC skill certification', done: certified, status: certified ? 'Verified' : 'Pending' },
  ];
}

/** At least one approved NCC Academy certificate (from a passed skill test). */
export const hasCertification = provider => (provider?.certifications || []).some(c => c.certificateId && c.status === 'Verified');

const EKYC_CHECKS = ['personal', 'mobile', 'email', 'selfie', 'aadhaar', 'pan', 'address', 'drivingLicence', 'bank', 'agreement'];
/** Where the partner is with E-KYC, for the follow-up lists. */
export function ekycStatus(app, provider) {
  if (!app) return 'Not required';
  if (REJECTED_STATES.includes(app.state)) return 'Rejected';
  if (['SUPER_ADMIN_REVIEW', 'APPROVED'].includes(app.state)) return 'Verified';
  if (app.state === 'CHANGES_REQUESTED') return 'Correction needed';
  if (app.state === 'DRAFT') return (app.step || 1) > 1 || DOCUMENT_KEYS.some(k => app.documents?.[k]?.files?.length) ? 'In progress' : 'Not started';
  const checks = approvalChecks(app, { hasEmail: Boolean(provider?.email) }).filter(c => EKYC_CHECKS.includes(c.key));
  if (checks.every(c => c.done)) return 'Verified';
  return DOCUMENT_KEYS.some(k => ['Under Review', 'Verified', 'Rejected', 'Re-upload Required'].includes(app.documents?.[k]?.status)) ? 'Under verification' : 'Submitted';
}

/** Step 3: the kit can be ordered once NCC has verified the E-KYC, before final approval. */
export const canOrderKit = (app, provider) => ekycStatus(app, provider) === 'Verified';

/** Aadhaar + PAN together — the "KYC status" column of the export. */
export function kycStatus(app) {
  const a = app?.documents?.aadhaar?.status, p = app?.documents?.pan?.status;
  if (!a && !p) return 'Not submitted';
  if (a === 'Verified' && p === 'Verified') return 'Verified';
  if ([a, p].includes('Rejected')) return 'Rejected';
  if ([a, p].includes('Re-upload Required')) return 'Re-upload required';
  if ([a, p].every(s => !s || s === 'Not Submitted')) return 'Not submitted';
  return 'Pending';
}
export function skillStatus(app) {
  if (!app?.categoryDecisions?.length) return app?.requestedCategories?.length ? 'Pending' : 'Not submitted';
  return app.approvedCategories?.length ? 'Verified' : 'Not approved';
}

// Bank account numbers are encrypted at rest; lists, profiles and exports only
// ever show the last four digits.
const key = () => createHash('sha256').update(process.env.PROVIDER_KYC_KEY || env.jwt.accessSecret).digest();
export function encryptAccount(number) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(number)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}
export function decryptAccount(value) {
  if (!value) return '';
  const raw = Buffer.from(value, 'base64'), decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString();
}
export const accountHash = number => createHmac('sha256', key()).update(String(number).replace(/\s/g, '')).digest('hex');
export const maskAccount = last4 => (last4 ? `XXXXXX${last4}` : '');
