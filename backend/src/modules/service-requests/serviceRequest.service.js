import { emitEligibleOffers } from '../provider-onboarding/offerDispatch.js';
import { assertJobEligible, eligibilityFor } from '../provider-onboarding/eligibility.service.js';
import { runInTransaction } from '../../utils/transaction.js';
import { flushAudit } from '../partner-warranty/claimTimeline.js';
import { ServiceRequest } from './serviceRequest.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { searchHasExpired, SEARCH_WINDOW_MS } from '../shared/dispatchPolicy.js';
import { Brand } from '../super-admin/brand.model.js';
import { rankServiceProviders, inWarrantyServiceArea, worksForBrand, brandHasPartners, categoryIdFor, calculateDistanceKm, DEFAULT_SERVICE_RADIUS_KM } from '../shared/assignmentEngine.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { Booking } from '../booking/booking.model.js';
import { Job } from '../service-provider/job.model.js';
import { SERVICE_REQUEST_TRANSITIONS } from '../../config/constants.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';

import { emit as emitNotification, emitToBrand } from '../notifications/notification.service.js';
import { getIO } from '../../sockets/io.js';
import { isTest } from '../../config/env.js';
import { estimateServiceProviderEarnings } from '../shared/serviceProviderEarnings.js';
import { WarrantyClaim } from '../partner-warranty/warrantyClaim.model.js';
import {
  onWarrantyJobOffered,
  onWarrantyJobDeclined,
  markAllocationFailedFor,
  warrantyJobInfo,
  syncClaimFromJob,
  allocationUrgency,
} from '../partner-warranty/claimDispatch.js';

/** Partner-warranty dispatch rules apply to a Service Job created from a claim (docs/partner-warranty Phase 6). */
function warrantyContext(serviceRequest) {
  return serviceRequest.warrantyClaim ? { brand: serviceRequest.brand, pincode: serviceRequest.pincode } : null;
}

/** A warranty hook failing must never break dispatch itself — log and carry on. */
async function warrantyHook(label, fn) {
  try {
    await fn();
  } catch (err) {
    console.warn(`[partner-warranty] ${label} failed:`, err.message);
  }
}

/** `session` opts this write into a caller's transaction (see
 * utils/transaction.js) — createBooking uses it so a booking and its service
 * request can never be half-created. Omitted, it behaves exactly as before.
 * `notifyBrand: false` skips the brand warranty alert outright (a Service Job
 * from an already-approved partner warranty claim needs none). */
export async function createServiceRequest(data, { session, notifyBrand = true } = {}) {
  // Model.create takes an array when given options, otherwise it reads the
  // options object as a second document to insert.
  const [serviceRequest] = await ServiceRequest.create(
    [
      {
        ...data,
        status: 'New',
        timeline: [{ stepLabel: 'New', done: true, timestamp: new Date(), description: 'Request created' }],
      },
    ],
    session ? { session } : {},
  );

  // Inside a transaction this is deliberately NOT sent here: a notification is
  // an external side effect that cannot be rolled back, so telling a brand
  // about a claim whose write later aborts would be a lie. The caller that
  // owns the transaction re-runs this after the commit.
  if (!session && notifyBrand) await emitWarrantyClaimNotification(serviceRequest);

  return serviceRequest;
}

/** Post-commit half of createServiceRequest's brand notification. Safe to call
 * with any service request — it no-ops unless the claim actually qualifies. */
export async function emitWarrantyClaimNotification(serviceRequest) {
  if (!serviceRequest?.brand || serviceRequest.warranty !== 'In Warranty') return;
  await emitToBrand('brand.warranty_claim', serviceRequest.brand, {
    reason: `New Brand Warranty claim raised for Service Request ${serviceRequest.humanId || serviceRequest.id}`,
  });
}

async function findOr404(id) {
  const serviceRequest = await ServiceRequest.findById(id);
  if (!serviceRequest) throw new ApiError(404, 'Service request not found');
  return serviceRequest;
}

export async function getServiceRequest(id) {
  return findOr404(id);
}

/**
 * Same document with its service provider resolved, for the detail views that render
 * a name. Deliberately separate from getServiceRequest: the authorization
 * helpers compare `String(sr.service provider)` against an id, which a populated
 * document would silently break.
 */
export async function getServiceRequestDetail(id) {
  await findOr404(id);
  const doc = await ServiceRequest.findById(id)
    .populate('user', 'name email phone addresses')
    .populate('serviceProvider', 'name phone rating avatar photo specs')
    .populate('brand', 'name logo')
    .populate('booking');
  const job = await Job.findOne({ serviceRequest: doc._id }).lean();
  if (job) job.id = job._id;
  const obj = doc.toJSON();
  obj.job = job || null;
  return obj;
}

/** Server-side transition validation — the frontend's own status enum is not
 * trusted as the source of truth for what moves are legal (Phase 4 exit
 * criterion: "status transitions validated server-side, not client-trusted"). */
export async function transitionStatus(id, toStatus, { description, session, skipWarrantySync = false } = {}) {
  // Read through the same session as the write, or the document created
  // moments ago inside an uncommitted transaction is invisible here.
  const serviceRequest = session
    ? await ServiceRequest.findById(id).session(session)
    : await findOr404(id);
  if (!serviceRequest) throw new ApiError(404, 'Service request not found');
  if (serviceRequest.warrantyClaim && !session && !skipWarrantySync && ['Repair Completed', 'Customer NA'].includes(toStatus)) {
    let savedClaim;
    const updated = await runInTransaction(async activeSession => {
      const sr = await transitionStatus(id, toStatus, { description, session: activeSession, skipWarrantySync: true });
      await syncClaimFromJob(sr, { session: activeSession, persistOnly: true, onPersist: c => { savedClaim = c; } });
      return sr;
    });
    if (savedClaim) await flushAudit(savedClaim);
    return updated;
  }
  const allowed = SERVICE_REQUEST_TRANSITIONS[serviceRequest.status] || [];

  if (!allowed.includes(toStatus)) {
    throw new ApiError(
      400,
      `Cannot transition from "${serviceRequest.status}" to "${toStatus}" (allowed: ${allowed.join(', ') || 'none — terminal state'})`,
    );
  }

  serviceRequest.status = toStatus;
  serviceRequest.timeline.push({ stepLabel: toStatus, done: true, timestamp: new Date(), description });
  await serviceRequest.save(session ? { session } : undefined);

  // Every Service Job status change reaches its warranty claim here — the one
  // place all of them pass through (docs/partner-warranty Phase 7). Warranty
  // jobs never run inside a caller's transaction, so a session means "not ours".
  // `skipWarrantySync`: the caller is moving the claim itself in the same step.
  if (serviceRequest.warrantyClaim && !session && !skipWarrantySync) {
    await warrantyHook('status sync', () => syncClaimFromJob(serviceRequest));
  }
  return serviceRequest;
}


export async function listServiceRequests({ user, serviceProvider, brand, status, zone, page, limit, sort,ticketOnly } = {}) {
  const query = {};
  if (user) query.user = user;
  if (serviceProvider) query.serviceProvider = serviceProvider;
  if (brand) query.brand = brand;
  if(ticketOnly)query.warrantyClaim={$ne:null};
  if (status) query.status = status;
  // zone is free-text (ServiceRequest.zone: String, not a City ref) — an
  // ASM's own zone name, resolved server-side in the route handler, never
  // client-supplied. Exact match, case-insensitive, since this is a security
  // boundary (serviceRequest.routes.js's resolveAsmZone), not a search box.
  const zoneRx = (z) => new RegExp(`^${z.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  // An area manager's area can be several cities (base + zones).
  if (zone) query.zone = Array.isArray(zone) ? { $in: zone.map(zoneRx) } : zoneRx(zone);

  const { skip, limit: lim, page: pg, sort: sortObj } = parsePagination({ page, limit, sort });
  const [items, total] = await Promise.all([
    // Every consumer of this list (brand console, super-admin queues, the
    // customer's own history) renders names rather than ids, so resolve the
    // refs here instead of making each caller fan out.
    ServiceRequest.find(query)
      .populate('user', 'name email phone addresses')
      .populate('serviceProvider', 'name phone rating avatar photo')
      .populate('brand', 'name logo')
      .populate('booking')
      .sort(sortObj)
      .skip(skip)
      .limit(lim),
    ServiceRequest.countDocuments(query),
  ]);

  const srIds = items.map((item) => item._id);
  const jobs = await Job.find({ serviceRequest: { $in: srIds } }).lean();
  const jobMap = new Map(jobs.map((j) => {
    j.id = j._id;
    return [String(j.serviceRequest), j];
  }));

  const enrichedItems = items.map((item) => {
    const obj = item.toJSON();
    obj.job = jobMap.get(String(item._id)) || null;
    return obj;
  });

  return { items: enrichedItems, meta: paginationMeta({ page: pg, limit: lim, total }) };
}

/**
 * Ranked shortlist for the assignment console, scored by the same weighted
 * engine that auto-assignment uses so the operator sees the real numbers.
 */
export async function suggestServiceProviders(id) {
  const serviceRequest = await findOr404(id);
  const ranked = await rankServiceProviders({
    category: serviceRequest.category,
    city: serviceRequest.zone,
    latitude: serviceRequest.customerLocation?.latitude,
    longitude: serviceRequest.customerLocation?.longitude,
    // A warranty job's shortlist applies the warranty rules (skill, brand
    // authorization, service area) — the operator still sees Busy/Offline ones.
    warranty: warrantyContext(serviceRequest),
    urgency: await allocationUrgency(serviceRequest),
    // The operator is overriding auto-assignment, so they get every Active
    // service provider — including the Busy/Offline ones auto-assign skips. The
    // shortlist used to be filtered to Available only, which meant that with
    // nobody online it came back empty and the "Assign Service Provider" button had
    // nothing to select: manual assignment was impossible precisely when
    // automatic assignment had already failed.
    includeUnavailable: true,
  });
  return ranked.map(({ serviceProvider, score, proximity, skill, rating, workload, distanceKm, authorized }) => ({
    id: serviceProvider.id,
    name: serviceProvider.name,
    specs: serviceProvider.specs,
    rating: serviceProvider.rating,
    activeJobsCount: serviceProvider.activeJobsCount,
    // Surfaced so the console can mark who is actually online — an operator
    // picking an Offline service provider should be able to see that they are.
    availability: serviceProvider.availability,
    city: serviceProvider.city?.name || null,
    score: Math.round(score),
    breakdown: { proximity, skill, rating, workload },
    distanceKm: distanceKm ?? null,
    tier: serviceProvider.tier,
    ...(authorized === undefined ? {} : { authorizedForBrand: authorized }),
  }));
}

const ELIGIBILITY_TEXT = {
  ACCOUNT_RESTRICTED: 'Login account is blocked or suspended',
  FINAL_APPROVAL_REQUIRED: 'Onboarding not approved yet',
  APPROVED_CATEGORIES_REQUIRED: 'No approved service categories',
  DOCUMENT_REVIEW_REQUIRED: 'Aadhaar / background check not verified',
  PAID_KIT_RECEIPT_REQUIRED: 'Kit not paid or kit receipt not verified',
  PROFILE_MISSING: 'Partner profile missing',
};

/**
 * Why each partner can or can't take this request — shown on the assignment
 * console, so an empty shortlist explains itself (no partner in the city,
 * not approved for the category, onboarding incomplete …) instead of looking
 * like assignment is broken. Also returns when the search auto-cancels.
 */
export async function assignmentCheck(id) {
  const serviceRequest = await findOr404(id);
  const booking = serviceRequest.booking ? await Booking.findById(serviceRequest.booking).select('address searchExpiresAt status').lean() : null;
  const city = serviceRequest.zone || booking?.address?.city || null;
  const area = {
    city,
    state: booking?.address?.state,
    pincode: serviceRequest.pincode || booking?.address?.pincode,
    latitude: serviceRequest.customerLocation?.latitude ?? booking?.address?.latitude,
    longitude: serviceRequest.customerLocation?.longitude ?? booking?.address?.longitude,
  };
  const deadline = serviceRequest.isAccepted || !['New', 'Assigned', 'Pending'].includes(serviceRequest.status)
    ? null
    : booking?.searchExpiresAt || (serviceRequest.createdAt ? new Date(new Date(serviceRequest.createdAt).getTime() + SEARCH_WINDOW_MS) : null);

  // Brand jobs go only to partners NCC assigned to that brand and category.
  const brandOnly = Boolean(serviceRequest.warrantyClaim && serviceRequest.brand) && await brandHasPartners(serviceRequest.brand);
  const [brandName, categoryId] = brandOnly ? await Promise.all([Brand.findById(serviceRequest.brand).select('name').lean().then(b => b?.name || 'this brand'), categoryIdFor(serviceRequest.category)]) : [];

  const providers = await ServiceProvider.find({ status: { $in: ['Active', 'Pending', 'Inactive', 'Suspended'] } }).populate('city').lean();
  const partners = await Promise.all(providers.map(async (provider) => {
    const reasons = [];
    if (provider.status !== 'Active') reasons.push(`Account is ${provider.status}`);
    else {
      const eligibility = await eligibilityFor(provider, { category: serviceRequest.category });
      for (const code of eligibility.reasons) {
        reasons.push(code === 'CATEGORY_NOT_APPROVED' ? `Not approved for ${serviceRequest.category}` : ELIGIBILITY_TEXT[code] || code);
      }
    }
    if (brandOnly && !worksForBrand(provider, serviceRequest.brand, categoryId)) reasons.push(`Not assigned to ${brandName} for ${serviceRequest.category}`);
    if (city && !inWarrantyServiceArea(provider, area)) {
      const km = inWarrantyServiceArea(provider, { city, state: area.state, pincode: provider.servicePincodes?.[0] || area.pincode }) ? calculateDistanceKm(area.latitude, area.longitude, provider.location?.latitude, provider.location?.longitude) : null;
      reasons.push(km != null && !provider.servicePincodes?.length ? `${km} km away (their limit is ${provider.serviceRadiusKm || DEFAULT_SERVICE_RADIUS_KM} km)` : `Does not serve ${city}`);
    }
    if ((serviceRequest.declinedBy || []).some((d) => String(d) === String(provider._id))) reasons.push('Already declined this request');
    return {
      id: String(provider._id),
      name: provider.name,
      city: provider.serviceCityName || provider.city?.name || null,
      availability: provider.availability,
      status: provider.status,
      canAssign: reasons.length === 0,
      reasons: [...new Set(reasons)],
    };
  }));
  partners.sort((a, b) => Number(b.canAssign) - Number(a.canAssign) || a.reasons.length - b.reasons.length || a.name.localeCompare(b.name));
  return {
    category: serviceRequest.category,
    city,
    status: serviceRequest.status,
    searchDeadline: deadline,
    expired: searchHasExpired(serviceRequest, booking),
    partners,
  };
}

export const DISPATCH_RESPONSE_WINDOW_MS = 60000;

/**
 * Passes on every assignment its provider hasn't answered within the response
 * window. scheduleDispatchTimeout's in-memory timer is lost whenever the server
 * restarts (every deploy, every nodemon reload), which left those requests
 * pinned to a provider who never saw them. This sweep runs on an interval from
 * server.js and catches anything the timers missed.
 */
export async function sweepExpiredAssignments(now = new Date()) {
  const cutoff = new Date(now.getTime() - DISPATCH_RESPONSE_WINDOW_MS);
  const expired = await ServiceRequest.find({
    status: 'Assigned',
    isAccepted: { $ne: true },
    serviceProvider: { $ne: null },
    assignedAt: { $lt: cutoff },
  }).select('_id serviceProvider');

  let passedOn = 0;
  for (const sr of expired) {
    try {
      await declineAssignment(String(sr._id), String(sr.serviceProvider), { reason: 'timeout' });
      passedOn += 1;
    } catch (err) {
      // 409 once a Job exists (accepted in the meantime) — nothing to pass on.
      if (err.statusCode !== 409 && err.status !== 409) {
        console.warn('[dispatch-sweep]', String(sr._id), err.message);
      }
    }
  }
  return { checked: expired.length, passedOn };
}

/**
 * Assign a service provider (named, or the engine's top pick) and move the request to
 * 'Assigned'. Only requests that have not been picked up yet are assignable —
 * re-routing work already underway is a different operation with different
 * side-effects, and is deliberately not folded in here.
 */
export function scheduleDispatchTimeout(serviceRequestId, serviceProviderId, timeoutMs = 60000) {
  // No test exercises this real-time cascade (grep confirms — it's asserted
  // via declineAssignment directly, not by waiting out the clock), and
  // letting it schedule anyway is actively harmful under Jest: 60s comfortably
  // outlives any single test file, so by the time it fires the connection
  // that test set up is already torn down. The resulting error is caught and
  // console.warn'd correctly, but Jest attributes that log to a test file
  // that has already finished and fails the whole run over it — "Cannot log
  // after tests are done" — even though every individual test passed. This
  // was intermittent in CI depending on exactly when each 60s timer landed
  // relative to the rest of the suite.
  if (isTest) return;
  setTimeout(async () => {
    try {
      const sr = await ServiceRequest.findById(serviceRequestId);
      if (
        sr &&
        sr.status === 'Assigned' &&
        !sr.isAccepted &&
        String(sr.serviceProvider) === String(serviceProviderId)
      ) {
        console.log(`[dispatch-cascade] 60s timeout expired for serviceProvider ${serviceProviderId} on SR ${serviceRequestId}. Cascading to next nearest serviceProvider.`);
        await declineAssignment(serviceRequestId, serviceProviderId, { reason: 'timeout' });
      }
    } catch (err) {
      console.warn('[dispatch-cascade] Timeout cascade notice:', err.message);
    }
  }, timeoutMs);
}

/**
 * Assign a service provider (named, or the engine's top pick) and move the request to
 * 'Assigned'. Only requests that have not been picked up yet are assignable.
 */
export async function assignServiceProvider(id, serviceProviderId) {
  const serviceRequest = await findOr404(id);
  if (!['New', 'Assigned'].includes(serviceRequest.status)) {
    throw new ApiError(409, `Cannot assign a request in status "${serviceRequest.status}"`);
  }
  if (serviceRequest.paymentHold) throw new ApiError(409, 'The customer has not paid the advance for this booking yet');

  let booking = null;
  if (serviceRequest.booking) {
    booking = await Booking.findById(serviceRequest.booking);
  }

  if (booking && ['Cancelled', 'Completed'].includes(booking.status)) throw new ApiError(409, 'This booking is no longer available');
  if (searchHasExpired(serviceRequest, booking)) {
    if (booking) { const { expireStaleSearches } = await import('../booking/booking.service.js'); await expireStaleSearches(); }
    else await expireStaleServiceRequests();
    throw new ApiError(409, 'The 30-minute provider search has expired');
  }
  const warranty = warrantyContext(serviceRequest);
  let serviceProvider;
  let authorized = null;
  if (serviceProviderId) {
    serviceProvider = await ServiceProvider.findById(serviceProviderId);
    if (!serviceProvider) throw new ApiError(404, 'Service Provider not found');
    if (serviceProvider.status !== 'Active') throw new ApiError(409, `Service Provider is ${serviceProvider.status}, not Active`);
    await assertJobEligible(serviceProvider, { category: serviceRequest.category });
    const city = serviceRequest.zone || booking?.address?.city;
    if (city && !inWarrantyServiceArea(serviceProvider, { city, state: booking?.address?.state, pincode: serviceRequest.pincode || booking?.address?.pincode, latitude: serviceRequest.customerLocation?.latitude ?? booking?.address?.latitude, longitude: serviceRequest.customerLocation?.longitude ?? booking?.address?.longitude })) throw new ApiError(409, 'Service provider is outside the registered service area');
  } else {
    if (warranty) {
      // A held or finished claim is never auto-dispatched (Super Admin, Phase 8);
      // naming a partner explicitly is still allowed.
      const claim = await WarrantyClaim.findOne({
        _id: serviceRequest.warrantyClaim,
        brand: serviceRequest.brand,
      }).select('status').lean();
      if (['On Hold', 'Cancelled', 'Closed', 'Rejected'].includes(claim?.status)) {
        throw new ApiError(409, `Warranty claim is ${claim.status} — not dispatching`);
      }
    }
    const [best] = await rankServiceProviders({
      category: serviceRequest.category,
      city: serviceRequest.zone || booking?.address?.city,
      state: booking?.address?.state,
      pincode: serviceRequest.pincode || booking?.address?.pincode,
      latitude: serviceRequest.customerLocation?.latitude ?? booking?.address?.latitude,
      longitude: serviceRequest.customerLocation?.longitude ?? booking?.address?.longitude,
      exclude: serviceRequest.declinedBy || [],
      warranty,
      urgency: await allocationUrgency(serviceRequest),
    });
    serviceProvider = best?.serviceProvider;
    authorized = best?.authorized ?? null;
    if (!serviceProvider) throw new ApiError(409, 'No available serviceProvider to assign');
  }

  serviceRequest.serviceProvider = serviceProvider._id;
  serviceRequest.isAccepted = false;
  serviceRequest.assignedAt = new Date();
  if (serviceRequest.status === 'New') serviceRequest.status = 'Assigned';
  if (serviceRequest.isInstant) serviceRequest.instantStatus = 'ASSIGNED';
  serviceRequest.timeline.push({
    stepLabel: 'Assigned',
    done: true,
    timestamp: new Date(),
    description: `Assigned to ${serviceProvider.name}`,
  });
  await serviceRequest.save();

  if (booking) {
    booking.serviceProvider = serviceProvider._id;
    booking.isAccepted = false;
    if (booking.isInstant) booking.instantStatus = 'ASSIGNED';
    await booking.save();
  }

  // Socket notification dispatched strictly to the targeted service provider
  try {
    const io = getIO();
    const estEarnings = await estimateServiceProviderEarnings(serviceRequest, booking).catch(() => 0);
    const jobPayload = {
      bookingId: booking?.id || String(serviceRequest.booking),
      serviceRequestId: String(serviceRequest._id),
      category: serviceRequest.category,
      service: serviceRequest.description || 'Appliance Service',
      totalPrice: booking?.totalPrice ?? 0,
      estEarnings,
      isInstant: serviceRequest.isInstant,
      scheduledTime: booking?.timeSlot?.time || (serviceRequest.isInstant ? 'ASAP' : 'Scheduled'),
      scheduledDateLabel: booking?.timeSlot?.date || 'Today',
      assignedServiceProviderId: String(serviceProvider._id),
      assignedServiceProviderUserId: String(serviceProvider.user),
      instantStatus: serviceRequest.isInstant ? 'ASSIGNED' : null,
      isAvailableRequest: false,
    };
    if (warranty) {
      // Client #11: brand, product, issue, area, job + claim IDs, "Warranty Service".
      const claim = await WarrantyClaim.findById(serviceRequest.warrantyClaim).populate('brand', 'name');
      jobPayload.warranty = warrantyJobInfo(claim, serviceRequest);
      jobPayload.service = `${jobPayload.warranty?.serviceLabel}: ${claim?.productName} — ${claim?.issueName}`;
    }
    io.to(`service-provider:${serviceProvider._id}`).emit('job:assigned', jobPayload);
    io.to(`service-provider:${serviceProvider.user}`).emit('job:assigned', jobPayload);
    io.to(`service-provider:${serviceProvider._id}`).emit('instant:new_request', jobPayload);
    io.to(`service-provider:${serviceProvider.user}`).emit('instant:new_request', jobPayload);
  } catch (_e) {
    // Socket emit optional
  }

  // Schedule auto-timeout cascade (60s)
  scheduleDispatchTimeout(serviceRequest._id, serviceProvider._id);

  if (warranty) {
    await warrantyHook('offer', () => onWarrantyJobOffered(serviceRequest, serviceProvider, { authorized, manual: Boolean(serviceProviderId) }));
  }

  // A warranty job is only *offered* here; its customer hears "Technician
  // Assigned" from the claim once the partner accepts (Phase 10).
  if (!warranty) {
    await emitNotification('serviceProvider.assigned', {
      user: serviceRequest.user,
      serviceProviderName: serviceProvider.name,
      serviceRequestId: serviceRequest.id,
    });
  }

  return ServiceRequest.findById(id).populate('serviceProvider', 'name rating specs');
}

/**
 * A service provider turns down a request that was assigned to them.
 *
 * There was no reject at all before: the service provider app's "Decline" only
 * filtered the card out of local state, so the request stayed assigned to them
 * forever, reappeared on the next refresh, and was never offered to anybody
 * else. Rejecting has to actually release the work — clear the assignee, put
 * the request back in the pool, remember who said no, and immediately look for
 * the next best service provider.
 */
export async function declineAssignment(id, serviceProviderId, { reason = 'declined' } = {}) {
  const serviceRequest = await findOr404(id);

  // If already at terminal states (Completed / Closed / Cancelled), cannot reject
  if (serviceRequest.status === 'Closed' || serviceRequest.status === 'Cancelled' || serviceRequest.status === 'Completed') {
    throw new ApiError(409, `Cannot reject a request in terminal status "${serviceRequest.status}"`);
  }

  // An open offer (broadcast to the city, assigned to nobody) has no assignee
  // to release — declining it just takes it out of this provider's feed.
  if (!serviceRequest.serviceProvider && serviceRequest.status === 'New' && serviceProviderId) {
    await ServiceRequest.updateOne(
      { _id: serviceRequest._id },
      { $addToSet: { declinedBy: serviceProviderId, declinedOpenOfferBy: serviceProviderId } },
    );
    return { declined: true, reassignedTo: null };
  }

  // You can only decline your own assignment. There was no check at all, so any
  // service provider who knew (or guessed) a request id could release somebody else's
  // job out from under them — the caller's id was accepted and only ever used to
  // record who declined. listAvailableJobs only ever surfaces requests assigned
  // to the caller, so this is exactly the set the service provider app can act on.
  if (String(serviceRequest.serviceProvider || '') !== String(serviceProviderId || '')) {
    throw new ApiError(403, 'This request is not assigned to you');
  }

  // Once it has been accepted there is a Job carrying real progress (travel,
  // diagnosis, parts, earnings). This used to fall straight through to
  // Job.deleteMany() below, so a late decline silently destroyed that work.
  // Same rule the available-jobs feed uses: any Job at all takes it out of play.
  if (await Job.exists({ serviceRequest: serviceRequest._id })) {
    throw new ApiError(409, 'This request has already been accepted and can no longer be rejected');
  }

  if (serviceProviderId && !serviceRequest.declinedBy.some((t) => String(t) === String(serviceProviderId))) {
    serviceRequest.declinedBy.push(serviceProviderId);
  }
  if (serviceProviderId && (!serviceRequest.declinedAssignmentBy || !serviceRequest.declinedAssignmentBy.some((t) => String(t) === String(serviceProviderId)))) {
    serviceRequest.declinedAssignmentBy = serviceRequest.declinedAssignmentBy || [];
    serviceRequest.declinedAssignmentBy.push(serviceProviderId);
  }
  const declinedProviderId = serviceRequest.serviceProvider;
  serviceRequest.serviceProvider = null;
  serviceRequest.status = 'New';
  if (serviceRequest.isInstant) serviceRequest.instantStatus = 'SEARCHING';
  serviceRequest.timeline.push({
    stepLabel: 'New',
    done: true,
    timestamp: new Date(),
    description: 'Declined by serviceProvider — searching for another serviceProvider',
  });
  await serviceRequest.save();

  // The customer's screens read the booking, so it has to let go of the
  // service provider too or they keep seeing someone who is not coming.
  let customerUserId = null;
  let booking = null;
  if (serviceRequest.booking) {
    booking = await Booking.findById(serviceRequest.booking);
    if (booking) {
      customerUserId = booking.user ? String(booking.user._id || booking.user) : null;
      booking.serviceProvider = null;
      if (booking.isInstant) booking.instantStatus = 'SEARCHING';
      booking.status = 'Upcoming';
      await booking.save();
    }
  } else if (serviceRequest.user) {
    customerUserId = String(serviceRequest.user._id || serviceRequest.user);
  }

  // Emit realtime updates to the customer and service provider rooms
  try {
    const io = getIO();
    if (customerUserId) {
      io.to(`user:${customerUserId}`).emit('instant:status_update', {
        bookingId: serviceRequest.booking ? String(serviceRequest.booking) : null,
        serviceRequestId: serviceRequest.id,
        instantStatus: 'SEARCHING',
        serviceProvider: null,
      });
      io.to(`user:${customerUserId}`).emit('service_request:updated', {
        serviceRequestId: serviceRequest.id,
        status: 'New',
        serviceProvider: null,
      });
      io.to(`user:${customerUserId}`).emit('booking:updated', {
        bookingId: serviceRequest.booking ? String(serviceRequest.booking) : null,
        serviceProvider: null,
      });
    }
    io.to('instant:serviceProviders').emit('instant:status_update', {
      bookingId: serviceRequest.booking ? String(serviceRequest.booking) : null,
      serviceRequestId: serviceRequest.id,
      instantStatus: 'SEARCHING',
      serviceProvider: null,
    });
  } catch {
    // Socket might not be initialized during isolated tests
  }

  if (serviceRequest.warrantyClaim) {
    await warrantyHook('decline', async () => {
      const declined = await ServiceProvider.findById(declinedProviderId).select('name').lean();
      await onWarrantyJobDeclined(serviceRequest, declined?.name, reason);
    });
  }

  // Offer it to the next best service provider right away. Nobody else being
  // available is a normal outcome — it stays queued for the next sweep.
  let reassignedTo = null;
  try {
    const updated = await assignServiceProvider(String(serviceRequest._id), null);
    reassignedTo = updated.serviceProvider?.name || null;
  } catch {
    reassignedTo = null;
  }

  // A warranty job is never thrown into the open pool, where any partner in
  // the city could take it regardless of skill or brand authorization. With
  // nobody eligible left, Super Admin is told to assign it by hand.
  if (!reassignedTo && serviceRequest.warrantyClaim) {
    await warrantyHook('allocation-failed', () =>
      markAllocationFailedFor(serviceRequest, 'Every eligible partner declined or did not respond'),
    );
    return { declined: true, reassignedTo: null };
  }

  // If no single provider was directly assigned, it is now an open pool job for everyone
  if (!reassignedTo) {
    try {
      const io = getIO();
      const city = (serviceRequest.zone || booking?.address?.city || '').toLowerCase().trim();
      const openJobPayload = {
        bookingId: serviceRequest.booking ? String(serviceRequest.booking) : null,
        serviceRequestId: String(serviceRequest._id),
        category: serviceRequest.category,
        service: serviceRequest.description || 'Appliance Service',
        totalPrice: booking?.totalPrice ?? 0,
        isInstant: Boolean(serviceRequest.isInstant),
        scheduledTime: booking?.timeSlot?.time || (serviceRequest.isInstant ? 'ASAP' : 'Scheduled'),
        scheduledDateLabel: booking?.timeSlot?.date || 'Today',
        assignedServiceProviderId: null,
        assignedServiceProviderUserId: null,
        instantStatus: serviceRequest.isInstant ? 'SEARCHING' : null,
        isAvailableRequest: true,
      };
      await emitEligibleOffers(io, openJobPayload, { city, state: booking?.address?.state });
    } catch {
      // Socket emit optional
    }
  }

  return { declined: true, reassignedTo };
}

/**
 * Drains the backlog of requests that were created while nobody was online.
 *
 * Auto-assignment used to run exactly once, inside createBooking: if no
 * service provider was Available at that instant the request was written with
 * service provider: null and nothing ever looked at it again, so it sat in the
 * super-admin queue forever. This is called when a service provider comes online —
 * the moment a previously-unassignable request becomes assignable.
 */
export async function autoAssignPendingRequests({ limit = 25 } = {}) {
  await expireStaleServiceRequests();
  const pending = await ServiceRequest.find({ serviceProvider: null, status: 'New', paymentHold: { $ne: true } })
    .sort({ createdAt: 1 })
    .limit(limit)
    .select('_id');

  const assigned = [];
  for (const { _id } of pending) {
    try {
      // Sequential on purpose: each assignment feeds the workload term the next
      // one is ranked against, so these must not run in parallel or the whole
      // backlog lands on whoever happens to rank first.
      const updated = await assignServiceProvider(String(_id), null);
      assigned.push(updated.humanId || String(_id));
    } catch {
      // No eligible service provider for this one, or it moved on under us. Leave it
      // queued for the next sweep rather than failing the whole batch.
    }
  }

  return { assignedCount: assigned.length, assigned };
}

/** Expire warranty/direct requests which do not have a Booking parent. */
export async function expireStaleServiceRequests(now = new Date()) {
  const stale = await ServiceRequest.find({ booking: null, status: { $in: ['New', 'Assigned', 'Pending'] }, isAccepted: { $ne: true }, createdAt: { $lte: new Date(now.getTime() - SEARCH_WINDOW_MS) } });
  let expired = 0;
  for (const request of stale) {
    if (await Job.exists({ serviceRequest: request._id, activeStep: { $ne: 'cancelled' } })) continue;
    const reason = 'Provider search expired after 30 minutes without acceptance';
    const updated = await ServiceRequest.findOneAndUpdate({ _id: request._id, status: { $in: ['New', 'Assigned', 'Pending'] }, isAccepted: { $ne: true } }, { $set: { status: 'Cancelled', ...(request.isInstant ? { instantStatus: 'CANCELLED' } : {}), cancelledAt: now, cancellationReason: reason, searchEndReason: 'SEARCH_TIMEOUT' }, $push: { timeline: { stepLabel: 'Cancelled', done: true, timestamp: now, description: reason } }, $inc: { __v: 1 } }, { new: true });
    if (!updated) continue;
    expired++;
    await warrantyHook('search expiry', () => syncClaimFromJob(updated));
    const provider = updated.serviceProvider ? await ServiceProvider.findById(updated.serviceProvider).select('user') : null;
    const payload = { serviceRequestId: updated.id, humanId: updated.humanId, status: 'Cancelled', reason, cancelledBy: 'system' };
    const io = getIO();
    if (io) {
      io.to('admins').emit('service_request:updated', payload);
      io.to(`user:${updated.user}`).emit('service_request:updated', payload);
      if (provider) {
        io.to(`user:${provider.user}`).to(`service-provider:${provider.user}`).to(`service-provider:${provider.id}`).emit('job:cancelled', payload);
      }
    }
    if (provider?.user) await emitNotification('job.search_expired', { user: provider.user, humanId: updated.humanId, reason, dedupeKey: `search-expired:${updated.id}` });
  }
  return { checked: stale.length, expired };
}
