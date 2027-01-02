import { eligibilityFor } from '../provider-onboarding/eligibility.service.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { ServiceRequest } from '../service-requests/serviceRequest.model.js';
import { AssignmentWeighting } from '../super-admin/assignmentWeighting.model.js';
import { Category } from '../catalog/category.model.js';

// Registration historically stored display names ("AC Repair"), while jobs
// store catalogue keys ("AC"). Match exact normalized catalogue labels, never
// arbitrary substring/generalist matches for warranty jobs.
const normalizedSkill = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
async function categoryInfo(category) {
  const escaped = String(category || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const row = await Category.findOne({ $or: [{ key: new RegExp(`^${escaped}$`, 'i') }, { name: new RegExp(`^${escaped}$`, 'i') }] }).select('key name').lean();
  const labels = [category, row?.key, row?.name].filter(Boolean);
  // A legacy skill adds "Repair" to the exact category key/name.
  return { id: row ? String(row._id) : null, labels: new Set(labels.flatMap(label => [normalizedSkill(label), normalizedSkill(`${label} Repair`)])) };
}

/** NCC assigned this partner to the brand for this category (no category list = every category they work in). */
export function worksForBrand(provider, brand, categoryId) {
  if (!(provider.authorizedBrands || []).some(b => String(b) === String(brand))) return false;
  const entry = (provider.brandCategories || []).find(e => String(e.brand) === String(brand));
  return !entry || (Boolean(categoryId) && entry.categories.some(c => String(c) === String(categoryId)));
}
/** Once NCC has assigned anyone to a brand, its jobs go only to assigned partners. */
export const brandHasPartners = async brand => Boolean(await ServiceProvider.exists({ status: 'Active', authorizedBrands: brand }));
export const categoryIdFor = async category => (await categoryInfo(category)).id;

function clamp0to100(n) {
  return Math.max(0, Math.min(100, n));
}

/**
 * Work already on a service provider's plate but not yet picked up. `activeJobsCount`
 * only moves when a service provider *accepts* a job (job.service.js), so a batch
 * auto-assign handed every pending request to the same top-ranked service provider —
 * nothing in the score changed between iterations. Counting assigned-but-
 * unaccepted requests makes the workload term react immediately.
 */
async function pendingAssignmentCounts() {
  const rows = await ServiceRequest.aggregate([
    { $match: { status: 'Assigned', serviceProvider: { $ne: null } } },
    { $group: { _id: '$serviceProvider', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

/**
 * Real weighted scoring engine (Phase 8), replacing the Phase 4 stub
 * (`assignmentStub.js`, deleted). Same call shape (`{ category }`) plus an
 * optional `city`, so booking.service.js needed one extra field, not a rewrite.
 *
 * Hard-filters to Active+Available service providers first (an unavailable
 * service provider can never win regardless of score), then scores each candidate:
 *   - proximity: city-name match against the service provider's City doc (100 if
 *     match, 0 if a known mismatch, 50 if unknown either way) — a simplified
 *     proxy since neither Service Provider nor Booking store real lat/lng yet.
 *   - skill: category authorization is a hard filter before scoring. New
 *     providers need interview-approved categories and verified paid kit
 *     receipt; exempt existing providers retain their recorded specialties.
 *   - rating: service provider.rating (0-5) scaled to 0-100.
 *   - workload: inversely proportional to the service provider's open load — their
 *     accepted activeJobsCount plus anything already assigned to them and
 *     awaiting pickup — 100 at 0, -20 per open item, floored at 0.
 * Weighted by the admin-configurable AssignmentWeighting singleton (defaults
 * 40/30/20/10 if none exists yet, matching the model's schema defaults).
 */
export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
  const numLat1 = Number(lat1);
  const numLon1 = Number(lon1);
  const numLat2 = Number(lat2);
  const numLon2 = Number(lon2);
  if (isNaN(numLat1) || isNaN(numLon1) || isNaN(numLat2) || isNaN(numLon2)) return null;

  const R = 6371; // Earth's radius in km
  const dLat = (numLat2 - numLat1) * (Math.PI / 180);
  const dLon = (numLon2 - numLon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(numLat1 * (Math.PI / 180)) * Math.cos(numLat2 * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

// Partner level for warranty jobs (client #9): a small score bonus, so among
// comparable partners the more senior one is preferred — never enough to
// outweigh being nearer.
const TIER_BONUS = Object.freeze({ 'Senior SP': 10, SP: 5, TSP: 0 });

/** Default service radius for a partner with a location but no radius of their own. */
export const DEFAULT_SERVICE_RADIUS_KM = 25;
/** Brand jobs go out automatically within 20 km (or the partner's own radius), nearest ring first. */
export const BRAND_JOB_RADIUS_KM = 20;
const BRAND_JOB_RINGS_KM = [10, 15, 20];
const ringOf = km => { if (km == null) return BRAND_JOB_RINGS_KM.length + 1; const i = BRAND_JOB_RINGS_KM.findIndex(limit => km <= limit); return i === -1 ? BRAND_JOB_RINGS_KM.length : i; };

const normalizeCity = (value) => String(value || '').trim().toLowerCase();
const cityKey = (value) => ({ bangalore: 'bengaluru', bombay: 'mumbai', 'new delhi': 'delhi' })[normalizeCity(value)] || normalizeCity(value);

function cityMatches(provider, city, state) {
  const targetCity = cityKey(city);
  const targetState = state ? state.trim().toLowerCase() : '';
  const serviceProviderCity = cityKey(provider.serviceCityName || provider.city?.name || '');
  const serviceProviderState = (provider.serviceStateName || provider.city?.state || '').trim().toLowerCase();

  // If service provider has a registered city, it MUST match the booking city
  if (!serviceProviderCity) return false;
  const cityMatch = serviceProviderCity === targetCity;
  if (!cityMatch) return false;
  if (targetState && serviceProviderState) {
    return serviceProviderState === targetState;
  }
  return true;
}

/**
 * Warranty service area: registered city first, then narrower constraints:
 *   1. the partner lists pincodes → the customer's pincode must be one of them;
 *   2. the partner has a radius (or a location, with the 25 km default) and
 *      both locations are known → within that distance;
 *   3. otherwise → the city match every other booking uses.
 */
export function inWarrantyServiceArea(provider, { pincode, city, state, latitude, longitude, defaultRadiusKm = DEFAULT_SERVICE_RADIUS_KM }) {
  // Registered territory is mandatory when specified. GPS and pincodes narrow
  // that territory; neither may authorize a different registered city.
  if (city?.trim() && !cityMatches(provider, city, state)) return false;
  if (provider.servicePincodes?.length) return Boolean(pincode) && provider.servicePincodes.includes(String(pincode));

  const lat = provider.location?.latitude ?? provider.latitude;
  const lon = provider.location?.longitude ?? provider.longitude;
  const distance = calculateDistanceKm(latitude, longitude, lat, lon);
  if (distance != null) return distance <= (provider.serviceRadiusKm || defaultRadiusKm);

  return city && city.trim() ? cityMatches(provider, city, state) : true;
}

/**
 * `warranty: { brand, pincode }` switches on the partner-warranty rules
 * (docs/partner-warranty Phase 6): skill becomes a hard filter, the brand's
 * authorized partners are required when it has any (each result then carries
 * `authorized`), the service area replaces the plain city match, and tier
 * adds a small bonus. Every ranking path also enforces onboarding eligibility.
 */
export async function rankServiceProviders({ category, city, state, latitude, longitude, includeUnavailable = false, exclude = [], warranty = null, urgency = null, pincode } = {}) {
  // Auto-assignment only ever considers service providers who have marked themselves
  // Available. The super-admin console passes includeUnavailable so an operator
  // can still hand-pick an Active service provider who is Busy or Offline.
  const filter = { status: 'Active' };
  if (!includeUnavailable) filter.availability = 'Available';
  if (exclude.length) filter._id = { $nin: exclude };

  let candidates = await ServiceProvider.find(filter).populate('city');
  const eligibility = await Promise.all(candidates.map(provider => eligibilityFor(provider, { category })));
  candidates = candidates.filter((_provider, index) => eligibility[index].eligible);
  if (candidates.length === 0) return [];
  const { id: categoryId, labels: skillLabels } = await categoryInfo(category);
  const hasSkill = provider => (provider.specs || []).some(spec => skillLabels.has(normalizedSkill(spec)));

  let brandRequiresAuthorization = false;
  if (warranty) {
    // A warranty job is never offered to someone who doesn't service the product.
    candidates = candidates.filter(hasSkill);
    if (warranty.brand) {
      brandRequiresAuthorization = await brandHasPartners(warranty.brand);
    }
    if (brandRequiresAuthorization) {
      candidates = candidates.filter((provider) => worksForBrand(provider, warranty.brand, categoryId));
    }
    candidates = candidates.filter((provider) =>
      // An operator choosing by hand also sees partners a little further out.
      inWarrantyServiceArea(provider, { pincode: warranty.pincode, city, state, latitude, longitude, ...(includeUnavailable ? {} : { defaultRadiusKm: BRAND_JOB_RADIUS_KM }) }),
    );
    if (candidates.length === 0) return [];
  } else if (city && city.trim()) {
    // Territory restriction: If a booking has a city, only match service providers registered in that city territory.
    // A service provider registered in Indore, MP will never receive or be assigned jobs from Delhi, Bangalore, etc.
    candidates = candidates.filter((provider) => inWarrantyServiceArea(provider, { city, state, pincode, latitude, longitude }));
    if (candidates.length === 0) return [];
  }

  const urgent = Boolean(warranty && (urgency?.priority === 'Critical' || (Number.isFinite(urgency?.remainingMs) && urgency?.windowMs > 0 && urgency.remainingMs < urgency.windowMs * 0.25)));
  const pending = await pendingAssignmentCounts();

  const weighting = (await AssignmentWeighting.findOne()) || {
    proximityPercent: 40,
    skillPercent: 30,
    ratingPercent: 20,
    workloadPercent: 10,
  };

  function breakdown(provider) {
    let proximity = 50;
    let distanceKm = null;
    const serviceProviderCity = (provider.serviceCityName || provider.city?.name || '').trim().toLowerCase();

    // Check GPS coordinates for distance-based ranking (nearest to farthest)
    const serviceProviderLat = provider.location?.latitude ?? provider.latitude;
    const serviceProviderLon = provider.location?.longitude ?? provider.longitude;
    if (latitude != null && longitude != null && serviceProviderLat != null && serviceProviderLon != null) {
      distanceKm = calculateDistanceKm(latitude, longitude, serviceProviderLat, serviceProviderLon);
      if (distanceKm != null) {
        // Proximity score decreases as distance increases (0 km = 100, 25 km = 0)
        proximity = clamp0to100(100 - distanceKm * 4);
      }
    } else if (city && serviceProviderCity) {
      proximity = cityKey(serviceProviderCity) === cityKey(city) ? 100 : 0;
    }

    const skill = hasSkill(provider) ? 100 : 40;
    const rating = clamp0to100((provider.rating / 5) * 100);
    const load = provider.activeJobsCount + (pending.get(String(provider._id)) || 0);
    const workload = clamp0to100(100 - load * 20);

    const tier = warranty ? TIER_BONUS[provider.tier] || 0 : 0;
    const availability = provider.availability === 'Available' ? 100 : provider.availability === 'Busy' ? 30 : 0;
    const score = urgent ? proximity * 0.65 + availability * 0.20 + rating * 0.10 + workload * 0.05 + tier * 0.2 :
      (proximity * weighting.proximityPercent +
        skill * weighting.skillPercent +
        rating * weighting.ratingPercent +
        workload * weighting.workloadPercent) /
        100 +
      tier;

    const result = { proximity, distanceKm, skill, rating, workload, tier, score, availability, urgent };
    if (warranty) {
      result.authorized = worksForBrand(provider, warranty.brand, categoryId);
      result.brandRequiresAuthorization = brandRequiresAuthorization;
    }
    return result;
  }

  // Order from nearest to farthest (when GPS distance exists) or highest weighted score
  return candidates
    .map((serviceProvider) => ({ serviceProvider, ...breakdown(serviceProvider) }))
    .sort((a, b) => {
      if (!warranty && a.distanceKm != null && b.distanceKm != null && a.distanceKm !== b.distanceKm) {
        return a.distanceKm - b.distanceKm;
      }
      // Brand jobs: the nearest ring always comes first; rating, workload and level decide inside it.
      if (warranty && ringOf(a.distanceKm) !== ringOf(b.distanceKm)) return ringOf(a.distanceKm) - ringOf(b.distanceKm);
      return b.score - a.score;
    });
}

export async function findAvailableServiceProvider({ category, city, state, latitude, longitude, exclude = [], warranty = null, urgency = null } = {}) {
  const [best] = await rankServiceProviders({ category, city, state, latitude, longitude, exclude, warranty, urgency });
  return best ? best.serviceProvider : null;
}

