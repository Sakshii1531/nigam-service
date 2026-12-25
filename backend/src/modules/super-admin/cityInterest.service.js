// "Coming soon to your city": partners and customers outside NCC's cities leave
// their interest, Super Admins are told, and the Cities page shows the demand.
// When NCC starts in one of those cities, everyone who asked is told.
import { City } from './city.model.js';
import { CityInterest } from './cityInterest.model.js';
import { User } from '../auth/user.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { emit as emitNotification } from '../notifications/notification.service.js';

const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exact = s => new RegExp(`^${esc(String(s).trim())}$`, 'i');
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** The active NCC city for an address (by town or district name), or null. */
export async function activeCityFor({ city, district, state }) {
  const names = [city, district].filter(v => String(v || '').trim());
  if (!names.length) return null;
  const found = await City.find({ status: 'Active', name: { $in: names.map(exact) } }).lean();
  return found.find(c => !state || !c.state || same(c.state, state)) || null;
}

/**
 * Records that this person wants NCC in their city. Refused when NCC already
 * serves it. Super Admins hear about a new request (not a repeated tap).
 */
export async function recordInterest({ kind, user, serviceProvider, name, phone, address }) {
  const city = String(address.city || '').trim(), state = String(address.state || '').trim();
  if (!city) throw new ApiError(400, 'Enter your city or town');
  const served = await activeCityFor(address);
  if (served) throw new ApiError(409, `NCC already works in ${served.name}. Choose it as your city.`);
  if (!name || !phone) { const u = await User.findById(user).select('name phone').lean(); name ||= u?.name; phone ||= u?.phone; }
  const before = await CityInterest.findOne({ user, kind }).lean();
  const changed = !before || !same(before.city, city) || !same(before.state, state) || before.launchedAt;
  const doc = await CityInterest.findOneAndUpdate({ user, kind }, {
    $set: { serviceProvider, name, phone, city, state, district: address.district || '', pincode: address.pincode || '', ...(changed ? { askedAt: new Date(), launchedAt: null } : {}) },
  }, { upsert: true, new: true, setDefaultsOnInsert: true });
  const count = await CityInterest.countDocuments({ launchedAt: null, city: exact(city), ...(state ? { state: exact(state) } : {}) });
  if (changed) {
    const admins = await User.find({ role: 'super_admin', status: 'Active' }).select('_id').lean();
    const who = kind === 'partner' ? 'A partner' : 'A customer';
    const message = `${who}${name ? ` (${name})` : ''} wants NCC in ${city}${state ? `, ${state}` : ''}. ${count === 1 ? 'First request' : `${count} requests`} from this city.`;
    await Promise.all(admins.map(a => emitNotification('city.interest', { user: a._id, title: `Interest from ${city}`, message, route: '/super-admin/cities' })));
  }
  return { city: doc.city, state: doc.state, askedAt: doc.askedAt, count };
}

export async function interestOf(user, kind) {
  const doc = await CityInterest.findOne({ user, kind, launchedAt: null }).lean();
  return doc ? { city: doc.city, state: doc.state, askedAt: doc.askedAt } : null;
}

/** Waiting requests grouped by city, most asked first. */
export async function listInterest() {
  const docs = await CityInterest.find({ launchedAt: null }).sort({ askedAt: -1 }).lean();
  const groups = new Map();
  for (const d of docs) {
    const key = `${d.city.trim().toLowerCase()}|${String(d.state || '').trim().toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { city: d.city.trim(), state: d.state || '', partners: 0, customers: 0, latestAt: d.askedAt, people: [] });
    const g = groups.get(key);
    g[d.kind === 'partner' ? 'partners' : 'customers'] += 1;
    g.people.push({ kind: d.kind, name: d.name || '', phone: d.phone || '', district: d.district || '', pincode: d.pincode || '', askedAt: d.askedAt, serviceProviderId: d.serviceProvider ? String(d.serviceProvider) : null });
  }
  return [...groups.values()].sort((a, b) => (b.partners + b.customers) - (a.partners + a.customers) || b.latestAt - a.latestAt);
}

/** NCC has started in `city`: link waiting partners, unlock eligibility & tell everyone waiting. Never throws. */
export async function announceCity(city) {
  try {
    if (!city || city.status !== 'Active') return 0;

    // 1. Auto-link waiting partners whose city wasn't live yet and unlock jobs if otherwise eligible.
    const { ServiceProvider } = await import('../service-provider/serviceProvider.model.js');
    const { ProviderOnboarding } = await import('../provider-onboarding/onboarding.model.js');
    const { eligibilityFor } = await import('../provider-onboarding/eligibility.service.js');

    const waitingProviders = await ServiceProvider.find({
      city: null,
      serviceCityName: exact(city.name),
    });
    for (const sp of waitingProviders) {
      if (city.state && sp.serviceStateName && !same(sp.serviceStateName, city.state)) continue;
      sp.city = city._id;
      sp.serviceCityName = city.name;
      sp.serviceStateName = city.state || sp.serviceStateName;
      const elig = await eligibilityFor(sp);
      sp.jobEligible = Boolean(elig.eligible);
      await sp.save();
      await ProviderOnboarding.updateOne(
        { serviceProvider: sp._id },
        { $unset: { 'profile.waitingForCity': '' } },
      );
      await emitNotification('city.launched', {
        user: sp.user,
        title: `NCC is now live in ${city.name}!`,
        message: sp.jobEligible
          ? `Your city ${city.name} is now live. You can go online and start accepting jobs!`
          : `NCC has started in ${city.name}. Your profile is linked — complete any remaining steps to start getting jobs.`,
        route: sp.jobEligible ? '/service-provider/dashboard' : '/service-provider/onboarding',
        label: sp.jobEligible ? 'Go to Dashboard' : 'Continue Onboarding',
      });
    }

    // 2. Notify everyone in CityInterest who hasn't been announced yet.
    const waiting = await CityInterest.find({ launchedAt: null, $or: [{ city: exact(city.name) }, { district: exact(city.name) }] });
    const due = waiting.filter(w => !city.state || !w.state || same(w.state, city.state));
    const notifiedUsers = new Set(waitingProviders.map(sp => String(sp.user)));
    for (const w of due) {
      w.launchedAt = new Date();
      await w.save();
      if (notifiedUsers.has(String(w.user))) continue;
      const partner = w.kind === 'partner';
      await emitNotification('city.launched', {
        user: w.user,
        title: `NCC is now in ${city.name}`,
        message: partner ? `NCC has started in ${city.name}. Open the app and finish your E-KYC to start getting jobs.` : `NCC has started in ${city.name}. You can now book services at home.`,
        route: partner ? '/service-provider/ekyc' : '/',
        label: partner ? 'Continue E-KYC' : 'Book a service',
      });
    }
    return due.length + waitingProviders.length;
  } catch (error) {
    console.warn('[city-interest] announce failed:', error.message);
    return 0;
  }
}
