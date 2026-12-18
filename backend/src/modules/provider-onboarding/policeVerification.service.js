// Police verification every 2 months: the partner's upload, NCC's check of it,
// and the reminders. Nothing here blocks a partner by itself; NCC follows up
// and suspends the account if it decides to.
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { User } from '../auth/user.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { runInTransaction } from '../../utils/transaction.js';
import { logAudit } from '../shared/auditLog.js';
import { sendSms } from '../notifications/providers/sms.provider.js';
import { PoliceVerification } from './policeVerification.model.js';
import { storePrivateKyc, removePrivateKyc, privateKycLink } from './kycStorage.js';
import { notifyJourney, scopedProvider } from './onboarding.service.js';
import { POLICE_SOON_DAYS, POLICE_BASE_EXPR, policeCutoff, policeReminderStage, policeView } from './policeVerification.js';

const PARTNER_ROUTE = '/service-provider/verification';
const onDate = v => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const staffName = async actor => (await User.findById(actor.id).select('name'))?.name || actor.role;
const historyOf = (providerId, { admin = false } = {}) => PoliceVerification.find({ serviceProvider: providerId }).sort({ uploadedAt: -1, _id: -1 }).lean()
  .then(rows => rows.map(r => ({ id: String(r._id), status: r.status, uploadedAt: r.uploadedAt, reviewedAt: r.reviewedAt || null, message: r.message || '', ...(admin ? { reviewedByName: r.reviewedByName || '' } : {}) })));

/** Only working partners need it; applicants and suspended partners do not. */
export const policeApplies = provider => provider.status === 'Active';

async function tell(provider, title, message) {
  await notifyJourney(provider, title, message, { route: PARTNER_ROUTE, cta: 'Upload document' });
  await sendSms({ to: provider.phone, body: `Nigam Care: ${/[.!?]$/.test(message) ? message : `${message}.`} Open the NCC Partner app > Profile > KYC & Verification.` }).catch(err => console.warn('[police] SMS failed:', err.message));
}

// ── The partner ─────────────────────────────────────────────────────────────
export async function ownPolice(providerId) {
  const provider = await ServiceProvider.findById(providerId);
  if (!provider) throw new ApiError(404, 'Partner not found');
  if (!policeApplies(provider)) return { applies: false, history: [] };
  const { remindersSent, lastReminderAt, lastReminderBy, ...view } = policeView(provider);
  return { applies: true, ...view, history: await historyOf(providerId) };
}

export async function uploadPolice(provider, file) {
  if (!policeApplies(provider)) throw new ApiError(409, 'You can upload this once your account is active');
  if (!file) throw new ApiError(400, 'Choose your police verification document');
  if (!policeView(provider).canUpload) throw new ApiError(409, 'NCC is already checking the document you uploaded');
  const ref = await storePrivateKyc(file, { label: 'your police verification document' });
  try {
    await runInTransaction(async session => {
      const now = new Date();
      // Two taps at once: only the first one is accepted.
      const moved = await ServiceProvider.updateOne({ _id: provider._id, status: 'Active', 'policeVerification.status': { $ne: 'Submitted' } }, { $set: { 'policeVerification.status': 'Submitted', 'policeVerification.uploadedAt': now }, $unset: { 'policeVerification.message': 1 } }, { session });
      if (!moved.modifiedCount) throw new ApiError(409, 'NCC is already checking the document you uploaded');
      await PoliceVerification.create([{ serviceProvider: provider._id, file: { ref, contentType: file.mimetype }, uploadedAt: now }], { session });
    }, { required: true });
  } catch (err) { await removePrivateKyc(ref).catch(() => {}); throw err; }
  await notifyJourney(provider, 'Police verification uploaded', `${provider.name} uploaded a police verification document. Please check it.`, { managers: true, partner: false, tab: 'police', cta: 'Check document' });
  return ownPolice(provider._id);
}

async function fileLink(providerId, submissionId) {
  const row = await PoliceVerification.findOne({ _id: submissionId, serviceProvider: providerId });
  if (!row) throw new ApiError(404, 'Document not found');
  return privateKycLink(row.file.ref);
}
export const ownPoliceFile = (providerId, submissionId) => fileLink(providerId, submissionId);

// ── NCC staff ───────────────────────────────────────────────────────────────
export async function adminPolice(provider) {
  return { applies: policeApplies(provider), ...policeView(provider), history: await historyOf(provider._id, { admin: true }) };
}
export async function adminPoliceFile(id, actor, submissionId) {
  const provider = await scopedProvider(id, actor);
  return fileLink(provider._id, submissionId);
}

/** Accepting a copy starts the next 2 months from the day it was uploaded, not the day NCC checked it. */
export async function reviewPolice(id, actor, submissionId, { action, message }) {
  const byName = await staffName(actor), accepted = action === 'accept';
  if (!accepted && !message?.trim()) throw new ApiError(400, 'Tell the partner what is wrong and what to upload');
  const provider = await runInTransaction(async session => {
    const sp = await scopedProvider(id, actor, session);
    const row = await PoliceVerification.findOneAndUpdate({ _id: submissionId, serviceProvider: sp._id, status: 'Submitted' }, { $set: { status: accepted ? 'Verified' : 'Rejected', reviewedAt: new Date(), reviewedBy: actor.id, reviewedByName: byName, ...(accepted ? {} : { message: message.trim() }) } }, { new: true, session });
    if (!row) throw new ApiError(409, 'This document has already been checked. Reload and try again.');
    await ServiceProvider.updateOne({ _id: sp._id }, accepted
      ? { $set: { 'policeVerification.status': 'Verified', 'policeVerification.validFrom': row.uploadedAt, 'policeVerification.autoReminders': 0, 'policeVerification.remindersSent': 0 }, $unset: { 'policeVerification.message': 1, 'policeVerification.lastReminderAt': 1, 'policeVerification.lastReminderBy': 1 } }
      // They are being told right now, so the automatic reminder for today is not needed too.
      : { $set: { 'policeVerification.status': 'Rejected', 'policeVerification.message': message.trim(), 'policeVerification.autoReminders': policeReminderStage(sp) } }, { session });
    await logAudit({ user: actor.id, entityType: 'ServiceProvider', entityId: sp._id, action: `Police verification ${accepted ? 'accepted' : 'sent back'} for ${sp.name}`, type: 'User', fromStatus: 'Submitted', toStatus: row.status, reason: message }, { session });
    return ServiceProvider.findById(sp._id).session(session);
  }, { required: true });
  if (accepted) await notifyJourney(provider, 'Police verification accepted', `Thank you. Your next police verification document is due by ${onDate(policeView(provider).dueAt)}.`, { route: PARTNER_ROUTE, cta: 'View' });
  else await tell(provider, 'Please upload your police verification again', message.trim());
}

/** "Send reminder" on one or many partners. Anyone whose copy is being checked, or not working now, is skipped. */
export async function remindPolice(ids, actor, message) {
  const byName = await staffName(actor);
  let sent = 0, skipped = 0;
  for (const id of new Set(ids)) {
    const provider = await scopedProvider(id, actor).catch(() => null);
    const view = provider && policeView(provider);
    if (!provider || !policeApplies(provider) || !view.canUpload) { skipped++; continue; }
    await ServiceProvider.updateOne({ _id: provider._id }, { $inc: { 'policeVerification.remindersSent': 1 }, $set: { 'policeVerification.lastReminderAt': new Date(), 'policeVerification.lastReminderBy': byName } });
    await tell(provider, 'Upload your police verification document', message?.trim() || `Please upload your police verification document. It ${view.status === 'Overdue' ? 'was' : 'is'} due on ${onDate(view.dueAt)}.`);
    sent++;
  }
  await logAudit({ user: actor.id, action: `Sent police verification reminder to ${sent} partner(s)`, type: 'User', entityType: 'PoliceVerification', meta: { sent, skipped } });
  return { sent, skipped };
}

/**
 * Automatic reminders: 10 days before the due date, on the due date and a week
 * after. A partner who has missed more than one gets only the latest. After the
 * third they stay in the Overdue list for NCC to call.
 */
export async function runPoliceReminders(now = new Date()) {
  const due = await ServiceProvider.find({ status: 'Active', 'policeVerification.status': { $ne: 'Submitted' }, 'policeVerification.autoReminders': { $not: { $gte: 3 } }, $expr: { $lte: [POLICE_BASE_EXPR, policeCutoff(POLICE_SOON_DAYS, now)] } });
  let sent = 0;
  for (const provider of due) {
    const stage = policeReminderStage(provider, now), before = provider.policeVerification?.autoReminders || 0;
    if (stage <= before) continue;
    // The server runs several processes; only the one that moves the counter sends.
    const moved = await ServiceProvider.updateOne({ _id: provider._id, status: 'Active', 'policeVerification.status': { $ne: 'Submitted' }, 'policeVerification.autoReminders': before || { $in: [0, null] } }, { $set: { 'policeVerification.autoReminders': stage, 'policeVerification.lastReminderAt': now, 'policeVerification.lastReminderBy': 'Automatic' }, $inc: { 'policeVerification.remindersSent': 1 } });
    if (!moved.modifiedCount) continue;
    const date = onDate(policeView(provider, now).dueAt);
    if (stage === 1) await tell(provider, 'Upload your police verification document', `Your police verification document is due by ${date}. Please upload it.`);
    else await tell(provider, 'Your police verification is overdue', `Your police verification document was due on ${date}. Please upload it now.`);
    sent++;
  }
  return { sent };
}

/** For an account being deleted: its stored documents go with it. */
export async function deletePolice(providerId) {
  const rows = await PoliceVerification.find({ serviceProvider: providerId }).lean();
  await PoliceVerification.deleteMany({ serviceProvider: providerId });
  await Promise.allSettled(rows.map(r => removePrivateKyc(r.file.ref)));
}
