// The service partner application, from the first registration step to final
// approval. One master record per partner: the ServiceProvider (who they are
// once approved) plus its ProviderOnboarding (the application, its documents
// and every decision on it). Nothing here is a second copy of either.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { ProviderOnboarding } from './onboarding.model.js';
import { ProviderKitOrder } from './kitOrder.model.js';
import { Category } from '../catalog/category.model.js';
import { ASM } from '../super-admin/asm.model.js';
import { City } from '../super-admin/city.model.js';
import { User } from '../auth/user.model.js';
import { hashPassword } from '../auth/password.js';
import { initiateOtp, consumeOtp, issueSession, resendOtp, verifyLoginOtp } from '../auth/auth.service.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { runInTransaction } from '../../utils/transaction.js';
import { logAudit } from '../shared/auditLog.js';
import { generateHumanId } from '../shared/idGenerator.js';
import { ID_PREFIXES, ROLES } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { storePrivateKyc, removePrivateKyc, privateKycLink } from './kycStorage.js';
import { eligibilityFor, onboardingKit, resolveRequestedCategories, workingCategories } from './eligibility.service.js';
import { notifyJourney, scopedProvider } from './onboarding.service.js';
import { sendSms } from '../notifications/providers/sms.provider.js';
import { emit as emitNotification } from '../notifications/notification.service.js';
import { activeCityFor, recordInterest } from '../super-admin/cityInterest.service.js';
import { CityInterest } from '../super-admin/cityInterest.model.js';
import { SkillAssessment } from '../service-provider/skillAssessment.model.js';
import {
  DOCUMENTS, VERIFICATION_SOURCES, AADHAAR_METHODS, STATE_LABELS, REVIEW_STATES, EDITABLE_STATES, REJECTED_STATES,
  partnerStatusOf, nameMatch, dobMatch, ageOn, missingForSubmit, approvalChecks, licenceRequired, licenceExpired,
  kycStatus, skillStatus, encryptAccount, decryptAccount, accountHash, maskAccount, hasCertification, ekycStatus, canOrderKit,
} from './partnerApplication.js';
import { POLICE_BASE_EXPR, policeMatch, policeView } from './policeVerification.js';
import { adminPolice } from './policeVerification.service.js';
import { areaOfUser, asmForCity, asmsByCity, partnerInArea, cityIdsOf } from '../super-admin/asmArea.js';
import { resolveStaffArea } from '../super-admin/staffScope.js';

const ROLE = ROLES.SERVICE_PROVIDER;
const PURPOSE = 'partner_contact';
const CONSENT_VERSION = 'NCC-PARTNER-2026-12';
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const idOf = v => String(v?._id || v || '');

// ── Contact verification ────────────────────────────────────────────────────
// Each OTP is checked the moment the applicant types it. What comes back is a
// short-lived signed proof, so step 1 can be submitted without re-entering
// codes and a code is never accepted twice.
const proofKey = () => createHmac('sha256', env.jwt.accessSecret).update('partner-contact-proof').digest();
const sign = text => createHmac('sha256', proofKey()).update(text).digest('hex');
function contactProof(identifier) { const expires = Date.now() + 30 * 60 * 1000; return `${expires}.${sign(`${identifier}|${expires}`)}`; }
function checkProof(identifier, proof, label) {
  const [expires, mac] = String(proof || '').split('.');
  const expected = sign(`${identifier}|${expires}`);
  const ok = mac && mac.length === expected.length && timingSafeEqual(Buffer.from(mac), Buffer.from(expected)) && Number(expires) > Date.now();
  if (!ok) throw new ApiError(400, `Verify your ${label} with the OTP again`);
}
const contactOf = (channel, value) => (channel === 'mobile' ? String(value).trim() : String(value).trim().toLowerCase());
async function assertContactFree(channel, identifier, exceptUser = null) {
  const query = { role: ROLE, ...(channel === 'mobile' ? { phone: identifier } : { email: identifier }), ...(exceptUser ? { _id: { $ne: exceptUser } } : {}) };
  if (await User.exists(query)) throw new ApiError(409, channel === 'mobile' ? 'A partner account already uses this mobile number. Sign in to continue your application.' : 'A partner account already uses this email address.');
}
export async function sendContactOtp({ channel, value }) {
  const identifier = contactOf(channel, value);
  await assertContactFree(channel, identifier);
  return initiateOtp({ role: ROLE, identifier, purpose: PURPOSE });
}
export async function verifyContactOtp({ channel, value, code }) {
  const identifier = contactOf(channel, value);
  await consumeOtp({ role: ROLE, identifier, code, purpose: PURPOSE });
  return { proof: contactProof(identifier) };
}
/** A signed-in applicant verifying their mobile, or adding/changing and verifying an email. */
export async function sendOwnContactOtp(provider, { channel, value }) {
  const identifier = channel === 'mobile' ? provider.phone : contactOf('email', value || provider.email || '');
  if (!identifier) throw new ApiError(400, 'Enter an email address');
  if (channel === 'email') await assertContactFree('email', identifier, provider.user);
  return initiateOtp({ role: ROLE, identifier, purpose: PURPOSE });
}
export async function confirmOwnContact(provider, actor, { channel, value, code }) {
  const identifier = channel === 'mobile' ? provider.phone : contactOf('email', value || provider.email || '');
  if (channel === 'email') await assertContactFree('email', identifier, provider.user);
  await consumeOtp({ role: ROLE, identifier, code, purpose: PURPOSE });
  await runInTransaction(async session => {
    const app = await ProviderOnboarding.findOne({ serviceProvider: provider._id }).session(session);
    if (!app) throw new ApiError(404, 'Application not found');
    if (channel === 'mobile') app.profile.mobileVerifiedAt = new Date();
    else {
      app.profile.emailVerifiedAt = new Date();
      await ServiceProvider.updateOne({ _id: provider._id }, { $set: { email: identifier } }, { session });
      await User.updateOne({ _id: provider.user }, { $set: { email: identifier } }, { session });
    }
    app.events.push({ action: `${channel}.verified`, actor: actor.id, actorRole: actor.role, message: `${channel === 'mobile' ? 'Mobile number' : 'Email address'} verified by OTP` });
    await app.save({ session });
  }, { required: true });
  return getOwnApplication(provider._id);
}

// ── Joining: mobile number and OTP, then straight into E-KYC ───────────────
// One screen for everyone: a new number becomes a new partner account, a known
// number simply signs in. No password is needed; partners sign in by OTP.
const partnerUserByPhone = phone => User.findOne({ role: ROLE, phone });
export async function sendMobileOtp({ phone }) {
  const identifier = contactOf('mobile', phone);
  if (await partnerUserByPhone(identifier)) return { ...(await resendOtp({ role: ROLE, identifier, purpose: 'login' })), existing: true };
  return { ...(await initiateOtp({ role: ROLE, identifier, purpose: PURPOSE })), existing: false };
}
export async function verifyMobileOtp({ phone, code }) {
  const identifier = contactOf('mobile', phone);
  if (await partnerUserByPhone(identifier)) return { ...(await verifyLoginOtp({ role: ROLE, identifier, code })), existing: true };
  await consumeOtp({ role: ROLE, identifier, code, purpose: PURPOSE });
  return { ...(await startApplication({ phone: identifier, phoneProof: contactProof(identifier) })), existing: false };
}

// Creates the account. Only the verified mobile number is required; older app
// versions and NCC staff may also send the basic details, city and password.
// Until the partner fills step 1 their name is a placeholder NCC staff can
// recognise ("New partner 3210").
export async function startApplication(input) {
  const phone = contactOf('mobile', input.phone), email = input.email ? contactOf('email', input.email) : undefined;
  checkProof(phone, input.phoneProof, 'mobile number');
  if (input.dob && ageOn(input.dob) < 18) throw new ApiError(400, 'You must be 18 or older to register');
  await assertContactFree('mobile', phone);
  if (email) await assertContactFree('email', email);
  const city = input.cityId ? await City.findOne({ _id: input.cityId, status: 'Active' }) : null;
  if (input.cityId && !city) throw new ApiError(400, 'Choose an active city');
  const categories = input.categories?.length ? await resolveRequestedCategories(input.categories) : [];
  const applicationId = await generateHumanId(ID_PREFIXES.APPLICATION);
  // Partners sign in by OTP. Without a chosen password the account gets an unusable random one
  // (the user model requires a hash); 'Forgot password' can still set a real one later.
  const passwordHash = await hashPassword(input.password || randomBytes(32).toString('hex'));
  const name = input.name || `New partner ${phone.slice(-4)}`;
  const now = new Date();
  const area = city ? { city: city._id, serviceCityName: city.name, serviceStateName: city.state || input.state || '' } : {};
  let user, provider;
  try {
    ({ user, provider } = await runInTransaction(async session => {
      const [created] = await User.create([{ role: ROLE, name, phone, ...(email ? { email } : {}), passwordHash, status: 'Active' }], { session });
      const [sp] = await ServiceProvider.create([{ user: created._id, name, phone, ...(email ? { email } : {}), ...area, specs: [], approvedCategoryIds: [], onboardingPolicyVersion: 1, status: 'Pending', availability: 'Offline' }], { session });
      await ProviderOnboarding.create([{
        serviceProvider: sp._id, state: 'DRAFT', applicationId, step: 1,
        requestedCategories: categories.map(c => c._id),
        profile: {
          ...(input.name ? { detailsGivenAt: now } : {}),
          fatherName: input.fatherName || undefined, dob: input.dob || undefined, gender: input.gender || undefined, mobileVerifiedAt: now,
          ...(city ? { currentAddress: { city: city.name, district: input.district, state: city.state || input.state || '', pincode: input.pincode } } : {}),
          productSkills: input.skills || [],
        },
        ekyc: { requestCount: 1, lastRequestAt: now, requests: [{ at: now, channel: 'auto', message: 'Sent automatically after registration' }] },
        events: [{ action: 'application.started', actor: created._id, actorRole: ROLE, message: 'Registered. Mobile verified by OTP. E-KYC requested.' }],
      }], { session });
      return { user: created, provider: sp };
    }, { required: true }));
  } catch (err) {
    if (err?.code === 11000) throw new ApiError(409, 'A partner account already uses this mobile number or email');
    throw err;
  }
  await sendEkycRequest(provider, 'Welcome to NCC! Complete your E-KYC to start receiving jobs.');
  return issueSession(user);
}

// The request a partner receives: in the app, as a push, and by SMS.
async function sendEkycRequest(provider, message) {
  await notifyJourney(provider, 'Complete your E-KYC', message);
  await sendSms({ to: provider.phone, body: `Nigam Care: ${message} Open the NCC Partner app and tap Complete E-KYC.` }).catch(err => console.warn('[ekyc] SMS failed:', err.message));
}

/**
 * The partner lives where NCC does not work yet: keep their address, mark the
 * application as waiting for that city, and tell Super Admins. Reminders stop
 * until NCC starts there (or the partner picks a city NCC serves).
 */
export async function waitForCity(providerId, actor, { currentAddress }) {
  const served = await activeCityFor(currentAddress);
  if (served) throw new ApiError(409, `NCC already works in ${served.name}. Choose it as your working city.`);
  let provider;
  await runInTransaction(async session => {
    const records = await ownRecords(providerId, session);
    provider = records.provider;
    const { app } = records, p = app.profile;
    if (!EDITABLE_STATES.includes(app.state)) throw new ApiError(409, 'NCC is reviewing your application. You can change it only if NCC asks for a correction.');
    if (provider.city) throw new ApiError(409, `Your working city is ${provider.serviceCityName}. Contact NCC support to change it.`);
    p.currentAddress = currentAddress;
    if (p.sameAsCurrent !== false) { p.sameAsCurrent = true; p.permanentAddress = currentAddress; }
    p.waitingForCity = { city: currentAddress.city, state: currentAddress.state, at: new Date() };
    app.events.push({ action: 'city.waitlist', at: new Date(), actor: actor.id, actorRole: actor.role, message: `Asked for NCC in ${currentAddress.city}, ${currentAddress.state}` });
    await app.save({ session });
  });
  await recordInterest({ kind: 'partner', user: provider.user, serviceProvider: provider._id, name: /^New partner \d{4}$/.test(provider.name) ? '' : provider.name, phone: provider.phone, address: currentAddress });
  return getOwnApplication(providerId);
}

// ── Steps 2–5 and documents (the applicant) ─────────────────────────────────
async function ownRecords(providerId, session = null) {
  const provider = await ServiceProvider.findById(providerId).session(session);
  const app = await ProviderOnboarding.findOne({ serviceProvider: providerId }).session(session);
  if (!provider || !app) throw new ApiError(404, 'Application not found');
  return { provider, app };
}
const sameDay = (a, b) => (a ? new Date(a).toISOString().slice(0, 10) : '') === (b ? new Date(b).toISOString().slice(0, 10) : '');
function reopenDocument(app, key, why, actor) {
  const doc = app.documents[key];
  if (!doc || !['Verified', 'Under Review'].includes(doc.status)) return;
  doc.status = 'Submitted';
  doc.verifiedAt = undefined; doc.verifiedBy = undefined; doc.verifiedByName = undefined;
  doc.history.push({ status: 'Submitted', note: why, by: actor.id, byRole: actor.role });
}
function reopenCheck(app, key, why) { if (app.checks[key]?.status !== 'Pending') app.checks[key] = { status: 'Pending', note: why }; }

/**
 * Personal details and Address follow the documents that prove them, so the
 * officer does not verify them separately: Personal is verified once the
 * selfie and the Aadhaar or PAN are verified with the name and date of birth
 * matching; Address once the address proof is verified. If one of those
 * documents fails later, an automatic tick is withdrawn. A check an officer
 * set by hand is left alone.
 */
function syncAutoChecks(app) {
  const docs = app.documents, ok = k => docs[k]?.status === 'Verified';
  const matched = k => ok(k) && docs[k].nameMatch === 'Match' && docs[k].dobMatch === 'Match';
  const rules = {
    personal: [ok('selfie') && (matched('aadhaar') || matched('pan')), `Automatically: selfie and ${matched('aadhaar') ? 'Aadhaar' : 'PAN'} verified, name and date of birth match`],
    address: [ok('addressProof'), 'Automatically: address proof verified'],
  };
  const changes = [];
  for (const [key, [proven, note]] of Object.entries(rules)) {
    const check = app.checks[key] || {};
    if (proven && (check.status || 'Pending') === 'Pending') {
      app.checks[key] = { status: 'Verified', note, auto: true, byName: 'NCC system', at: new Date() };
      changes.push(`${key === 'personal' ? 'Personal details' : 'Address'} verified automatically`);
    } else if (!proven && check.auto && check.status === 'Verified') {
      app.checks[key] = { status: 'Pending', note: 'A document behind the automatic check is no longer verified' };
      changes.push(`${key === 'personal' ? 'Personal details' : 'Address'} check reopened`);
    }
  }
  for (const message of changes) app.events.push({ action: 'check.auto', actorName: 'NCC system', message });
}

export async function saveStep(providerId, actor, step, body) {
  let pendingInterest = null;
  await runInTransaction(async session => {
    const { provider, app } = await ownRecords(providerId, session);
    if (!EDITABLE_STATES.includes(app.state)) throw new ApiError(409, 'NCC is reviewing your application. You can change it only if NCC asks for a correction.');
    const p = app.profile;
    if (step === 1) {
      const changed = body.name !== provider.name || (body.fatherName || undefined) !== (p.fatherName || undefined) || body.gender !== p.gender || !sameDay(body.dob, p.dob);
      if (ageOn(body.dob) < 18) throw new ApiError(400, 'You must be 18 or older to register');
      provider.name = body.name; p.fatherName = body.fatherName || undefined; p.dob = body.dob; p.gender = body.gender; p.detailsGivenAt ||= new Date();
      await User.updateOne({ _id: provider.user }, { $set: { name: body.name } }, { session });
      if (changed) reopenCheck(app, 'personal', 'Personal details changed by the applicant');
    }
    if (step === 2) {
      const before = JSON.stringify([p.currentAddress, p.permanentAddress, p.sameAsCurrent, idOf(provider.city)]);
      p.currentAddress = body.currentAddress; p.sameAsCurrent = body.sameAsCurrent;
      p.permanentAddress = body.sameAsCurrent ? body.currentAddress : body.permanentAddress;

      const unlisted = !body.cityId || body.cityId === 'not-listed';
      if (unlisted) {
        const ad = body.workingAddress || body.currentAddress || {};
        if (!String(ad.city || '').trim() || !String(ad.district || '').trim() || !String(ad.state || '').trim() || !/^\d{6}$/.test(String(ad.pincode || '').trim())) {
          throw new ApiError(400, 'Fill in your working village / city, district, state and 6-digit PIN code first');
        }
        provider.city = null;
        provider.serviceCityName = String(ad.city).trim();
        provider.serviceStateName = String(ad.state).trim();
        p.waitingForCity = { city: String(ad.city).trim(), district: String(ad.district).trim(), state: String(ad.state).trim(), pincode: String(ad.pincode).trim(), askedAt: new Date() };
        pendingInterest = {
          kind: 'partner',
          user: provider.user,
          serviceProvider: provider._id,
          name: /^New partner \d{4}$/.test(provider.name) ? '' : provider.name,
          phone: provider.phone,
          address: ad,
        };
      } else {
        const city = await City.findOne({ _id: body.cityId, status: 'Active' }).session(session);
        if (!city) throw new ApiError(400, 'Choose an active operating city');
        provider.city = city._id; provider.serviceCityName = city.name; provider.serviceStateName = city.state || '';
        if (p.waitingForCity?.city) { p.waitingForCity = undefined; await CityInterest.deleteOne({ user: provider.user, kind: 'partner' }, { session }); }
      }
      if (body.addressProofType !== app.documents.addressProof.details?.proofType) {
        app.documents.addressProof.details = { ...(app.documents.addressProof.details || {}), proofType: body.addressProofType };
        reopenDocument(app, 'addressProof', 'Address proof type changed by the applicant', actor);
      }
      if (before !== JSON.stringify([p.currentAddress, p.permanentAddress, p.sameAsCurrent, idOf(provider.city)])) reopenCheck(app, 'address', 'Address changed by the applicant');
    }
    if (step === 3) {
      const pan = body.panNumber.toUpperCase(), licence = body.licence?.number ? body.licence.number.toUpperCase().replace(/\s/g, '') : '';
      if (await ProviderOnboarding.exists({ panNumber: pan, serviceProvider: { $ne: provider._id } }).session(session)) throw new ApiError(409, 'This PAN is already registered with another partner application. Contact NCC support if this is your PAN.');
      if (licence && await ProviderOnboarding.exists({ licenceNumber: licence, serviceProvider: { $ne: provider._id } }).session(session)) throw new ApiError(409, 'This driving licence is already registered with another partner application.');
      const aadhaar = app.documents.aadhaar, dl = app.documents.drivingLicence;
      if (aadhaar.details?.aadhaarLast4 !== body.aadhaarLast4) { aadhaar.details = { ...(aadhaar.details || {}), aadhaarLast4: body.aadhaarLast4 }; reopenDocument(app, 'aadhaar', 'Aadhaar details changed by the applicant', actor); }
      if (app.panNumber !== pan) { app.panNumber = pan; app.documents.pan.details = { ...(app.documents.pan.details || {}), number: pan }; reopenDocument(app, 'pan', 'PAN number changed by the applicant', actor); }
      p.fieldRole = body.fieldRole;
      const nextDl = body.fieldRole || licence ? { number: licence || undefined, vehicleClass: body.licence?.vehicleClass, issueDate: body.licence?.issueDate || undefined, expiryDate: body.licence?.expiryDate || undefined, issuingAuthority: body.licence?.issuingAuthority } : {};
      const old = dl.details || {};
      if ((app.licenceNumber || '') !== licence || old.vehicleClass !== nextDl.vehicleClass || !sameDay(old.expiryDate, nextDl.expiryDate) || !sameDay(old.issueDate, nextDl.issueDate) || (old.issuingAuthority || '') !== (nextDl.issuingAuthority || '')) {
        app.licenceNumber = licence || undefined;
        dl.details = { ...old, ...nextDl };
        reopenDocument(app, 'drivingLicence', 'Driving licence details changed by the applicant', actor);
      }
    }
    if (step === 4) {
      const categories = await resolveRequestedCategories(body.categories);
      const ids = categories.map(c => String(c._id)).sort();
      if (JSON.stringify(ids) !== JSON.stringify(app.requestedCategories.map(String).sort())) {
        app.requestedCategories = ids; app.categoryDecisions = []; app.approvedCategories = []; app.skillsReviewedAt = undefined; app.skillsReviewedBy = undefined;
      }
      Object.assign(p, { experienceYears: body.experienceYears, previousCompany: body.previousCompany, qualification: body.qualification, certifications: body.certifications, productSkills: body.productSkills, brands: body.brands, emergencyContact: body.emergencyContact, references: body.references });
      const bank = p.bank || {}, number = body.bank.accountNumber?.replace(/\s/g, '');
      if (!number && !bank.accountLast4) throw new ApiError(400, 'Enter your bank account number');
      const changed = bank.holderName !== body.bank.holderName || bank.bankName !== body.bank.bankName || bank.ifsc !== body.bank.ifsc.toUpperCase() || (number && accountHash(number) !== bank.accountHash);
      p.bank = { holderName: body.bank.holderName, bankName: body.bank.bankName, ifsc: body.bank.ifsc.toUpperCase(), accountLast4: number ? number.slice(-4) : bank.accountLast4, accountHash: number ? accountHash(number) : bank.accountHash };
      if (number) p.bank.accountEncrypted = encryptAccount(number);
      else { const current = await ProviderOnboarding.findById(app._id).select('+profile.bank.accountEncrypted').session(session); p.bank.accountEncrypted = current?.profile?.bank?.accountEncrypted; }
      if (changed) reopenDocument(app, 'bankProof', 'Bank details changed by the applicant', actor);
    }
    if (step === 5) {
      const c = body.consents;
      if (!(c.agreement && c.terms && c.privacy && c.declaration)) throw new ApiError(400, 'Accept the partner agreement, terms, privacy consent and declaration');
      const now = new Date(), old = p.consents || {};
      p.consents = { agreement: old.agreement || now, terms: old.terms || now, privacy: old.privacy || now, declaration: old.declaration || now, version: CONSENT_VERSION };
    }
    app.step = Math.max(app.step || 1, Math.min(step + 1, 5));
    await provider.save({ session });
    await app.save({ session });
  }, { required: true });
  if (pendingInterest) {
    try {
      await recordInterest(pendingInterest);
    } catch (err) {
      console.warn('[city-interest] auto-save skipped:', err.message);
    }
  }
  return getOwnApplication(providerId);
}

export async function uploadDocument(providerId, actor, key, files = {}) {
  const config = DOCUMENTS[key];
  if (!config) throw new ApiError(404, 'Unknown document');
  const incoming = config.sides.filter(side => files[side]?.[0]);
  if (!incoming.length) throw new ApiError(400, `Choose a file for your ${config.label}`);
  const { app: check } = await ownRecords(providerId);
  const doc = check.documents[key];
  const reupload = doc.status === 'Re-upload Required';
  if (!EDITABLE_STATES.includes(check.state) && !(check.state === 'APPROVED' && reupload)) throw new ApiError(409, 'You can upload documents only while completing your application or when NCC asks you to upload one again');
  if (doc.status === 'Verified') throw new ApiError(409, `Your ${config.label} is already verified`);
  const stored = [];
  try {
    for (const side of incoming) {
      const file = files[side][0];
      if (config.imageOnly && !['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) throw new ApiError(400, `${config.label} must be a photo`);
      stored.push({ side, ref: await storePrivateKyc(file, { label: config.label }), contentType: file.mimetype });
    }
  } catch (err) { await Promise.allSettled(stored.map(s => removePrivateKyc(s.ref))); throw err; }
  let replaced = [];
  try {
    await runInTransaction(async session => {
      const { provider, app } = await ownRecords(providerId, session);
      const d = app.documents[key];
      if (d.status === 'Verified' || (!EDITABLE_STATES.includes(app.state) && !(app.state === 'APPROVED' && d.status === 'Re-upload Required'))) throw new ApiError(409, 'This document cannot be changed now. Reload and try again.');
      replaced = d.files.filter(f => stored.some(s => s.side === f.side)).map(f => f.ref);
      d.files = [...d.files.filter(f => !stored.some(s => s.side === f.side)), ...stored.map(s => ({ ...s, uploadedAt: new Date() }))];
      const complete = config.sides.every(side => d.files.some(f => f.side === side));
      if (complete) {
        d.status = 'Submitted'; d.partnerMessage = undefined;
        d.history.push({ status: 'Submitted', note: reupload ? 'New copy uploaded by the partner' : 'Uploaded by the applicant', by: actor.id, byRole: actor.role });
      }
      if (key === 'aadhaar') {
        const front = d.files.find(f => f.side === 'front'), back = d.files.find(f => f.side === 'back');
        provider.set('verification.aadharFrontUrl', front?.ref); provider.set('verification.aadharBackUrl', back?.ref);
        provider.set('verification.aadharStatus', 'Pending');
        await provider.save({ session });
      }
      if (app.state === 'APPROVED') app.events.push({ action: 'document.reuploaded', actor: actor.id, actorRole: actor.role, message: `${config.label} uploaded again for re-verification` });
      await app.save({ session });
    }, { required: true });
  } catch (err) { await Promise.allSettled(stored.map(s => removePrivateKyc(s.ref))); throw err; }
  // Keep the earliest Aadhaar refs: older admin screens may still link to them.
  await Promise.allSettled(replaced.map(removePrivateKyc));
  if (reupload) {
    const provider = await ServiceProvider.findById(providerId);
    await notifyJourney(provider, `${config.label} uploaded again`, `${provider.name} uploaded a new ${config.label}. Please verify it.`, { managers: true });
  }
  return getOwnApplication(providerId);
}

export async function submitApplication(providerId, actor) {
  let resubmitted = false;
  await runInTransaction(async session => {
    const { provider, app } = await ownRecords(providerId, session);
    if (!EDITABLE_STATES.includes(app.state)) throw new ApiError(409, 'This application has already been submitted');
    const missing = missingForSubmit(app, provider);
    if (missing.length) throw new ApiError(400, `Complete your application first: ${missing.map(m => m.label).join(', ')}`, { missing });
    const pending = Object.entries(app.toObject().documents || {}).filter(([, d]) => ['Re-upload Required', 'Rejected'].includes(d?.status)).map(([k]) => DOCUMENTS[k]?.label || k);
    if (pending.length) throw new ApiError(400, `Upload a new copy of: ${pending.join(', ')}`);
    resubmitted = app.state === 'CHANGES_REQUESTED';
    app.state = 'ASM_REVIEW'; app.submittedAt ||= new Date(); app.revision++;
    app.events.push({ action: resubmitted ? 'application.resubmitted' : 'application.submitted', actor: actor.id, actorRole: actor.role, message: resubmitted ? 'Corrections submitted for verification' : 'Application submitted for verification' });
    await app.save({ session });
    provider.status = 'Pending'; provider.availability = 'Offline'; provider.jobEligible = false; provider.eligibilityRevision++;
    await provider.save({ session });
  }, { required: true });
  const provider = await ServiceProvider.findById(providerId);
  const asm = await asmForCity(provider.city);
  await notifyJourney(provider, resubmitted ? 'Corrections submitted' : 'New partner application', `${provider.name} ${resubmitted ? 'submitted corrections' : 'applied'} in ${provider.serviceCityName}. ${asm ? `Assigned to ${asm.name}.` : 'No area manager for this city, so it is in the Super Admin queue.'}`, { managers: true });
  return getOwnApplication(providerId);
}

/** Every mandatory check with what lives outside the application: certificate, email and kit. */
async function checksFor(app, provider, session = null) {
  return approvalChecks(app, { certified: hasCertification(provider), hasEmail: Boolean(provider.email), kit: await onboardingKit(provider._id, session) });
}
/** Tells the partner the moment their E-KYC is complete: the kit is the next step. */
async function announceKitStep(provider) {
  if ((await onboardingKit(provider._id)).paid) return;
  await notifyJourney(provider, 'E-KYC verified: order your partner kit', 'NCC has verified your E-KYC. Order your partner kit (tools and ID card) to continue your onboarding.');
}

function docView(key, doc = {}, app, { admin = false } = {}) {
  const config = DOCUMENTS[key];
  const d = doc.toObject ? doc.toObject() : doc;
  const required = key === 'drivingLicence' ? licenceRequired(app) : !config.optional;
  const base = { key, label: config.label, sides: config.sides, required, status: d.status || 'Not Submitted', uploaded: (d.files || []).map(f => ({ side: f.side, uploadedAt: f.uploadedAt, contentType: f.contentType })), details: d.details || {}, partnerMessage: d.partnerMessage || '', verifiedAt: d.verifiedAt, expired: key === 'drivingLicence' && licenceExpired(app) };
  if (!admin) return base;
  return { ...base, nameMatch: d.nameMatch, dobMatch: d.dobMatch, authenticity: d.authenticity, source: d.source, verifiedByName: d.verifiedByName, remarks: d.remarks, history: d.history || [], sources: VERIFICATION_SOURCES[key] || [] };
}
async function categoryNames(ids) {
  const list = await Category.find({ _id: { $in: ids } }).select('name key').lean();
  return ids.map(id => list.find(c => String(c._id) === String(id))).filter(Boolean).map(c => ({ id: String(c._id), name: c.name, key: c.key }));
}
function profileView(app) {
  const p = (app.toObject ? app.toObject() : app).profile || {};
  const { accountEncrypted, accountHash: _hash, ...bank } = p.bank || {};
  return { ...p, bank: { ...bank, accountMasked: maskAccount(bank.accountLast4) } };
}

export async function getOwnApplication(providerId) {
  const provider = await ServiceProvider.findById(providerId);
  if (!provider) throw new ApiError(404, 'Partner not found');
  const app = await ProviderOnboarding.findOne({ serviceProvider: providerId });
  const eligibility = await eligibilityFor(provider);
  // Partners who joined before applications existed have no application record.
  if (!app) return { provider: { id: provider.id, humanId: provider.humanId, name: provider.name, phone: provider.phone, email: provider.email, cityId: idOf(provider.city) || null, city: provider.serviceCityName, state: provider.serviceStateName, status: provider.status, legacyExemption: provider.legacyExemption }, application: null, missing: [], editable: false, eligibility, canBuyKits: eligibility.legacy };
  const editable = EDITABLE_STATES.includes(app.state);
  return {
    provider: { id: provider.id, humanId: app.state === 'APPROVED' ? provider.humanId : null, name: provider.name, phone: provider.phone, email: provider.email, cityId: idOf(provider.city) || null, city: provider.serviceCityName, state: provider.serviceStateName, status: provider.status, legacyExemption: provider.legacyExemption },
    application: {
      id: app.id, applicationId: app.applicationId, state: app.state, stateLabel: STATE_LABELS[app.state], step: app.step || 1, revision: app.revision, submittedAt: app.submittedAt, decisionReason: app.decisionReason, interviewAt: app.interviewAt, finalAt: app.finalAt,
      requestedCategories: await categoryNames(app.requestedCategories), approvedCategories: await categoryNames(app.approvedCategories),
      profile: profileView(app), panNumber: app.panNumber, licenceNumber: app.licenceNumber,
      documents: Object.fromEntries(Object.keys(DOCUMENTS).map(k => [k, docView(k, app.documents?.[k], app)])),
      checks: { personal: { status: app.checks?.personal?.status || 'Pending' }, address: { status: app.checks?.address?.status || 'Pending' } },
      events: (app.events || []).map(({ action, at, message }) => ({ action, at, message })),
    },
    missing: editable ? missingForSubmit(app, provider) : [],
    editable,
    eligibility,
    canBuyKits: eligibility.legacy || canOrderKit(app, provider),
    ekyc: { status: ekycStatus(app, provider), assignedName: app.ekyc?.assignedName || null },
    ...await journeyOf(provider, app, eligibility),
  };
}

/** The five steps: Registration → E-KYC → Partner kit → Verification → Approval & activation. */
async function journeyOf(provider, app, eligibility) {
  const [testPassed, kit, checks] = await Promise.all([
    SkillAssessment.exists({ provider: provider._id, status: { $in: ['Pending Approval', 'Approved'] } }),
    onboardingKit(provider._id), checksFor(app, provider),
  ]);
  const ekyc = ekycStatus(app, provider);
  return {
    kit, testPassed: Boolean(testPassed), certified: hasCertification(provider),
    progress: [
      { key: 'registered', label: 'Registration', done: true },
      { key: 'ekyc', label: 'E-KYC', done: ekyc === 'Verified', status: ekyc },
      { key: 'kit', label: 'Joining Procedure', done: kit.paid || kit.received, status: kit.status },
      { key: 'verification', label: 'Verification', done: app.state === 'APPROVED' || checks.filter(c => c.key !== 'kit' || !kit.paid).every(c => c.done) },
      { key: 'active', label: 'Approval & activation', done: eligibility.eligible },
    ],
  };
}

export async function ownDocumentLink(providerId, key, side) {
  const { app } = await ownRecords(providerId);
  const file = app.documents?.[key]?.files?.find(f => f.side === side);
  if (!DOCUMENTS[key] || !file) throw new ApiError(404, 'Document not found');
  return privateKycLink(file.ref);
}

// ── The officer side ────────────────────────────────────────────────────────
async function officerName(actor) { return (await User.findById(actor.id).select('name'))?.name || actor.role; }
async function scopedRecords(id, actor, session = null) {
  const provider = await scopedProvider(id, actor, session);
  const app = await ProviderOnboarding.findOne({ serviceProvider: provider._id }).session(session);
  return { provider, app };
}
async function assignedAsm(provider) {
  if (!provider.city) return null;
  const asm = await asmForCity(provider.city);
  return asm ? { id: asm.id, name: asm.name, phone: asm.phone, email: asm.email } : null;
}
async function duplicatesFor(app) {
  const find = async (query, label) => (await ProviderOnboarding.find({ ...query, serviceProvider: { $ne: app.serviceProvider } }).populate('serviceProvider', 'name humanId').limit(5).lean())
    .map(other => ({ label, applicationId: other.applicationId, id: idOf(other.serviceProvider), name: other.serviceProvider?.name }));
  return [
    ...(app.panNumber ? await find({ panNumber: app.panNumber }, 'Same PAN') : []),
    ...(app.licenceNumber ? await find({ licenceNumber: app.licenceNumber }, 'Same driving licence') : []),
    ...(app.profile?.bank?.accountHash ? await find({ 'profile.bank.accountHash': app.profile.bank.accountHash }, 'Same bank account') : []),
  ];
}

export async function adminProfile(id, actor) {
  const { provider, app } = await scopedRecords(id, actor);
  await provider.populate('city', 'name state');
  const [eligibility, asm, user, kitOrders] = await Promise.all([
    eligibilityFor(provider), assignedAsm(provider), User.findById(provider.user).select('status lastLoginAt createdAt'),
    ProviderKitOrder.find({ serviceProvider: provider._id }).sort({ createdAt: -1 }).lean(),
  ]);
  const partnerStatus = partnerStatusOf(provider, app);
  const decided = app ? await categoryNames((app.categoryDecisions || []).map(d => String(d.category))) : [];
  const account = {
    id: provider.id, humanId: provider.humanId, partnerId: partnerStatus === 'Active' || partnerStatus === 'Inactive' ? provider.humanId : null,
    name: provider.name, phone: provider.phone, email: provider.email, city: provider.city?.name || provider.serviceCityName, cityId: idOf(provider.city) || null, state: provider.serviceStateName,
    status: provider.status, availability: provider.availability, partnerStatus, userStatus: user?.status, createdAt: provider.createdAt, joinedAt: provider.joinedAt,
    rating: provider.rating, trustScore: provider.trustScore, activeJobs: provider.activeJobsCount, completedJobs: provider.completedJobsCount,
    cashInHand: Math.max(0, Math.round(((provider.cashCollected || 0) - (provider.cashRemitted || 0)) * 100) / 100),
    specs: provider.specs, ...await workingCategories(provider).then(w => ({ categories: w.categories, otherSkills: w.other })), legacyExemption: provider.legacyExemption,
    certifications: (provider.certifications || []).map(c => ({ name: c.name, issuer: c.issuer, date: c.date, status: c.status, certificateId: c.certificateId })),
    legacyVerification: { aadhar: provider.verification?.aadharStatus, pan: provider.verification?.panStatus, background: provider.verification?.backgroundCheckStatus },
  };
  // Onboarding executives help with E-KYC only.
  const police = actor.role === 'onboarding_executive' ? null : await adminPolice(provider);
  if (!app) return { account, police, application: null, asm, eligibility, kitOrders, checks: [], duplicates: [], missing: [] };
  return {
    account, police, asm, eligibility,
    kitOrders: kitOrders.map(o => ({ id: String(o._id), humanId: o.humanId, status: o.status, paymentStatus: o.paymentStatus, total: o.total, items: o.items, receiptVerifiedAt: o.receiptVerifiedAt, createdAt: o.createdAt })),
    application: {
      id: app.id, applicationId: app.applicationId, state: app.state, stateLabel: STATE_LABELS[app.state], revision: app.revision, step: app.step, submittedAt: app.submittedAt, createdAt: app.createdAt,
      decisionReason: app.decisionReason, interviewAt: app.interviewAt, interviewNotes: app.interviewNotes, finalAt: app.finalAt, recommendedAt: app.recommendedAt, rejectedAt: app.rejectedAt,
      requestedCategories: await categoryNames(app.requestedCategories), approvedCategories: await categoryNames(app.approvedCategories),
      categoryDecisions: (app.categoryDecisions || []).map(d => ({ category: String(d.category), name: decided.find(c => c.id === String(d.category))?.name || 'Removed category', approved: d.approved, reason: d.reason, added: !app.requestedCategories.some(r => String(r) === String(d.category)) })), skillsReviewedAt: app.skillsReviewedAt,
      profile: profileView(app), panNumber: app.panNumber, licenceNumber: app.licenceNumber,
      documents: Object.fromEntries(Object.keys(DOCUMENTS).map(k => [k, docView(k, app.documents?.[k], app, { admin: true })])),
      checks: { personal: app.checks?.personal || { status: 'Pending' }, address: app.checks?.address || { status: 'Pending' } },
      events: app.events || [],
    },
    checks: await checksFor(app, provider),
    missing: missingForSubmit(app, provider),
    ekyc: {
      status: ekycStatus(app, provider), requestCount: app.ekyc?.requestCount || 0, lastRequestAt: app.ekyc?.lastRequestAt, requests: app.ekyc?.requests || [],
      assignedTo: app.ekyc?.assignedTo ? String(app.ekyc.assignedTo) : null, assignedName: app.ekyc?.assignedName || null, assignedAt: app.ekyc?.assignedAt,
      followUps: app.ekyc?.followUps || [], nextFollowUpAt: app.ekyc?.nextFollowUpAt || null, needsCall: Boolean(app.ekyc?.needsCall),
    },
    duplicates: await duplicatesFor(app),
    aadhaarMethods: AADHAAR_METHODS,
  };
}

export async function adminDocumentLink(id, actor, key, side) {
  const { app } = await scopedRecords(id, actor);
  const file = app?.documents?.[key]?.files?.find(f => f.side === side);
  if (!DOCUMENTS[key] || !file) throw new ApiError(404, 'Document not found');
  return privateKycLink(file.ref);
}

function assertRevision(app, revision) {
  if (revision != null && app.revision !== revision) throw new ApiError(409, 'This application changed while you were looking at it. Reload and try again.');
}
const OPEN_FOR_REVIEW = [...REVIEW_STATES, 'CHANGES_REQUESTED', 'APPROVED'];

export async function reviewDocument(id, actor, key, input) {
  const config = DOCUMENTS[key];
  if (!config) throw new ApiError(404, 'Unknown document');
  const byName = await officerName(actor);
  const result = await runInTransaction(async session => {
    const { provider, app } = await scopedRecords(id, actor, session);
    if (!app) throw new ApiError(404, 'Application not found');
    if (!OPEN_FOR_REVIEW.includes(app.state)) throw new ApiError(409, app.state === 'DRAFT' ? 'The applicant has not submitted this application yet' : 'This application is closed');
    assertRevision(app, input.revision);
    const doc = app.documents[key], before = doc.status, ekycBefore = ekycStatus(app, provider);
    const hasFiles = config.sides.every(side => doc.files.some(f => f.side === side));
    const d = input.details || {};
    const details = { ...(doc.details?.toObject ? doc.details.toObject() : doc.details || {}) };
    for (const field of ['holderName', 'vehicleClass', 'issuingAuthority', 'proofType']) if (d[field] !== undefined) details[field] = d[field];
    for (const field of ['dob', 'issueDate', 'expiryDate']) if (d[field] !== undefined) details[field] = d[field] || undefined;
    doc.details = details;
    if (details.holderName) doc.nameMatch = nameMatch(details.holderName, key === 'bankProof' ? (app.profile.bank?.holderName || provider.name) : provider.name);
    if (details.dob) doc.dobMatch = dobMatch(details.dob, app.profile.dob);
    if (input.authenticity) doc.authenticity = input.authenticity;
    if (input.source !== undefined) doc.source = input.source;
    if (input.remarks) doc.remarks = input.remarks;
    let status = before, note = input.remarks || '';
    if (input.action === 'under_review') {
      if (!hasFiles) throw new ApiError(409, `The ${config.label} has not been uploaded`);
      status = 'Under Review';
    } else if (input.action === 'verify') {
      if (!hasFiles) throw new ApiError(409, `The ${config.label} has not been uploaded, so it cannot be verified`);
      const allowed = VERIFICATION_SOURCES[key] || [];
      if (!doc.source || (key === 'aadhaar' ? !AADHAAR_METHODS.includes(doc.source) : !allowed.includes(doc.source))) throw new ApiError(400, key === 'aadhaar' ? 'Record how the Aadhaar was verified: Secure QR, Offline e-KYC or DigiLocker. A photo of the card is not enough.' : 'Record how this document was verified');
      if (doc.authenticity !== 'Genuine') throw new ApiError(400, 'Mark the document as genuine before verifying it. If anything looks wrong, reject it or ask for a new copy.');
      if (['pan', 'aadhaar', 'drivingLicence', 'bankProof'].includes(key) && !details.holderName) throw new ApiError(400, 'Enter the name printed on the document so it can be matched');
      if ([doc.nameMatch, doc.dobMatch].includes('Mismatch') && !(input.remarks || '').trim()) throw new ApiError(400, 'The name or date of birth does not match. Add a remark explaining why it is still acceptable.');
      if (key === 'drivingLicence') {
        if (!details.vehicleClass) throw new ApiError(400, 'Record the vehicle class on the licence');
        if (!details.expiryDate || new Date(details.expiryDate) < new Date()) throw new ApiError(400, 'The licence must have a valid, future expiry date');
      }
      status = 'Verified';
      doc.verifiedAt = new Date(); doc.verifiedBy = actor.id; doc.verifiedByName = byName; doc.partnerMessage = undefined;
      note = note || `Verified: ${doc.source}`;
    } else if (input.action === 'reject' || input.action === 'reupload') {
      if (!(input.partnerMessage || '').trim()) throw new ApiError(400, 'Tell the applicant what is wrong and what to upload');
      status = input.action === 'reject' ? 'Rejected' : 'Re-upload Required';
      doc.partnerMessage = input.partnerMessage; doc.verifiedAt = undefined; doc.verifiedBy = undefined; doc.verifiedByName = undefined;
      note = `${input.partnerMessage}${input.remarks ? ` (internal: ${input.remarks})` : ''}`;
    } else if (input.action === 'not_applicable') {
      if (!config.canBeNotApplicable) throw new ApiError(400, `${config.label} is mandatory for every partner`);
      if (!(input.remarks || '').trim()) throw new ApiError(400, 'Explain why this document is not needed');
      status = 'Not Applicable'; doc.partnerMessage = undefined;
    } else if (input.action !== 'remark') throw new ApiError(400, 'Unknown action');
    if (input.action === 'remark' && !(input.remarks || '').trim()) throw new ApiError(400, 'Write a remark');
    doc.status = status;
    doc.history.push({ status, note: input.action === 'remark' ? `Remark: ${input.remarks}` : note, by: actor.id, byName, byRole: actor.role });
    if (key === 'aadhaar') provider.set('verification.aadharStatus', status === 'Verified' ? 'Verified' : ['Rejected', 'Re-upload Required'].includes(status) ? 'Rejected' : 'Pending');
    if (key === 'pan') provider.set('verification.panStatus', status === 'Verified' ? 'Verified' : ['Rejected', 'Re-upload Required'].includes(status) ? 'Rejected' : 'Pending');
    syncAutoChecks(app);
    // A verified area manager recommendation no longer stands once a document fails.
    if (app.state === 'SUPER_ADMIN_REVIEW' && ['Rejected', 'Re-upload Required'].includes(status)) app.state = 'ASM_REVIEW';
    app.revision++;
    await app.save({ session });
    await provider.save({ session });
    await logAudit({ user: actor.id, entityType: 'ProviderOnboarding', entityId: app._id, action: `Partner document ${input.action}: ${config.label} for ${provider.name}`, type: 'User', fromStatus: before, toStatus: status, reason: input.partnerMessage || input.remarks, meta: { document: key, source: doc.source, authenticity: doc.authenticity, nameMatch: doc.nameMatch, dobMatch: doc.dobMatch } }, { session });
    return { provider, status, changed: before !== status, ekycDone: ekycBefore !== 'Verified' && ekycStatus(app, provider) === 'Verified' };
  }, { required: true });
  if (result.changed && ['Rejected', 'Re-upload Required'].includes(result.status)) {
    await notifyJourney(result.provider, `Please upload your ${config.label} again`, input.partnerMessage);
  }
  if (result.ekycDone) await announceKitStep(result.provider);
  return adminProfile(id, actor);
}

export async function reviewCheck(id, actor, key, input) {
  if (!['personal', 'address'].includes(key)) throw new ApiError(404, 'Unknown check');
  const byName = await officerName(actor);
  const result = await runInTransaction(async session => {
    const { provider, app } = await scopedRecords(id, actor, session);
    if (!app || !OPEN_FOR_REVIEW.includes(app.state)) throw new ApiError(409, 'This application is not open for verification');
    assertRevision(app, input.revision);
    if (input.action === 'reject' && !(input.note || '').trim()) throw new ApiError(400, 'Explain what is wrong');
    const before = app.checks[key]?.status, ekycBefore = ekycStatus(app, provider);
    app.checks[key] = { status: input.action === 'verify' ? 'Verified' : 'Rejected', note: input.note, by: actor.id, byName, at: new Date() };
    app.events.push({ action: `check.${key}.${input.action}`, actor: actor.id, actorRole: actor.role, actorName: byName, message: `${key === 'personal' ? 'Personal details' : 'Address'} ${input.action === 'verify' ? 'verified' : 'not accepted'}${input.note ? `: ${input.note}` : ''}` });
    app.revision++;
    await app.save({ session });
    await logAudit({ user: actor.id, entityType: 'ProviderOnboarding', entityId: app._id, action: `Partner ${key} details ${input.action === 'verify' ? 'verified' : 'rejected'} for ${provider.name}`, type: 'User', fromStatus: before, toStatus: app.checks[key].status, reason: input.note }, { session });
    return { provider, ekycDone: ekycBefore !== 'Verified' && ekycStatus(app, provider) === 'Verified' };
  }, { required: true });
  if (result.ekycDone) await announceKitStep(result.provider);
  return adminProfile(id, actor);
}

/** NCC decides every category the partner asked for, and may add other listed ones before activation. */
export async function reviewSkills(id, actor, input) {
  const byName = await officerName(actor);
  await runInTransaction(async session => {
    const { provider, app } = await scopedRecords(id, actor, session);
    if (!app || !OPEN_FOR_REVIEW.includes(app.state) || app.state === 'APPROVED') throw new ApiError(409, 'This application is not open for skill review');
    assertRevision(app, input.revision);
    const requested = app.requestedCategories.map(String);
    // A category NCC added and then switched to "Not approved" is simply not added.
    const decisions = (input.categoryDecisions || []).filter(d => d.approved || requested.includes(d.category));
    const added = decisions.filter(d => !requested.includes(d.category)).map(d => d.category);
    if (new Set(decisions.map(d => d.category)).size !== decisions.length || requested.some(c => !decisions.some(d => d.category === c))) throw new ApiError(400, 'Record a decision for every requested category');
    const approved = decisions.filter(d => d.approved).map(d => d.category);
    if (approved.length && await Category.countDocuments({ _id: { $in: approved }, isActive: true }).session(session) !== approved.length) throw new ApiError(400, 'An approved category is no longer active');
    app.categoryDecisions = decisions; app.approvedCategories = approved; app.skillsReviewedAt = new Date(); app.skillsReviewedBy = actor.id;
    app.events.push({ action: 'skills.reviewed', actor: actor.id, actorRole: actor.role, actorName: byName, message: `Skills reviewed: ${approved.length - added.length} of ${requested.length} requested categories approved${added.length ? `. Added by NCC: ${(await categoryNames(added)).map(c => c.name).join(', ')}` : ''}` });
    app.revision++;
    await app.save({ session });
    await logAudit({ user: actor.id, entityType: 'ProviderOnboarding', entityId: app._id, action: `Partner skills reviewed for ${provider.name}`, type: 'User', meta: { categoryDecisions: decisions } }, { session });
  }, { required: true });
  return adminProfile(id, actor);
}

/**
 * After activation a Super Admin can add or remove a partner's categories at
 * any time, from the listed ones only. New offers follow the new list at once;
 * jobs the partner has already accepted carry on.
 */
export async function setCategories(id, actor, { categories, note, revision }) {
  if (actor.role !== 'super_admin') throw new ApiError(403, 'Only a Super Admin can change the categories of an active partner');
  const byName = await officerName(actor), ids = [...new Set(categories)];
  const result = await runInTransaction(async session => {
    const { provider, app } = await scopedRecords(id, actor, session);
    if (!['Active', 'Inactive'].includes(partnerStatusOf(provider, app))) throw new ApiError(409, 'This partner is not activated yet. Change their categories in the skill review.');
    if (app) assertRevision(app, revision);
    const now = await workingCategories(provider, session), before = now.categories;
    const found = await Category.find({ _id: { $in: ids } }).session(session);
    const chosen = ids.map(c => found.find(f => String(f._id) === c));
    if (chosen.some(c => !c || (!c.isActive && !before.some(b => b.id === String(c._id))))) throw new ApiError(400, 'Choose service categories listed in the current catalogue');
    const added = chosen.filter(c => !before.some(b => b.id === String(c._id))).map(c => c.name), removed = before.filter(b => !ids.includes(b.id)).map(b => b.name);
    if (!added.length && !removed.length) throw new ApiError(400, 'Nothing has changed');
    const change = [added.length && `Added: ${added.join(', ')}`, removed.length && `Removed: ${removed.join(', ')}`].filter(Boolean).join('. ');
    provider.approvedCategoryIds = ids; provider.specs = [...chosen.map(c => c.key), ...now.other]; provider.eligibilityRevision++;
    // Brand work in a removed category ends with it, and does not come back by itself.
    const brandWork = (provider.brandCategories || []).map(e => ({ brand: e.brand, categories: e.categories.filter(c => ids.includes(String(c))) }));
    const ended = brandWork.filter(e => !e.categories.length).map(e => String(e.brand));
    provider.brandCategories = brandWork.filter(e => e.categories.length);
    provider.authorizedBrands = (provider.authorizedBrands || []).filter(b => !ended.includes(String(b)));
    await provider.save({ session });
    if (app) {
      app.approvedCategories = ids; app.revision++;
      app.events.push({ action: 'categories.changed', actor: actor.id, actorRole: actor.role, actorName: byName, message: `${change}${note ? ` (${note})` : ''}` });
      await app.save({ session });
    }
    provider.jobEligible = (await eligibilityFor(provider, { session })).eligible;
    await provider.save({ session });
    await logAudit({ user: actor.id, entityType: 'ServiceProvider', entityId: provider._id, action: `Service categories changed for ${provider.name}. ${change}`, type: 'User', reason: note, meta: { before: before.map(c => c.name), after: chosen.map(c => c.name) } }, { session });
    return { provider, added, removed, names: chosen.map(c => c.name) };
  }, { required: true });
  const { added, removed, names } = result;
  await notifyJourney(result.provider, added.length && !removed.length ? 'You can now get more jobs' : 'Your service categories have changed', `${added.length ? `NCC added ${added.join(', ')}. ` : ''}${removed.length ? `NCC removed ${removed.join(', ')}. ` : ''}You get jobs in: ${names.join(', ')}.`, { route: '/service-provider/profile', cta: 'View profile' });
  return adminProfile(id, actor);
}

/** The ASM interview is an optional extra check. It never changes the application's stage. */
export async function recordInterview(id, actor, input) {
  const byName = await officerName(actor);
  await runInTransaction(async session => {
    const { app } = await scopedRecords(id, actor, session);
    if (!app || !REVIEW_STATES.includes(app.state)) throw new ApiError(409, 'Interviews can be recorded only while an application is pending verification');
    assertRevision(app, input.revision);
    if (input.interviewAt) app.interviewAt = input.interviewAt;
    if (input.notes) app.interviewNotes = input.notes;
    app.interviewActor = actor.id;
    app.events.push({ action: 'interview.recorded', actor: actor.id, actorRole: actor.role, actorName: byName, message: input.interviewAt ? `Interview on ${new Date(input.interviewAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}` : 'Interview notes recorded' });
    app.revision++;
    await app.save({ session });
  }, { required: true });
  return adminProfile(id, actor);
}

export async function decideApplication(id, actor, input) {
  const byName = await officerName(actor);
  const { action, reason } = input;
  const outcome = await runInTransaction(async session => {
    const { provider, app } = await scopedRecords(id, actor, session);
    if (!app) throw new ApiError(404, 'Application not found');
    assertRevision(app, input.revision);
    const before = app.state;
    if (action === 'request_correction') {
      if (!REVIEW_STATES.includes(app.state)) throw new ApiError(409, 'Corrections can be requested only while an application is pending verification');
      app.state = 'CHANGES_REQUESTED';
    } else if (action === 'recommend') {
      if (!['ASM_REVIEW', 'INTERVIEW_SCHEDULED'].includes(app.state)) throw new ApiError(409, 'This application is not pending verification');
      const kit = await onboardingKit(provider._id, session);
      const open = (await checksFor(app, provider, session)).filter(c => !c.done && !(c.key === 'kit' && kit.paid));
      if (open.length) throw new ApiError(409, `Finish these checks first: ${open.map(c => c.label).join(', ')}`, { open });
      app.state = 'SUPER_ADMIN_REVIEW'; app.recommendedBy = actor.id; app.recommendedAt = new Date();
    } else if (action === 'approve') {
      // Only a Super Admin is an authorised approving officer.
      if (actor.role !== 'super_admin') throw new ApiError(403, 'Only a Super Admin can give final approval');
      if (!REVIEW_STATES.includes(app.state)) throw new ApiError(409, 'This application is not waiting for approval');
      const kit = await onboardingKit(provider._id, session);
      const open = (await checksFor(app, provider, session)).filter(c => !c.done && !(c.key === 'kit' && kit.paid));
      if (open.length) throw new ApiError(409, `Final approval is blocked until these checks are complete: ${open.map(c => c.label).join(', ')}`, { open });
      const allowed = app.approvedCategories.map(String);
      const chosen = input.approvedCategories?.length ? input.approvedCategories : allowed;
      if (new Set(chosen).size !== chosen.length || chosen.some(c => !allowed.includes(c))) throw new ApiError(400, 'To add a category, approve it in the skill review first. Final approval can only confirm or reduce those.');
      const categories = await Category.find({ _id: { $in: chosen }, isActive: true }).session(session);
      if (categories.length !== chosen.length) throw new ApiError(400, 'An approved category is no longer active');
      app.approvedCategories = chosen; app.state = 'APPROVED'; app.finalActor = actor.id; app.finalAt = new Date();
      app.documentReview = { aadhar: 'Verified', background: 'Verified' };
      provider.approvedCategoryIds = chosen; provider.specs = categories.map(c => c.key);
      provider.status = 'Active'; provider.availability = 'Offline'; provider.joinedAt ||= new Date();
      provider.set('verification.aadharStatus', 'Verified'); provider.set('verification.panStatus', 'Verified'); provider.set('verification.backgroundCheckStatus', 'Verified');
      // Pay into the account NCC just verified, unless the partner already set one up.
      if (!provider.payoutMethods?.length) {
        const withAccount = await ProviderOnboarding.findById(app._id).select('+profile.bank.accountEncrypted').session(session);
        const number = decryptAccount(withAccount?.profile?.bank?.accountEncrypted);
        const bank = app.profile.bank || {};
        if (number) provider.payoutMethods.push({ type: 'bank', name: bank.bankName, detail: maskAccount(bank.accountLast4), accountNo: number, ifsc: bank.ifsc, holderName: bank.holderName, isPrimary: true });
      }
      await User.updateOne({ _id: provider.user }, { $set: { status: 'Active' } }, { session });
    } else if (action === 'reject') {
      if (![...REVIEW_STATES, 'CHANGES_REQUESTED'].includes(app.state)) throw new ApiError(409, 'This application cannot be rejected now');
      app.state = actor.role === 'super_admin' ? 'SUPER_ADMIN_REJECTED' : 'ASM_REJECTED'; app.rejectedAt = new Date();
      provider.status = 'Pending'; provider.availability = 'Offline';
    } else throw new ApiError(400, 'Unknown action');
    app.decisionReason = reason; app.revision++;
    app.events.push({ action: `application.${action}`, actor: actor.id, actorRole: actor.role, actorName: byName, message: reason });
    await app.save({ session });
    provider.jobEligible = false; provider.eligibilityRevision++;
    await provider.save({ session });
    // The kit is already in hand, so approval is also activation: jobs open now.
    if (action === 'approve') {
      provider.jobEligible = (await eligibilityFor(provider, { session })).eligible;
      await provider.save({ session });
    }
    await logAudit({ user: actor.id, entityType: 'ProviderOnboarding', entityId: app._id, action: `Partner application ${action.replace('_', ' ')}: ${provider.name} (${app.applicationId || provider.humanId})`, type: 'User', fromStatus: before, toStatus: app.state, reason, meta: { approvedCategories: app.approvedCategories.map(String) } }, { session });
    return { provider, app };
  }, { required: true });
  const titles = { request_correction: 'Please correct your application', recommend: 'Application verified by your area manager', approve: 'Welcome to NCC: your application is approved', reject: 'Your application was not approved' };
  const p = outcome.provider;
  const cityLabel = p.serviceCityName || 'your city';
  const approvePartnerCopy = p.jobEligible
    ? 'Go online in the app to receive jobs near you.'
    : !p.city
      ? `You are approved — jobs will unlock automatically once NCC launches in ${cityLabel}.`
      : 'Jobs will unlock automatically once NCC marks your joining kit as delivered.';
  const message = action === 'approve'
    ? `Your Partner ID is ${p.humanId}. ${approvePartnerCopy}${reason ? ` ${reason}` : ''}`
    : reason;
  const actorLabel = actor.name || actor.email || (actor.role === 'asm' ? 'an area manager' : 'Super Admin');
  const managerCopy = {
    recommend: {
      managerTitle: `Application ready for approval: ${p.name}`,
      managerMessage: `${p.name} (${p.humanId}) in ${cityLabel} was verified by ${actorLabel} and is ready for final approval.`,
      managerCta: { label: 'Review application', route: `/super-admin/service-partners/${p.id}/review` },
    },
    approve: {
      managerTitle: `Partner approved: ${p.name}`,
      managerMessage: `${p.name} (${p.humanId}) in ${cityLabel} was approved by ${actorLabel}.${!p.city ? ` Waiting for ${cityLabel} to launch.` : ''}`,
      managerCta: { label: 'View partner', route: `/super-admin/service-partners/${p.id}` },
    },
    reject: {
      managerTitle: `Application rejected: ${p.name}`,
      managerMessage: `${p.name} (${p.humanId}) in ${cityLabel} was rejected by ${actorLabel}.${reason ? ` Reason: ${reason}` : ''}`,
      managerCta: { label: 'View application', route: `/super-admin/service-partners/${p.id}` },
    },
  };
  await notifyJourney(p, titles[action], message, {
    managers: action !== 'request_correction',
    ...(managerCopy[action] || {}),
    excludeUserIds: [actor.id],
  });
  return adminProfile(id, actor);
}

// ── List, summary and export ────────────────────────────────────────────────
const STATUS_TABS = { all: null, pending: 'Pending', active: 'Active', inactive: 'Inactive', rejected: 'Rejected', incomplete: 'Incomplete' };
const statusExpr = { $switch: { branches: [
  { case: { $eq: ['$app.state', 'DRAFT'] }, then: 'Incomplete' },
  { case: { $in: ['$app.state', REJECTED_STATES] }, then: 'Rejected' },
  { case: { $and: [{ $ne: [{ $ifNull: ['$app.state', null] }, null] }, { $ne: ['$app.state', 'APPROVED'] }] }, then: 'Pending' },
  { case: { $eq: ['$status', 'Active'] }, then: 'Active' },
  { case: { $eq: ['$status', 'Inactive'] }, then: 'Inactive' },
], default: 'Pending' } };

async function scopeMatch(actor) {
  if (actor.role === 'asm') {
    const area = await areaOfUser(actor.id);
    if (!area) throw new ApiError(403, 'No area is set up for your account');
    return partnerInArea(area);
  }
  if (actor.role === 'sub_admin') {
    const area = await resolveStaffArea(actor);
    if (!area) return {};
    if (!area.ids.length) return { _id: null };
    return partnerInArea(area);
  }
  return {};
}
async function buildPipeline(actor, f = {}) {
  const pre = [await scopeMatch(actor)];
  if (f.city) pre.push(mongoose.isValidObjectId(f.city) ? { city: new mongoose.Types.ObjectId(f.city) } : { serviceCityName: new RegExp(`^${esc(f.city)}$`, 'i') });
  if (f.state) pre.push({ serviceStateName: new RegExp(`^${esc(f.state)}$`, 'i') });
  if (f.asm) {
    const asm = mongoose.isValidObjectId(f.asm) ? await ASM.findById(f.asm).select('city zones') : null;
    pre.push(asm ? { city: { $in: cityIdsOf(asm).map(id => new mongoose.Types.ObjectId(id)) } } : { _id: null });
  }
  const post = [];
  if (f.police) post.push({ partnerStatus: 'Active' }, policeMatch(f.police));
  if (STATUS_TABS[f.status]) post.push({ partnerStatus: STATUS_TABS[f.status] });
  if (f.search) {
    const rx = new RegExp(esc(f.search.trim()), 'i');
    post.push({ $or: [{ name: rx }, { phone: rx }, { email: rx }, { humanId: rx }, { 'app.applicationId': rx }] });
  }
  if (f.partnerId) post.push({ humanId: new RegExp(`^${esc(f.partnerId.trim())}$`, 'i') });
  if (f.applicationId) post.push({ 'app.applicationId': new RegExp(`^${esc(f.applicationId.trim())}$`, 'i') });
  if (f.mobile) post.push({ phone: new RegExp(esc(f.mobile.trim())) });
  if (f.email) post.push({ email: new RegExp(esc(f.email.trim()), 'i') });
  if (f.name) post.push({ name: new RegExp(esc(f.name.trim()), 'i') });
  if (f.district) post.push({ 'app.profile.currentAddress.district': new RegExp(esc(f.district.trim()), 'i') });
  if (f.pincode) post.push({ $or: [{ 'app.profile.currentAddress.pincode': f.pincode.trim() }, { servicePincodes: f.pincode.trim() }] });
  if (f.category && mongoose.isValidObjectId(f.category)) {
    const cat = await Category.findById(f.category).select('key');
    post.push({ $or: [{ 'app.requestedCategories': new mongoose.Types.ObjectId(f.category), 'app.state': { $ne: 'APPROVED' } }, { approvedCategoryIds: new mongoose.Types.ObjectId(f.category) }, ...(cat ? [{ specs: cat.key }] : [])] });
  }
  if (f.brand && mongoose.isValidObjectId(f.brand)) {
    const brand = new mongoose.Types.ObjectId(f.brand), category = f.category && mongoose.isValidObjectId(f.category) ? new mongoose.Types.ObjectId(f.category) : null;
    post.push({ authorizedBrands: brand, ...(category ? { $or: [{ brandCategories: { $elemMatch: { brand, categories: category } } }, { 'brandCategories.brand': { $ne: brand } }] } : {}) });
  }
  if (f.assignee === 'me') post.push({ 'app.ekyc.assignedTo': new mongoose.Types.ObjectId(actor.id) });
  else if (f.assignee === 'none') post.push({ 'app.ekyc.assignedTo': null });
  else if (f.assignee && mongoose.isValidObjectId(f.assignee)) post.push({ 'app.ekyc.assignedTo': new mongoose.Types.ObjectId(f.assignee) });
  if (f.followUp === 'due') post.push({ $or: [{ 'app.ekyc.nextFollowUpAt': { $lte: endOfToday() } }, { 'app.ekyc.needsCall': true }], 'app.state': { $in: ['DRAFT', 'CHANGES_REQUESTED'] } });
  if (f.stage) post.push({ 'app.state': { $in: Object.keys(STATE_LABELS).filter(s => STATE_LABELS[s] === f.stage) } });
  if (f.from || f.to) post.push({ registeredAt: { ...(f.from ? { $gte: new Date(`${f.from}T00:00:00+05:30`) } : {}), ...(f.to ? { $lte: new Date(`${f.to}T23:59:59.999+05:30`) } : {}) } });
  return [
    { $match: { $and: pre.filter(q => Object.keys(q).length).concat([{}]) } },
    { $lookup: { from: ProviderOnboarding.collection.name, localField: '_id', foreignField: 'serviceProvider', as: 'app' } },
    { $set: { app: { $arrayElemAt: ['$app', 0] } } },
    { $set: { partnerStatus: statusExpr, policeBase: POLICE_BASE_EXPR, registeredAt: { $ifNull: ['$app.submittedAt', { $ifNull: ['$app.createdAt', '$createdAt'] }] } } },
    ...(post.length ? [{ $match: { $and: post } }] : []),
  ];
}

async function rowsFor(docs) {
  const asmByCity = await asmsByCity(docs.map(d => idOf(d.city)));
  const catIds = [...new Set(docs.flatMap(d => [...(d.app?.requestedCategories || []), ...(d.app?.approvedCategories || []), ...(d.approvedCategoryIds || [])]).map(String))];
  const cats = new Map((await Category.find({ _id: { $in: catIds } }).select('name').lean()).map(c => [String(c._id), c.name]));
  return docs.map(d => {
    const app = d.app || null, approved = app?.state === 'APPROVED';
    const categoryIds = (approved ? app.approvedCategories : app?.requestedCategories) || d.approvedCategoryIds || [];
    const categories = categoryIds.map(id => cats.get(String(id))).filter(Boolean);
    const docs_ = app?.documents || {};
    return {
      id: String(d._id), partnerId: ['Active', 'Inactive'].includes(d.partnerStatus) ? d.humanId : null, humanId: d.humanId, applicationId: app?.applicationId || null,
      name: d.name, phone: d.phone, email: d.email, city: d.serviceCityName || (app?.profile?.waitingForCity?.city ? `${app.profile.waitingForCity.city} (coming soon)` : ''), waitingForCity: app?.profile?.waitingForCity?.city ? { city: app.profile.waitingForCity.city, state: app.profile.waitingForCity.state || '' } : null, district: app?.profile?.currentAddress?.district || '', state: d.serviceStateName, pincode: app?.profile?.currentAddress?.pincode || '',
      categories: categories.length ? categories : d.specs || [], asm: asmByCity.get(idOf(d.city)) || null, registeredAt: d.registeredAt,
      partnerStatus: d.partnerStatus, stage: app ? STATE_LABELS[app.state] : null, availability: d.availability,
      kycStatus: app ? kycStatus(app) : (d.verification?.aadharStatus || 'Not submitted'),
      aadhaarStatus: docs_.aadhaar?.status || (app ? 'Not Submitted' : d.verification?.aadharStatus || 'Not Submitted'),
      panStatus: docs_.pan?.status || (app ? 'Not Submitted' : d.verification?.panStatus || 'Not Submitted'),
      licenceStatus: docs_.drivingLicence?.status || 'Not Submitted',
      skillStatus: app ? skillStatus(app) : (d.specs?.length ? 'Verified' : 'Not submitted'),
      bankStatus: docs_.bankProof?.status || 'Not Submitted',
      approvalDate: app?.finalAt || (app ? null : d.joinedAt) || null,
      remarks: app?.decisionReason || '',
      rating: d.rating || 0, completedJobs: d.completedJobsCount || 0,
      ekycStatus: app ? ekycStatus(app, d) : 'Not required', ekycAssignedTo: app?.ekyc?.assignedName || null, ekycRequests: app?.ekyc?.requestCount || 0,
      police: d.partnerStatus === 'Active' ? policeView(d) : null,
      nextFollowUpAt: app?.ekyc?.nextFollowUpAt || null, needsCall: Boolean(app?.ekyc?.needsCall), certified: hasCertification(d),
    };
  });
}

export async function listPartners(actor, f = {}) {
  const page = Math.max(1, Number(f.page) || 1), limit = Math.min(100, Math.max(1, Number(f.limit) || 20));
  // Police verification lists start with whoever has waited longest.
  const sortField = { name: { name: 1 }, oldest: { registeredAt: 1 } }[f.sort] || (f.police ? { policeBase: 1 } : { registeredAt: -1 });
  const [result] = await ServiceProvider.aggregate([...await buildPipeline(actor, f), { $facet: { items: [{ $sort: { ...sortField, _id: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit }], total: [{ $count: 'n' }] } }]);
  const total = result.total[0]?.n || 0;
  return { items: await rowsFor(result.items), meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}

export async function partnerSummary(actor) {
  const counts = await ServiceProvider.aggregate([...await buildPipeline(actor, {}), { $group: { _id: '$partnerStatus', n: { $sum: 1 } } }]);
  const by = Object.fromEntries(counts.map(c => [c._id, c.n]));
  const awaitingApproval = actor.role === 'super_admin' ? await ProviderOnboarding.countDocuments({ state: 'SUPER_ADMIN_REVIEW' }) : 0;
  const [due] = await ServiceProvider.aggregate([...await buildPipeline(actor, { followUp: 'due' }), { $count: 'n' }]);
  const [mine] = actor.role === 'onboarding_executive' ? await ServiceProvider.aggregate([...await buildPipeline(actor, { assignee: 'me', status: 'incomplete' }), { $count: 'n' }]) : [];
  const police = {};
  if (actor.role !== 'onboarding_executive') await Promise.all(['overdue', 'check', 'soon'].map(async key => { const [row] = await ServiceProvider.aggregate([...await buildPipeline(actor, { police: key }), { $count: 'n' }]); police[key] = row?.n || 0; }));
  return { police, total: counts.reduce((s, c) => s + c.n, 0), active: by.Active || 0, pending: by.Pending || 0, inactive: by.Inactive || 0, rejected: by.Rejected || 0, incomplete: by.Incomplete || 0, awaitingApproval, followUpsDue: due?.n || 0, assignedToMe: mine?.n || 0 };
}

export const EXPORT_COLUMNS = [
  ['Partner ID', r => r.partnerId || ''], ['Application ID', r => r.applicationId || ''], ['Full Name', r => r.name], ['Mobile Number', r => r.phone || ''], ['Email Address', r => r.email || ''],
  ['City', r => r.city || ''], ['District', r => r.district], ['State', r => r.state || ''], ['PIN Code', r => r.pincode], ['Service Categories', r => r.categories.join(', ')],
  ['Assigned ASM', r => r.asm?.name || 'Super Admin queue'], ['Registration Date', r => fmtDate(r.registeredAt)], ['KYC Status', r => r.kycStatus], ['Aadhaar Verification Status', r => r.aadhaarStatus],
  ['PAN Verification Status', r => r.panStatus], ['Driving Licence Status', r => r.licenceStatus], ['Skill Verification Status', r => r.skillStatus], ['Bank Verification Status', r => r.bankStatus],
  ['Partner Status', r => (r.partnerStatus === 'Incomplete' ? 'E-KYC pending' : r.partnerStatus)], ['Approval Date', r => fmtDate(r.approvalDate)], ['Remarks', r => r.remarks],
];
// Added only when the export is made from the police verification lists.
const POLICE_COLUMNS = [['Police Verification', r => r.police?.status || ''], ['Police Verification Due', r => fmtDate(r.police?.dueAt)], ['Last Police Upload', r => fmtDate(r.police?.lastUploadedAt)], ['Reminders Sent', r => String(r.police?.remindersSent || 0)]];
function endOfToday() { const d = new Date(Date.now() + 5.5 * 36e5); d.setUTCHours(23, 59, 59, 999); return new Date(d.getTime() - 5.5 * 36e5); }
function fmtDate(v) { return v ? new Date(v).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }).replace(/\//g, '-') : ''; }
// A cell starting with = + - @ would run as a formula when the file is opened.
const safeCell = v => (/^[=+\-@\t\r]/.test(String(v)) ? `'${v}` : String(v ?? ''));

export async function exportPartners(actor, f = {}, format = 'xlsx') {
  const docs = await ServiceProvider.aggregate([...await buildPipeline(actor, f), { $sort: { registeredAt: -1, _id: -1 } }, { $limit: 20000 }]);
  const rows = await rowsFor(docs);
  const columns = f.police ? [...EXPORT_COLUMNS, ...POLICE_COLUMNS] : EXPORT_COLUMNS;
  const stamp = new Date().toISOString().slice(0, 10);
  const scope = f.police ? `police-verification-${f.police}-` : STATUS_TABS[f.status] ? `${STATUS_TABS[f.status].toLowerCase()}-` : '';
  const filename = `ncc-service-partners-${scope}${stamp}.${format}`;
  const values = rows.map(r => columns.map(([, get]) => safeCell(get(r))));
  let buffer, contentType;
  if (format === 'csv') {
    const line = cells => cells.map(c => (/[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',');
    buffer = Buffer.from(`﻿${[line(columns.map(([h]) => h)), ...values.map(line)].join('\r\n')}\r\n`, 'utf8');
    contentType = 'text/csv; charset=utf-8';
  } else {
    const book = new ExcelJS.Workbook();
    book.creator = 'Nigam Care Company'; book.created = new Date();
    const sheet = book.addWorksheet('Service Partners', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = columns.map(([header]) => ({ header, key: header, width: Math.max(14, header.length + 4) }));
    values.forEach(v => sheet.addRow(v));
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D47A1' } };
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
    const info = book.addWorksheet('Export details');
    const by = await officerName(actor);
    const filters = Object.entries(f).filter(([k, v]) => v && !['page', 'limit', 'format'].includes(k)).map(([k, v]) => `${k}: ${v}`).join('; ') || 'None';
    [['Exported by', by], ['Exported at', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })], ['Records', rows.length], ['Filters', filters], ['Note', 'Aadhaar numbers, document images, passwords and full bank account numbers are never included.']].forEach(r => info.addRow(r));
    info.getColumn(1).width = 16; info.getColumn(2).width = 90; info.getColumn(1).font = { bold: true };
    buffer = Buffer.from(await book.xlsx.writeBuffer());
    contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  await logAudit({ user: actor.id, action: `Exported ${rows.length} service partner record(s) as ${format.toUpperCase()}`, type: 'System', entityType: 'ServicePartnerExport', meta: { format, count: rows.length, filters: Object.fromEntries(Object.entries(f).filter(([k, v]) => v && !['page', 'limit', 'format'].includes(k))) } });
  return { buffer, filename, contentType, count: rows.length };
}

// ── Housekeeping ────────────────────────────────────────────────────────────
/** Applications from before the 5-step form get an Application ID and their Aadhaar copies as documents. */
export async function migrateApplications() {
  let updated = 0;
  for await (const app of ProviderOnboarding.find({ applicationId: { $exists: false } }).cursor()) {
    const provider = await ServiceProvider.findById(app.serviceProvider).select('verification name');
    const set = { applicationId: await generateHumanId(ID_PREFIXES.APPLICATION) };
    const front = provider?.verification?.aadharFrontUrl, back = provider?.verification?.aadharBackUrl;
    if ((front || back) && !app.documents?.aadhaar?.files?.length) {
      const verified = app.state === 'APPROVED' && app.documentReview?.aadhar === 'Verified';
      set['documents.aadhaar'] = {
        status: front && back ? (verified ? 'Verified' : 'Submitted') : 'Not Submitted',
        files: [front && { side: 'front', ref: front }, back && { side: 'back', ref: back }].filter(Boolean),
        ...(verified ? { source: 'Checked in the earlier onboarding process', verifiedAt: app.finalAt || app.updatedAt, authenticity: 'Not checked' } : {}),
        history: [{ status: front && back ? (verified ? 'Verified' : 'Submitted') : 'Not Submitted', note: 'Carried over from the earlier registration form', at: new Date() }],
      };
    }
    if (!app.submittedAt && app.state !== 'DRAFT') set.submittedAt = app.createdAt;
    await ProviderOnboarding.updateOne({ _id: app._id, applicationId: { $exists: false } }, { $set: set });
    updated++;
  }
  return { updated };
}

/** A verified licence that has run out must be uploaded again. */
export async function sweepExpiredLicences(now = new Date()) {
  const expired = await ProviderOnboarding.find({ 'documents.drivingLicence.status': 'Verified', 'documents.drivingLicence.details.expiryDate': { $lt: now } });
  for (const app of expired) {
    const moved = await ProviderOnboarding.updateOne({ _id: app._id, 'documents.drivingLicence.status': 'Verified' }, {
      $set: { 'documents.drivingLicence.status': 'Re-upload Required', 'documents.drivingLicence.partnerMessage': 'Your driving licence has expired. Please upload your renewed licence.' },
      $push: { 'documents.drivingLicence.history': { status: 'Re-upload Required', note: 'Licence expiry date has passed', at: now }, events: { action: 'document.expired', at: now, message: 'Driving licence expired; renewed licence requested' } },
      $inc: { revision: 1 },
    });
    if (moved.modifiedCount) {
      const provider = await ServiceProvider.findById(app.serviceProvider);
      if (provider) await notifyJourney(provider, 'Your driving licence has expired', 'Please upload your renewed driving licence so NCC can verify it again.', { managers: true });
    }
  }
  return { expired: expired.length };
}

// ── E-KYC follow-up (Super Admin, ASM, Onboarding Executive) ───────────────
const EKYC_OPEN = ['DRAFT', 'CHANGES_REQUESTED'];
export const FOLLOW_UP_OUTCOMES = ['Called – will complete E-KYC', 'Called – no answer', 'Call back later', 'Helped complete E-KYC', 'Documents not available yet', 'Not interested', 'Wrong number', 'Other'];

/** Asks one or more partners to complete E-KYC. Partners who already finished it are skipped. */
export async function requestEkyc(ids, actor, message) {
  const byName = await officerName(actor);
  const text = message?.trim() || 'Please complete your E-KYC in the NCC Partner app so we can verify you and start sending jobs.';
  const sent = [], skipped = [];
  for (const id of ids) {
    const { provider, app } = await scopedRecords(id, actor).catch(() => ({}));
    if (!provider || !app || !EKYC_OPEN.includes(app.state)) { skipped.push(id); continue; }
    const now = new Date();
    await ProviderOnboarding.updateOne({ _id: app._id }, {
      $inc: { 'ekyc.requestCount': 1 }, $set: { 'ekyc.lastRequestAt': now },
      $push: { 'ekyc.requests': { at: now, channel: 'manual', by: actor.id, byName, message: text }, events: { action: 'ekyc.requested', actor: actor.id, actorRole: actor.role, actorName: byName, at: now, message: 'E-KYC request sent' } },
    });
    await sendEkycRequest(provider, text);
    sent.push(id);
  }
  await logAudit({ user: actor.id, action: `Sent E-KYC request to ${sent.length} partner(s)`, type: 'User', entityType: 'EkycRequest', meta: { sent: sent.length, skipped: skipped.length } });
  return { sent: sent.length, skipped: skipped.length };
}

/** Staff who can be given a partner to help: onboarding executives, ASMs and Super Admins. */
export async function ekycAssignees() {
  const users = await User.find({ role: { $in: ['onboarding_executive', 'asm', 'super_admin'] }, status: 'Active' }).select('name role email').sort({ role: 1, name: 1 }).lean();
  const asms = await ASM.find({ user: { $in: users.filter(u => u.role === 'asm').map(u => u._id) } }).populate('city zones', 'name').lean();
  const area = new Map(asms.map(a => [String(a.user), [a.city, ...(a.zones || [])].filter(c => c?.name).map(c => c.name).join(', ')]));
  const roleName = { onboarding_executive: 'Onboarding Executive', asm: 'ASM', super_admin: 'Super Admin' };
  return users.map(u => ({ id: String(u._id), name: u.name || u.email, role: u.role, label: `${u.name || u.email} · ${roleName[u.role]}${area.get(String(u._id)) ? ` (${area.get(String(u._id))})` : ''}` }));
}

export async function assignEkyc(id, actor, userId) {
  const byName = await officerName(actor);
  let assignee = null;
  if (userId) {
    assignee = await User.findOne({ _id: userId, role: { $in: ['onboarding_executive', 'asm', 'super_admin'] }, status: 'Active' }).select('name email role');
    if (!assignee) throw new ApiError(400, 'Choose an active onboarding executive, ASM or Super Admin');
  }
  const { provider, app } = await scopedRecords(id, actor);
  if (!app) throw new ApiError(404, 'Application not found');
  app.ekyc.assignedTo = assignee?._id || undefined; app.ekyc.assignedName = assignee ? assignee.name || assignee.email : undefined; app.ekyc.assignedAt = assignee ? new Date() : undefined;
  app.events.push({ action: 'ekyc.assigned', actor: actor.id, actorRole: actor.role, actorName: byName, message: assignee ? `Assigned to ${app.ekyc.assignedName} for E-KYC help` : 'E-KYC helper removed' });
  await app.save();
  if (assignee && String(assignee._id) !== String(actor.id)) {
    await emitNotification('provider.onboarding', { user: String(assignee._id), title: 'Partner assigned to you', message: `Help ${provider.name} (${provider.phone}) complete E-KYC.`, route: `/super-admin/service-partners/${provider.id}` }).catch(() => {});
  }
  return adminProfile(id, actor);
}

export async function addFollowUp(id, actor, { outcome, note, nextAt }) {
  if (!FOLLOW_UP_OUTCOMES.includes(outcome)) throw new ApiError(400, 'Choose what happened');
  const byName = await officerName(actor);
  const { app } = await scopedRecords(id, actor);
  if (!app) throw new ApiError(404, 'Application not found');
  const now = new Date();
  app.ekyc.followUps.push({ at: now, by: actor.id, byName, outcome, note, nextAt });
  app.ekyc.nextFollowUpAt = nextAt || undefined;
  app.ekyc.needsCall = false;
  if (!app.ekyc.assignedTo && actor.role !== 'super_admin') { app.ekyc.assignedTo = actor.id; app.ekyc.assignedName = byName; app.ekyc.assignedAt = now; }
  app.events.push({ action: 'ekyc.follow_up', actor: actor.id, actorRole: actor.role, actorName: byName, message: `${outcome}${note ? `: ${note}` : ''}${nextAt ? ` · next follow-up ${new Date(nextAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}` : ''}` });
  await app.save();
  return adminProfile(id, actor);
}

// Assisted E-KYC: staff fill in the same steps for the partner. Everything they
// enter is recorded under their own name.
async function assisted(id, actor, what, fn) {
  const { provider, app } = await scopedRecords(id, actor);
  if (!app) throw new ApiError(404, 'Application not found');
  const result = await fn(provider);
  const byName = await officerName(actor);
  await ProviderOnboarding.updateOne({ _id: app._id }, { $push: { events: { action: 'ekyc.assisted', actor: actor.id, actorRole: actor.role, actorName: byName, at: new Date(), message: `${what} by ${byName} on the partner's behalf` } } });
  return result;
}
export async function assistedView(id, actor) { const { provider } = await scopedRecords(id, actor); return getOwnApplication(provider._id); }
export const assistedSaveStep = (id, actor, step, body) => assisted(id, actor, `Step ${step} saved`, p => saveStep(p._id, actor, step, body));
export const assistedUpload = (id, actor, key, files) => assisted(id, actor, `${DOCUMENTS[key]?.label || 'Document'} uploaded`, p => uploadDocument(p._id, actor, key, files));
export const assistedSubmit = (id, actor) => assisted(id, actor, 'E-KYC submitted', p => submitApplication(p._id, actor));
export async function assistedDocumentLink(id, actor, key, side) { const { provider } = await scopedRecords(id, actor); return ownDocumentLink(provider._id, key, side); }
export async function assistedContactSend(id, actor, body) { const { provider } = await scopedRecords(id, actor); return sendOwnContactOtp(provider, body); }
export async function assistedContactVerify(id, actor, body) { const { provider } = await scopedRecords(id, actor); return confirmOwnContact(provider, actor, body); }

/**
 * Automatic E-KYC reminders: on registration (day 0), day 3 and day 7. After the
 * third, a partner who still has not submitted is flagged for a call.
 */
export async function runEkycReminders(now = new Date()) {
  const day = 864e5;
  // Applications started before E-KYC existed have no ekyc block at all, so match a missing count too.
  const due = await ProviderOnboarding.find({ state: 'DRAFT', 'profile.waitingForCity.city': null, 'ekyc.requestCount': { $not: { $gte: 3 } }, $or: [{ 'ekyc.lastRequestAt': null }, { 'ekyc.lastRequestAt': { $lte: new Date(now - 3 * day) } }] }).limit(500);
  let sent = 0, flagged = 0;
  for (const app of due) {
    const count = (app.ekyc?.requestCount || 0) + 1;
    // Day 7 is four days after day 3.
    if (count === 3 && app.ekyc?.lastRequestAt && now - app.ekyc.lastRequestAt < 4 * day) continue;
    const before = app.ekyc?.requestCount || 0;
    const moved = await ProviderOnboarding.updateOne({ _id: app._id, state: 'DRAFT', 'ekyc.requestCount': before ? before : { $in: [0, null] } }, {
      $set: { 'ekyc.requestCount': count, 'ekyc.lastRequestAt': now, ...(count >= 3 ? { 'ekyc.needsCall': true, 'ekyc.nextFollowUpAt': app.ekyc?.nextFollowUpAt || now } : {}) },
      $push: { 'ekyc.requests': { at: now, channel: 'auto', message: `Automatic reminder ${count - 1}` }, events: { action: 'ekyc.reminder', at: now, message: count >= 3 ? 'Final automatic E-KYC reminder sent; flagged for a call' : 'Automatic E-KYC reminder sent' } },
    });
    if (!moved.modifiedCount) continue;
    const provider = await ServiceProvider.findById(app.serviceProvider);
    if (provider) await sendEkycRequest(provider, 'Reminder: please complete your E-KYC in the NCC Partner app to start receiving jobs.');
    sent++; if (count >= 3) flagged++;
  }
  return { sent, flagged };
}

// ── Onboarding executives (Super Admin only) ────────────────────────────────
export async function listExecutives() {
  const users = await User.find({ role: 'onboarding_executive' }).select('name email phone status createdAt').sort({ createdAt: -1 }).lean();
  const counts = await ProviderOnboarding.aggregate([{ $match: { 'ekyc.assignedTo': { $in: users.map(u => u._id) }, state: { $in: EKYC_OPEN } } }, { $group: { _id: '$ekyc.assignedTo', n: { $sum: 1 } } }]);
  const open = new Map(counts.map(c => [String(c._id), c.n]));
  return users.map(u => ({ id: String(u._id), name: u.name, email: u.email, phone: u.phone, status: u.status, createdAt: u.createdAt, openPartners: open.get(String(u._id)) || 0 }));
}
export async function createExecutive(actor, { name, email, phone, password }) {
  const lower = email.trim().toLowerCase();
  if (await User.exists({ role: 'onboarding_executive', $or: [{ email: lower }, ...(phone ? [{ phone }] : [])] })) throw new ApiError(409, 'An onboarding executive already uses this email or mobile number');
  const user = await User.create({ role: 'onboarding_executive', name, email: lower, ...(phone ? { phone } : {}), passwordHash: await hashPassword(password), status: 'Active', mustChangePassword: true });
  await logAudit({ user: actor.id, action: `Created onboarding executive ${name}`, type: 'User', entityType: 'User', entityId: user._id });
  return { id: user.id, name, email: lower, phone, status: 'Active' };
}
export async function setExecutiveStatus(actor, id, status) {
  const user = await User.findOneAndUpdate({ _id: id, role: 'onboarding_executive' }, { $set: { status } }, { new: true });
  if (!user) throw new ApiError(404, 'Onboarding executive not found');
  await logAudit({ user: actor.id, action: `${status === 'Active' ? 'Reactivated' : 'Suspended'} onboarding executive ${user.name}`, type: 'User', entityType: 'User', entityId: user._id });
  return { id: user.id, status: user.status };
}
