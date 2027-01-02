import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { ProviderOnboarding } from './onboarding.model.js';
import { ASM } from '../super-admin/asm.model.js';
import { User } from '../auth/user.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { emit as emitNotification } from '../notifications/notification.service.js';
import { getIO } from '../../sockets/io.js';
import { eligibilityFor } from './eligibility.service.js';
import { canOrderKit } from './partnerApplication.js';
import { areaOfUser, asmForCity } from '../super-admin/asmArea.js';
import { resolveStaffArea } from '../super-admin/staffScope.js';

export async function scopedProvider(id, actor, session = null) {
  const actorUser = await User.findById(actor.id).select('status role').session(session);
  if (!actorUser || actorUser.status !== 'Active' || actorUser.role !== actor.role) throw new ApiError(403, 'Account is not active');
  const provider = await ServiceProvider.findById(id).session(session);
  if (!provider) throw new ApiError(404, 'Service provider not found');
  if (actor.role === 'asm') {
    const area = await areaOfUser(actor.id, session);
    if (!area || !area.ids.includes(String(provider.city))) throw new ApiError(404, 'Service provider not found');
  }
  if (actor.role === 'sub_admin') {
    const area = await resolveStaffArea(actor);
    if (area && !area.ids.includes(String(provider.city))) throw new ApiError(404, 'Service provider not found');
  }
  if (actor.role === 'service_provider' && String(provider.user) !== String(actor.id)) throw new ApiError(404, 'Service provider not found');
  return provider;
}

export async function notifyJourney(
  provider,
  title,
  message,
  {
    managers = false,
    partner = true,
    route = '/service-provider/onboarding',
    tab = '',
    cta,
    managerTitle,
    managerMessage,
    managerCta,
    excludeUserIds = [],
  } = {},
) {
  try {
  const excluded = new Set((excludeUserIds || []).filter(Boolean).map(String));
  const recipients = partner ? [provider.user] : [];
  if (managers) {
    const asm = await asmForCity(provider.city);
    if (asm?.user) recipients.push(asm.user);
    const admins = await User.find({ role: 'super_admin', status: 'Active' }).select('_id');
    recipients.push(...admins.map(u => u._id));
  }
  const managerRoute = `/super-admin/service-partners/${provider.id}${tab ? `?tab=${tab}` : ''}`;
  for (const user of new Set(recipients.filter(Boolean).map(String))) {
    const isPartner = user === String(provider.user);
    if (!isPartner && excluded.has(user)) continue;
    await emitNotification('provider.onboarding', {
      user,
      title: isPartner ? title : (managerTitle || title),
      message: isPartner ? message : (managerMessage || message),
      cta: isPartner ? cta : (managerCta || cta),
      route: isPartner ? route : managerRoute,
    });
  }
  const payload = { serviceProviderId: provider.id, title, message };
  getIO()?.to(`user:${provider.user}`).emit('provider:onboarding_updated', payload);
  getIO()?.to('admins').emit('provider:onboarding_updated', payload);
  } catch (error) { console.warn('[provider-onboarding] Notification delivery failed:', error.message); }
}

export async function getJourney(providerId, actor) {
  const provider = await scopedProvider(providerId, actor);
  const onboarding = await ProviderOnboarding.findOne({ serviceProvider: providerId }).populate('requestedCategories approvedCategories', 'name key');
  const eligibility = await eligibilityFor(provider);
  const result = onboarding?.toJSON() || null;
  if (actor.role === 'service_provider' && result) {
    delete result.interviewNotes;
    result.events = result.events.map(({ action, at, message }) => ({ action, at, message }));
  }
  return { provider: { id: provider.id, humanId: provider.humanId, name: provider.name, phone: provider.phone, city: provider.serviceCityName, avatar: provider.avatar || '', status: provider.status, legacyExemption: provider.legacyExemption }, onboarding: result, eligibility, canBuyKits: eligibility.legacy || canOrderKit(onboarding, provider) };
}

export async function listJourneys(actor, { state, search = '', page, limit } = {}) {
  const query = {};
  if (actor.role === 'asm') {
    const area = await areaOfUser(actor.id);
    if (!area) throw new ApiError(403, 'No ASM area configured');
    query.city = { $in: area.ids };
  }
  if (search) query.name = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  if (state) {
    const matchingApps = await ProviderOnboarding.find({ state }).select('serviceProvider').lean();
    query._id = { $in: matchingApps.map(a => a.serviceProvider) };
  }

  const paginated = page !== undefined || limit !== undefined;
  const p = Math.max(1, Number.parseInt(page, 10) || 1);
  const l = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 25));

  const cursor = ServiceProvider.find(query)
    .select('name phone city serviceCityName status onboardingPolicyVersion legacyExemption')
    .sort({ createdAt: -1 });
  if (paginated) cursor.skip((p - 1) * l).limit(l);
  else cursor.limit(200);

  const [providers, total] = await Promise.all([
    cursor,
    paginated ? ServiceProvider.countDocuments(query) : Promise.resolve(0),
  ]);
  const apps = await ProviderOnboarding.find({ serviceProvider: { $in: providers.map(pr => pr._id) }, ...(state ? { state } : {}) }).populate('requestedCategories approvedCategories', 'name key').lean();
  const byId = new Map(apps.map(a => [String(a.serviceProvider), { ...a, id: String(a._id) }]));
  const items = providers.filter(pr => !state || byId.has(String(pr._id))).map(pr => ({ ...pr.toJSON(), onboarding: byId.get(String(pr._id)) || null }));
  if (paginated) {
    return { items, meta: { page: p, limit: l, total, totalPages: Math.max(1, Math.ceil(total / l)) } };
  }
  return items;
}
