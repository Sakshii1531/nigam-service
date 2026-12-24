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

export async function scopedProvider(id, actor, session = null) {
  const actorUser = await User.findById(actor.id).select('status role').session(session);
  if (!actorUser || actorUser.status !== 'Active' || actorUser.role !== actor.role) throw new ApiError(403, 'Account is not active');
  const provider = await ServiceProvider.findById(id).session(session);
  if (!provider) throw new ApiError(404, 'Service provider not found');
  if (actor.role === 'asm') {
    const area = await areaOfUser(actor.id, session);
    if (!area || !area.ids.includes(String(provider.city))) throw new ApiError(404, 'Service provider not found');
  }
  if (actor.role === 'service_provider' && String(provider.user) !== String(actor.id)) throw new ApiError(404, 'Service provider not found');
  return provider;
}

export async function notifyJourney(provider, title, message, { managers = false, partner = true, route = '/service-provider/onboarding', tab = '', cta } = {}) {
  try {
  const recipients = partner ? [provider.user] : [];
  if (managers) {
    const asm = await asmForCity(provider.city);
    if (asm?.user) recipients.push(asm.user);
    const admins = await User.find({ role: 'super_admin', status: 'Active' }).select('_id');
    recipients.push(...admins.map(u => u._id));
  }
  for (const user of new Set(recipients.filter(Boolean).map(String))) {
    await emitNotification('provider.onboarding', { user, title, message, cta, route: user === String(provider.user) ? route : `/super-admin/service-partners/${provider.id}${tab ? `?tab=${tab}` : ''}` });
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

export async function listJourneys(actor, { state, search = '' } = {}) {
  const query = {};
  if (actor.role === 'asm') {
    const area = await areaOfUser(actor.id);
    if (!area) throw new ApiError(403, 'No ASM area configured');
    query.city = { $in: area.ids };
  }
  if (search) query.name = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const providers = await ServiceProvider.find(query).select('name phone city serviceCityName status onboardingPolicyVersion legacyExemption').sort({ createdAt: -1 }).limit(200);
  const apps = await ProviderOnboarding.find({ serviceProvider: { $in: providers.map(p => p._id) }, ...(state ? { state } : {}) }).populate('requestedCategories approvedCategories', 'name key').lean();
  const byId = new Map(apps.map(a => [String(a.serviceProvider), { ...a, id: String(a._id) }]));
  return providers.filter(p => !state || byId.has(String(p._id))).map(p => ({ ...p.toJSON(), onboarding: byId.get(String(p._id)) || null }));
}
