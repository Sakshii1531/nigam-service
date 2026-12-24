import { randomInt } from 'node:crypto';
import { ServiceProviderSkill } from './serviceProviderSkill.model.js';
import { SkillQuestion } from './skillQuestion.model.js';
import { SkillAssessment } from './skillAssessment.model.js';
import { ServiceProvider } from './serviceProvider.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { ID_PREFIXES } from '../../config/constants.js';
import { generateHumanId } from '../shared/idGenerator.js';
import { escapeRegex } from '../shared/brandWarranty.js';
import { logAudit } from '../shared/auditLog.js';
import { runInTransaction } from '../../utils/transaction.js';
import { emit as emitNotification, emitToAdmins } from '../notifications/notification.service.js';
import { syncPartner } from '../partner-growth/progress.service.js';

// Partner Skill & Certification (client requirements V1.0): pick a category,
// take its MCQ test, pass, super admin approves, certificate is issued.
// Questions are chosen, scored and checked here; the app only sends choices.
// A certificate does not change which jobs a partner is offered.

const idOf = (v) => String(v?._id || v);
const liveKeyFor = (provider, skill) => `${idOf(provider)}:${idOf(skill)}`;

/** Correct answers needed, e.g. 9 of 10 at 85%. */
export const neededToPass = (total, passPercent) => Math.ceil((total * passPercent) / 100);

function grade(questions, { marksPerQuestion, passPercent }) {
  const total = questions.length;
  const correctCount = questions.filter((q) => q.selectedIndex === q.correctIndex).length;
  return {
    correctCount,
    score: correctCount * marksPerQuestion,
    totalMarks: total * marksPerQuestion,
    // Rounded down, so 84.99% can never be shown as the 85% pass mark.
    percentage: total ? Math.floor((correctCount * 10000) / total) / 100 : 0,
    // Whole numbers only, so rounding can never decide a pass.
    passed: total > 0 && correctCount * 100 >= passPercent * total,
  };
}

/** What a partner may see of an attempt. Never includes the correct answers. */
function partnerView(attempt) {
  const a = attempt.toJSON();
  return {
    id: a.id, skillId: a.skill, skillName: a.skillName, status: a.status,
    totalQuestions: a.totalQuestions, passPercent: a.passPercent, neededToPass: neededToPass(a.totalQuestions, a.passPercent),
    marksPerQuestion: a.marksPerQuestion, correctCount: a.correctCount, score: a.score, totalMarks: a.totalMarks, percentage: a.percentage,
    startedAt: a.createdAt, submittedAt: a.submittedAt, decidedAt: a.decidedAt, rejectionReason: a.rejectionReason,
    certificate: a.status === 'Approved' && a.certificateId ? certificateView(attempt) : null,
  };
}

const certificateView = (a) => ({
  id: a.certificateId, title: a.certificateTitle, skill: a.skillName, partnerName: a.partnerName, partnerCode: a.partnerCode,
  score: a.score, totalMarks: a.totalMarks, percentage: a.percentage, issuedAt: a.decidedAt,
});

/** Whether another attempt is allowed now, given this category's finished attempts. */
function retakeStanding(config, finished, now = new Date()) {
  if (!finished.length) return { allowed: true, attemptsLeft: config.maxAttempts || null };
  if (!config.retakeAllowed) return { allowed: false, reason: 'Retakes are not allowed for this assessment', attemptsLeft: 0 };
  const attemptsLeft = config.maxAttempts ? Math.max(0, config.maxAttempts - finished.length) : null;
  if (attemptsLeft === 0) return { allowed: false, reason: 'You have used all attempts for this assessment', attemptsLeft };
  const last = Math.max(...finished.map((a) => new Date((a.status === 'Rejected' && a.decidedAt) || a.submittedAt).getTime()));
  const availableAt = new Date(last + config.retakeAfterHours * 3600000);
  if (availableAt > now) return { allowed: false, reason: 'You can retake this assessment later', availableAt, attemptsLeft };
  return { allowed: true, attemptsLeft };
}

async function activeQuestionCounts() {
  const rows = await SkillQuestion.aggregate([{ $match: { isArchived: false } }, { $group: { _id: '$skill', n: { $sum: 1 } } }]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

// ─── Partner ─────────────────────────────────────────────────────────────

export async function partnerOverview(provider) {
  const [skills, attempts, counts] = await Promise.all([
    ServiceProviderSkill.find().sort({ group: 1, name: 1 }),
    SkillAssessment.find({ provider: provider._id }).sort({ createdAt: -1 }),
    activeQuestionCounts(),
  ]);
  const categories = [];
  for (const skill of skills) {
    const mine = attempts.filter((a) => idOf(a.skill) === skill.id);
    const live = mine.find((a) => a.liveKey);
    const config = skill.assessment;
    const ready = skill.isActive && config.enabled && (counts.get(skill.id) || 0) >= config.totalQuestions;
    // A test already started can be finished even if NCC has since switched it off.
    if (!ready && live?.status !== 'In Progress') continue;
    const standing = retakeStanding(config, mine.filter((a) => ['Failed', 'Rejected'].includes(a.status)));
    categories.push({
      id: skill.id, name: skill.name, group: skill.group || '',
      totalQuestions: config.totalQuestions, passPercent: config.passPercent, marksPerQuestion: config.marksPerQuestion,
      neededToPass: neededToPass(config.totalQuestions, config.passPercent),
      status: live?.status || mine[0]?.status || 'Not started',
      attemptId: live?.id || null,
      canStart: !live && standing.allowed,
      blockedReason: live ? null : standing.reason || null,
      retakeAt: standing.availableAt || null,
      attemptsLeft: standing.attemptsLeft,
    });
  }
  return { categories, attempts: attempts.map(partnerView) };
}

async function ownAttempt(provider, id) {
  const attempt = await SkillAssessment.findOne({ _id: id, provider: provider._id }).select('+questions');
  if (!attempt) throw new ApiError(404, 'Assessment not found');
  return attempt;
}

export async function getAttempt(provider, id) {
  const attempt = await ownAttempt(provider, id);
  const view = partnerView(attempt);
  // Questions are shown only while the test is open, so retakes stay fair.
  if (attempt.status === 'In Progress') view.questions = attempt.questions.map((q) => ({ text: q.text, options: [...q.options] }));
  return view;
}

/**
 * Starts a test, or returns the one already open. Starting again never draws
 * new questions, so a partner cannot restart to find easier ones.
 */
export async function startAttempt(provider, skillId) {
  if (!['Active', 'Pending'].includes(provider.status)) throw new ApiError(403, 'Only active or onboarding partners can take assessments');
  const liveKey = liveKeyFor(provider, skillId);
  const resume = async () => {
    const live = await SkillAssessment.findOne({ liveKey });
    if (!live) return null;
    if (live.status === 'In Progress') return getAttempt(provider, live.id);
    throw new ApiError(409, live.status === 'Approved' ? 'You are already certified in this category' : 'Your result is waiting for NCC approval');
  };
  const open = await resume();
  if (open) return open;

  const skill = await ServiceProviderSkill.findById(skillId);
  const config = skill?.assessment;
  if (!skill?.isActive || !config.enabled) throw new ApiError(404, 'This assessment is not available');
  const [finished, bank] = await Promise.all([
    SkillAssessment.find({ provider: provider._id, skill: skill._id, status: { $in: ['Failed', 'Rejected'] } }),
    SkillQuestion.find({ skill: skill._id, isArchived: false }),
  ]);
  const standing = retakeStanding(config, finished);
  if (!standing.allowed) throw new ApiError(409, standing.reason, standing.availableAt ? { availableAt: standing.availableAt } : undefined);
  if (bank.length < config.totalQuestions) throw new ApiError(409, 'This assessment is being updated. Please try again later.');

  for (let i = bank.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [bank[i], bank[j]] = [bank[j], bank[i]];
  }
  try {
    const attempt = await SkillAssessment.create({
      provider: provider._id, skill: skill._id, skillName: skill.name, liveKey,
      questions: bank.slice(0, config.totalQuestions).map((q) => ({ question: q._id, text: q.text, options: q.options, correctIndex: q.correctIndex })),
      totalQuestions: config.totalQuestions, marksPerQuestion: config.marksPerQuestion, passPercent: config.passPercent,
    });
    return getAttempt(provider, attempt.id);
  } catch (err) {
    if (err.code !== 11000) throw err;
    // Two taps at once: both get the same test.
    const other = await resume();
    if (!other) throw new ApiError(409, 'Please try again');
    return other;
  }
}

export async function submitAttempt(provider, id, answers) {
  const attempt = await ownAttempt(provider, id);
  // A repeated request (slow network, double tap) gets the saved result.
  if (attempt.status !== 'In Progress') return partnerView(attempt);
  if (answers.length !== attempt.questions.length) throw new ApiError(400, 'Answer every question before submitting');
  const questions = attempt.questions.map((q, i) => ({ ...q.toObject(), selectedIndex: answers[i] }));
  if (questions.some((q) => q.selectedIndex >= q.options.length)) throw new ApiError(400, 'Choose one of the options shown');

  const { passed, ...result } = grade(questions, attempt);
  const update = { $set: { ...result, questions, status: passed ? 'Pending Approval' : 'Failed', submittedAt: new Date() } };
  if (!passed) update.$unset = { liveKey: 1 };
  const saved = await SkillAssessment.findOneAndUpdate({ _id: attempt._id, status: 'In Progress' }, update, { new: true });
  if (!saved) return partnerView(await ownAttempt(provider, id));
  if (passed) {
    await emitToAdmins('certification.review_admin', { partnerName: provider.name, partnerCode: provider.humanId, skill: saved.skillName, percentage: saved.percentage });
  }
  return partnerView(saved);
}

// ─── Super admin ─────────────────────────────────────────────────────────

export async function adminCategories() {
  const [skills, counts, pending] = await Promise.all([
    ServiceProviderSkill.find().sort({ group: 1, name: 1 }),
    activeQuestionCounts(),
    SkillAssessment.countDocuments({ status: 'Pending Approval' }),
  ]);
  return {
    pending,
    categories: skills.map((s) => {
      const activeQuestions = counts.get(s.id) || 0;
      return {
        ...s.toJSON(), activeQuestions,
        neededToPass: neededToPass(s.assessment.totalQuestions, s.assessment.passPercent),
        ready: s.isActive && s.assessment.enabled && activeQuestions >= s.assessment.totalQuestions,
      };
    }),
  };
}

async function skillOr404(id) {
  const skill = await ServiceProviderSkill.findById(id);
  if (!skill) throw new ApiError(404, 'Category not found');
  return skill;
}

export async function updateAssessment(skillId, config, actor) {
  const skill = await skillOr404(skillId);
  if (config.enabled) {
    const n = await SkillQuestion.countDocuments({ skill: skill._id, isArchived: false });
    if (n < config.totalQuestions) throw new ApiError(400, `Add ${config.totalQuestions - n} more active question(s) before opening this test. It needs ${config.totalQuestions} and has ${n}.`);
  }
  skill.assessment = config;
  await skill.save();
  await logAudit({ user: actor, type: 'System', action: `Certification test for "${skill.name}" ${config.enabled ? 'open' : 'closed'}: ${config.totalQuestions} questions, ${config.passPercent}% to pass`, entityType: 'ServiceProviderSkill', entityId: skill._id });
  return skill;
}

export async function listQuestions(skillId) {
  await skillOr404(skillId);
  return SkillQuestion.find({ skill: skillId }).sort({ isArchived: 1, createdAt: 1 });
}

export async function createQuestion(skillId, data, actor) {
  const skill = await skillOr404(skillId);
  const question = await SkillQuestion.create({ ...data, skill: skill._id });
  await logAudit({ user: actor, type: 'System', action: `Certification question added to "${skill.name}"`, entityType: 'SkillQuestion', entityId: question._id });
  return question;
}

export async function updateQuestion(id, data, actor) {
  const question = await SkillQuestion.findByIdAndUpdate(id, { $set: data }, { new: true });
  if (!question) throw new ApiError(404, 'Question not found');
  const change = data.isArchived === true ? 'archived' : data.isArchived === false ? 'restored' : 'edited';
  await logAudit({ user: actor, type: 'System', action: `Certification question ${change}`, entityType: 'SkillQuestion', entityId: question._id });
  return question;
}

function adminView(attempt) {
  const a = attempt.toJSON();
  const p = attempt.provider;
  return {
    ...a,
    provider: p?._id ? { id: p.id, name: p.name, code: p.humanId } : { name: a.partnerName || 'Removed partner', code: a.partnerCode || '' },
    neededToPass: neededToPass(a.totalQuestions, a.passPercent),
    result: a.status === 'Failed' ? 'Fail' : 'Pass',
    liveKey: undefined,
  };
}

export async function listResults({ status, skill, search, page = 1, limit = 20 }) {
  const query = { status: status || { $ne: 'In Progress' } };
  if (skill) query.skill = skill;
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    const providers = await ServiceProvider.find({ $or: [{ name: rx }, { humanId: rx }] }).distinct('_id');
    query.$or = [{ provider: { $in: providers } }, { certificateId: rx }];
  }
  const [items, total, pending] = await Promise.all([
    SkillAssessment.find(query).populate('provider', 'name humanId').sort({ submittedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    SkillAssessment.countDocuments(query),
    SkillAssessment.countDocuments({ status: 'Pending Approval' }),
  ]);
  return { items: items.map(adminView), total, pending, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

const populated = async (id) => adminView(await SkillAssessment.findById(id).populate('provider', 'name humanId'));
const DECIDED = 'This result has already been decided';

export async function approve(id, actor) {
  const current = await SkillAssessment.findById(id);
  if (!current) throw new ApiError(404, 'Result not found');
  if (current.status !== 'Pending Approval') throw new ApiError(409, DECIDED);
  const certificateId = await generateHumanId(ID_PREFIXES.CERTIFICATE);

  const { attempt, provider } = await runInTransaction(async (session) => {
    const a = await SkillAssessment.findOne({ _id: id, status: 'Pending Approval' }).select('+questions').session(session);
    if (!a) throw new ApiError(409, DECIDED);
    // Score the saved answers again: a certificate never relies on a stored result alone.
    if (!grade(a.questions, a).passed) throw new ApiError(409, 'This result does not meet the pass mark');
    const p = await ServiceProvider.findById(a.provider).session(session);
    if (!p) throw new ApiError(409, 'This partner account no longer exists');
    const now = new Date();
    const title = `${a.skillName} - Certified Service Partner`;
    const saved = await SkillAssessment.findOneAndUpdate(
      { _id: a._id, status: 'Pending Approval' },
      { $set: { status: 'Approved', decidedAt: now, decidedBy: actor, certificateId, certificateTitle: title, partnerName: p.name, partnerCode: p.humanId } },
      { new: true, session },
    );
    if (!saved) throw new ApiError(409, DECIDED);
    await ServiceProvider.updateOne(
      { _id: p._id, 'certifications.certificateId': { $ne: certificateId } },
      { $push: { certifications: { name: title, issuer: 'Nigam Care Company', date: now, status: 'Verified', certificateId } } },
      { session },
    );
    return { attempt: saved, provider: p };
  });

  await logAudit({ user: actor, type: 'System', action: `Certificate ${certificateId} approved: ${provider.name} (${provider.humanId}), ${attempt.skillName}, ${attempt.percentage}%`, entityType: 'SkillAssessment', entityId: attempt._id, fromStatus: 'Pending Approval', toStatus: 'Approved' });
  await emitNotification('certification.update', { user: provider.user, title: 'Your certificate is ready', message: `Congratulations! You are now NCC certified in ${attempt.skillName}. Certificate ${certificateId}.`, route: `/service-provider/certificates/${attempt.id}` });
  // Adds it to Growth & Welfare. The hourly check catches up if this fails.
  await syncPartner(provider._id).catch((err) => console.warn('[certification] growth update failed:', err.message));
  return populated(attempt._id);
}

export async function reject(id, reason, actor) {
  const attempt = await SkillAssessment.findOneAndUpdate(
    { _id: id, status: 'Pending Approval' },
    { $set: { status: 'Rejected', decidedAt: new Date(), decidedBy: actor, rejectionReason: reason }, $unset: { liveKey: 1 } },
    { new: true },
  );
  if (!attempt) {
    if (!(await SkillAssessment.exists({ _id: id }))) throw new ApiError(404, 'Result not found');
    throw new ApiError(409, DECIDED);
  }
  const provider = await ServiceProvider.findById(attempt.provider);
  await logAudit({ user: actor, type: 'System', action: `Certificate rejected: ${provider?.name || 'partner'}, ${attempt.skillName}`, reason, entityType: 'SkillAssessment', entityId: attempt._id, fromStatus: 'Pending Approval', toStatus: 'Rejected' });
  if (provider) await emitNotification('certification.update', { user: provider.user, title: 'Certificate not approved', message: `Your ${attempt.skillName} certificate was not approved: ${reason}`, route: '/service-provider/skills-certifications' });
  return populated(attempt._id);
}
