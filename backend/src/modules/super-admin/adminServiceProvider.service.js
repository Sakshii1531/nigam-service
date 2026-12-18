import { ProviderKitOrder } from '../provider-onboarding/kitOrder.model.js';
import { runInTransaction } from '../../utils/transaction.js';
import { ProviderOnboarding } from '../provider-onboarding/onboarding.model.js';
import { resolveRequestedCategories } from '../provider-onboarding/eligibility.service.js';
import { deletePolice } from '../provider-onboarding/policeVerification.service.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { Job } from '../service-provider/job.model.js';
import { User } from '../auth/user.model.js';
import { ASM } from './asm.model.js';
import { City } from './city.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { logAudit } from '../shared/auditLog.js';
import { hashPassword } from '../auth/password.js';
import { ROLES, ID_PREFIXES } from '../../config/constants.js';
import { generateHumanId } from '../shared/idGenerator.js';
import { asmsByCity, partnerInArea, cityIdsOf } from './asmArea.js';

// Platform-wide service provider directory for the super-admin console. Distinct from
// modules/service provider/service provider.service.js, which is the service provider's own
// self-service view of a single profile (their id comes from the JWT).

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A provider "in" a city means either: `city` (the ObjectId ref) matches, or
 * — self-registration (serviceProviderRegistration.routes.js) only resolves
 * `city` by an exact case-insensitive name lookup against the City
 * collection, so a typo, extra whitespace, or a city not yet added there
 * leaves `city: null` even though `serviceCityName` (always saved verbatim)
 * correctly says which zone the applicant meant. Without this fallback such
 * a provider is invisible to every zone-scoped view (an ASM's own list, and
 * this same filter used for super-admin's ?city= and ?asm=), including
 * Pending Approvals — exactly the case that must never silently vanish.
 */
async function cityMatch(cityId) {
  const cityDoc = await City.findById(cityId).select('name');
  if (!cityDoc) return { city: cityId };
  return { $or: [{ city: cityId }, { city: null, serviceCityName: new RegExp(`^${escapeRegex(cityDoc.name)}$`, 'i') }] };
}

/**
 * The zone <-> ASM relationship is derived from city, never stored on
 * ServiceProvider (see asm.service.js's findAsmForCity) — one batched lookup
 * here rather than N+1 per row, since a list page can render 200 providers
 * spanning only a handful of cities.
 */
async function attachAsm(items) {
  const asmByCity = await asmsByCity(items.map((i) => String(i.city?._id || i.city || '')));
  return items.map((item) => {
    const obj = item.toJSON();
    return { ...obj, asm: asmByCity.get(String(item.city?._id || item.city || '')) || null };
  });
}

export async function listServiceProviders({
  status,
  availability,
  city,
  asm,
  area,
  search,
  spec,
  page,
  limit,
  sort,
} = {}) {
  const query = {};
  if (status) query.status = status;
  if (availability) query.availability = availability;
  if (spec) query.specs = spec;

  // city and asm (below) both end up as an $or clause (cityMatch's
  // city-ref-or-name-fallback) — folded into $and alongside search's own
  // $or so neither ever silently overwrites the other on the query object.
  const andClauses = [];

  if (city) andClauses.push(await cityMatch(city));
  // An area manager: only their own area.
  if (area) andClauses.push(partnerInArea(area));

  // Filtering by ASM means filtering by that ASM's zone — the relationship
  // is derived, not stored (see attachAsm above), so resolve the ASM's city
  // first and fold it into the same fallback-aware city match a direct
  // ?city= would use.
  if (asm) {
    const asmDoc = await ASM.findById(asm).select('city zones').populate('city zones', 'name');
    // An unknown/deleted ASM id must return zero rows, not "no filter at all".
    andClauses.push(asmDoc ? partnerInArea({ ids: cityIdsOf(asmDoc), names: [asmDoc.city, ...asmDoc.zones].filter((c) => c?.name).map((c) => c.name) }) : { _id: null });
  }

  if (search) {
    // Escape regex metacharacters — a search for "a+b" must not compile as a quantifier.
    const rx = new RegExp(escapeRegex(search), 'i');
    andClauses.push({ $or: [{ name: rx }, { phone: rx }, { email: rx }] });
  }

  if (andClauses.length) query.$and = andClauses;

  const { skip, limit: lim, page: pg, sort: sortObj } = parsePagination({ page, limit, sort });
  const [items, total] = await Promise.all([
    ServiceProvider.find(query)
      .populate('city', 'name')
      .sort(sortObj)
      .skip(skip)
      .limit(lim),
    ServiceProvider.countDocuments(query),
  ]);

  return { items: await attachAsm(items), meta: paginationMeta({ page: pg, limit: lim, total }) };
}

// scopedCity ({ ids, names }: the whole area) is only ever set for an ASM caller (see
// adminServiceProvider.routes.js's scopeCityForCaller) — a super-admin
// passes none and sees every provider. An ASM reaching for an id outside
// their own zone gets the same 404 as a nonexistent id, rather than a 403
// that would confirm the id is real.
async function findOr404(id, scopedCity) {
  const serviceProvider = await ServiceProvider.findById(id).populate('city', 'name');
  if (!serviceProvider) throw new ApiError(404, 'ServiceProvider not found');
  if (scopedCity) {
    const cityRefMatches = scopedCity.ids.includes(String(serviceProvider.city?._id || serviceProvider.city || ''));
    // Same city-ref-or-name fallback as cityMatch (list) — a provider whose
    // registration left city: null (an unresolved typo/whitespace/unknown
    // city, see cityMatch's comment) must still be reachable by the ASM
    // whose zone their serviceCityName actually names.
    const nameFallbackMatches = !serviceProvider.city && serviceProvider.serviceCityName
      && scopedCity.names.some((n) => n.trim().toLowerCase() === serviceProvider.serviceCityName.trim().toLowerCase());
    if (!cityRefMatches && !nameFallbackMatches) throw new ApiError(404, 'ServiceProvider not found');
  }
  return serviceProvider;
}

export async function getServiceProvider(id, scopedCity) {
  const serviceProvider = await findOr404(id, scopedCity);
  const [withAsm] = await attachAsm([serviceProvider]);
  return withAsm;
}

export async function createServiceProvider({ name, phone, email, password, cityId, specs, status }, actingUserId) {
  if (status === 'Active') throw new ApiError(409, 'New providers require E-KYC, kit receipt and final approval');
  const requested = await resolveRequestedCategories(specs);
  const city = await City.findOne({ _id: cityId, status: 'Active' });
  if (!city) throw new ApiError(400, 'Choose an active service city');
  const duplicate = await User.findOne({ role: ROLES.SERVICE_PROVIDER, $or: [{ phone }, ...(email ? [{ email: email.toLowerCase() }] : [])] });
  if (duplicate) throw new ApiError(409, 'A provider already exists with this phone number or email');
  const passwordHash = await hashPassword(password);
  const applicationId = await generateHumanId(ID_PREFIXES.APPLICATION);
  let provider;
  try {
    provider = await runInTransaction(async session => {
      const [user] = await User.create([{ role: ROLES.SERVICE_PROVIDER, name, phone, email: email || undefined, passwordHash, status: 'Active' }], { session });
      const [created] = await ServiceProvider.create([{ user: user._id, name, phone, email: email || undefined, city: city._id, serviceCityName: city.name, serviceStateName: city.state || '', specs: [], approvedCategoryIds: [], onboardingPolicyVersion: 1, status: 'Pending', availability: 'Offline' }], { session });
      // The applicant signs in and completes the same 5-step application as everyone else.
      await ProviderOnboarding.create([{ serviceProvider: created._id, applicationId, requestedCategories: requested.map(c => c._id), state: 'DRAFT', step: 1, decisionReason: 'Sign in and complete your partner application', events: [{ action: 'application.admin_created', actor: actingUserId, actorRole: 'super_admin', message: 'Account created by NCC. The applicant must complete the application.' }] }], { session });
      await logAudit({ user: actingUserId, action: `Created provider application for ${name}`, type: 'System', entityType: 'ServiceProvider', entityId: created._id }, { session });
      return created;
    }, { required: true });
  } catch (err) {
    if (err?.code === 11000) throw new ApiError(409, 'A provider already exists with this phone number or email');
    throw err;
  }
  const populated = await ServiceProvider.findById(provider._id).populate('city', 'name state');
  const [withAsm] = await attachAsm([populated]);
  return withAsm;
}

/**
 * Approve / suspend / reset a service provider to pending.
 *
 * A service provider who is not Active must not keep advertising themselves as
 * Available to the job feed, so availability is forced Offline alongside.
 * Re-activating leaves availability Offline — the service provider marks themselves
 * Available from their own app.
 *
 * actingUserId is logged (see logAudit below) rather than inferred — this is
 * the one mutating action an ASM currently has (requireAsmPermission
 * ('techs:manage')), so it's also the whole of "what did this ASM do" for
 * their detail page's activity log.
 */
export async function updateServiceProviderStatus(id, status, scopedCity, actingUserId) {
  const serviceProvider = await findOr404(id, scopedCity);
  if (serviceProvider.onboardingPolicyVersion === 1) {
    if (status === 'Pending') throw new ApiError(409, 'Use onboarding review actions for this application');
    if (status === 'Active') {
      const app = await ProviderOnboarding.findOne({ serviceProvider: id });
      if (scopedCity || app?.state !== 'APPROVED') throw new ApiError(409, 'Super admin must complete final onboarding approval');
    }
  } else if (serviceProvider.status === 'Pending' && status === 'Active') {
    throw new ApiError(409, 'This pending application must complete the onboarding interview');
  }
  const previousStatus = serviceProvider.status;
  serviceProvider.status = status;
  if (status !== 'Active') serviceProvider.availability = 'Offline';
  // Approving is the console's KYC review — the reviewer opens the uploaded
  // Aadhaar before approving — but it never touched the per-document statuses,
  // so an approved partner's Verification screen said "Pending" forever.
  // Rejected documents are left alone; only still-pending ones clear.
  if (status === 'Active' && serviceProvider.onboardingPolicyVersion !== 1) {
    const verification = serviceProvider.verification || {};
    for (const key of ['aadharStatus', 'panStatus', 'backgroundCheckStatus']) {
      if (!verification[key] || verification[key] === 'Pending') {
        serviceProvider.set(`verification.${key}`, 'Verified');
      }
    }
  }
  await serviceProvider.save();

  if (serviceProvider.user) {
    const userStatus = status === 'Active' ? 'Active' : status === 'Pending' ? 'Pending' : 'Suspended';
    await User.findByIdAndUpdate(serviceProvider.user, { status: userStatus });
  }

  if (actingUserId && previousStatus !== status) {
    await logAudit({
      user: actingUserId,
      action: `Changed service provider "${serviceProvider.name}" status from ${previousStatus} to ${status}`,
      type: 'System',
    });
  }

  return serviceProvider;
}

export async function deleteServiceProvider(id) {
  const serviceProvider = await findOr404(id);
  if (serviceProvider.onboardingPolicyVersion === 1 || await ProviderKitOrder.exists({ serviceProvider: id })) throw new ApiError(409, 'Suspend this provider instead; onboarding and kit order history must be preserved');

  // Jobs carry a required service provider ref, so removing a service provider mid-job would
  // orphan them. Callers should reassign or close those jobs first. 'idle' and
  // 'completed' are the two steps where nobody is mid-engagement.
  const activeJobs = await Job.countDocuments({
    serviceProvider: serviceProvider._id,
    activeStep: { $nin: ['idle', 'completed'] },
  });
  if (activeJobs > 0) {
    throw new ApiError(409, `Service Provider has ${activeJobs} active job(s) — reassign them before deleting`);
  }

  await serviceProvider.deleteOne();
  await deletePolice(serviceProvider._id);
  if (serviceProvider.user) {
    await User.findByIdAndDelete(serviceProvider.user);
  }
  return { deleted: true, humanId: serviceProvider.humanId, name: serviceProvider.name };
}

/**
 * A partner hands over cash they collected from customers. Refuses more than
 * they actually hold, so the balance can never go negative.
 */
export async function recordCashRemittance(id, { amount, note }, actingUserId) {
  const rupees = Math.round(amount * 100) / 100;
  const updated = await ServiceProvider.findOneAndUpdate(
    { _id: id, $expr: { $gte: [{ $subtract: ['$cashCollected', '$cashRemitted'] }, rupees] } },
    { $inc: { cashRemitted: rupees } },
    { new: true },
  );
  if (!updated) {
    const exists = await ServiceProvider.exists({ _id: id });
    if (!exists) throw new ApiError(404, 'Service provider not found');
    throw new ApiError(409, 'That is more than the cash this partner is holding');
  }
  await logAudit({
    user: actingUserId,
    action: `Recorded ₹${rupees} cash handed over by ${updated.name}${note ? ` (${note})` : ''}`,
    type: 'System',
    entityType: 'ServiceProvider',
    entityId: updated._id,
  });
  return {
    id: updated.id,
    name: updated.name,
    cashCollected: updated.cashCollected,
    cashRemitted: updated.cashRemitted,
    cashInHand: Math.round((updated.cashCollected - updated.cashRemitted) * 100) / 100,
  };
}
