import { issueInvoice } from '../booking/customerInvoice.service.js';
import { searchHasExpired } from '../shared/dispatchPolicy.js';
import { inWarrantyServiceArea } from '../shared/assignmentEngine.js';
import { assertJobEligible, eligibilityFor } from '../provider-onboarding/eligibility.service.js';
import { runInTransaction } from '../../utils/transaction.js';
import { flushAudit } from '../partner-warranty/claimTimeline.js';
import { isOwnUploadUrl } from '../shared/fileUpload.js';
import mongoose from 'mongoose';
import { Job } from './job.model.js';
import { ServiceProvider } from './serviceProvider.model.js';
import { EarningsTally } from './earningsTally.model.js';
import { PartOrder } from './partOrder.model.js';
import { ServiceRequest } from '../service-requests/serviceRequest.model.js';
import { transitionStatus } from '../service-requests/serviceRequest.service.js';
import { Booking } from '../booking/booking.model.js';
import { findAvailableServiceProvider } from '../shared/assignmentEngine.js';
import { INSTANT_ROOM } from '../../sockets/instantBooking.gateway.js';
import { AMCSubscription } from '../warranty-amc-exchange/amcSubscription.model.js';
import { AMCVisit } from '../warranty-amc-exchange/amcVisit.model.js';
import { inspectionBlocksBilling } from '../amc/amc.service.js';
import { ExtendedWarrantyPlan } from '../warranty-amc-exchange/extendedWarrantyPlan.model.js';
import { ExtendedWarrantyOrder } from '../warranty-amc-exchange/extendedWarrantyOrder.model.js';
import { Payment } from '../payments-wallet/payment.model.js';
import { createRazorpayOrder, verifyRazorpaySignature } from '../payments-wallet/paymentGateway.js';
import { raiseServiceProviderClaim } from './claim.service.js';
import { Claim } from '../warranty-amc-exchange/claim.model.js';
import { Brand } from '../super-admin/brand.model.js';
import { WarrantyClaim } from '../partner-warranty/warrantyClaim.model.js';
import { warrantyInfoBySr, warrantyJobInfo, syncClaimFromJob } from '../partner-warranty/claimDispatch.js';
import { getOrCreateConversation } from '../chat/conversation.service.js';
import { emit as emitNotification, sendAdHocPush } from '../notifications/notification.service.js';
import { getIO } from '../../sockets/io.js';
import { env } from '../../config/env.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { JOB_STEP_TRANSITIONS, SERVICE_REQUEST_TRANSITIONS } from '../../config/constants.js';
import { estimateServiceProviderEarnings } from '../shared/serviceProviderEarnings.js';
import { initialJobPayout, withAddOnPayout, computeJobBilling, isAmcPayoutApprovalGated } from '../shared/servicePartnerPayout.js';
import { computeCharges } from '../shared/pricingEngine.js';
import { extraWorkView } from './extraWork.js';
import { awardForSpend } from '../rewards-loyalty/rewards.service.js';
import { syncPartner } from '../partner-growth/progress.service.js';
import { loadBookableOfferings } from '../catalog/offeringBrowse.service.js';
import { buildQuote } from '../catalog/quote.service.js';
import { toRupees } from '../catalog/money.js';
import { Category } from '../catalog/category.model.js';
import { Variant } from '../catalog/variant.model.js';
import { ServiceOffering } from '../catalog/serviceOffering.model.js';
import { Review } from '../reviews/review.model.js';
import { upsertTracking } from '../super-admin/liveTracking.service.js';
import { withWarranty } from '../service-requests/ownedAppliance.service.js';
import { SparePartCatalog } from '../super-admin/sparePartCatalog.model.js';
import { ServiceProviderInventoryItem } from './serviceProviderInventoryItem.model.js';
import { PartnerStockLedger } from '../spare-parts/partnerStockLedger.model.js';
import { PartnerWalletTransaction } from '../spare-parts/partnerWalletTransaction.model.js';
import { City } from '../super-admin/city.model.js';

async function syncJobTracking(job, stepOverride) {
  try {
    const step = stepOverride || job.activeStep;
    const isTraveling = step === 'ontheway' || step === 'revisit_ontheway';
    const status = isTraveling ? 'On the way' : step === 'completed' ? 'Completed' : 'Repairing';
    const srId = job.serviceRequest?._id || job.serviceRequest;
    const sr = job.serviceRequest?.customerLocation ? job.serviceRequest : await ServiceRequest.findById(srId);
    const providerId = job.serviceProvider?._id || job.serviceProvider;
    const provider = job.serviceProvider?.name ? job.serviceProvider : await ServiceProvider.findById(providerId);
    const lat = sr?.customerLocation?.latitude ?? provider?.location?.latitude ?? 28.6139;
    const lng = sr?.customerLocation?.longitude ?? provider?.location?.longitude ?? 77.2090;

    const tracking = await upsertTracking({
      job: job._id,
      serviceProvider: providerId,
      status,
      eta: '15 mins',
      location: sr?.zone || 'Customer Location',
      coords: { lat, lng },
    });
    const io = getIO();
    if (io) {
      io.to('tracking:super-admin').emit('tracking:update', tracking.toJSON());
      if (provider?.city) {
        io.to(`tracking:city:${provider.city}`).emit('tracking:update', tracking.toJSON());
      }
    }
  } catch (err) {
    console.warn('[job.service] syncJobTracking non-fatal error:', err.message);
  }
}

const IST_DAY = (date) => new Date(date).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/**
 * A visit booked for a future day cannot be started today: before this, a
 * partner could tap "Start Trip" on a Friday booking on Monday, putting the
 * customer's job in progress days early.
 */
export function assertNotBeforeScheduledDay(booking, now = new Date()) {
  if (!booking || booking.isInstant || !booking.scheduledDate) return;
  if (IST_DAY(booking.scheduledDate) > IST_DAY(now)) {
    const when = new Date(booking.scheduledDate).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
    throw new ApiError(409, `This visit is booked for ${when}. You can start the trip on that day.`);
  }
}

function ensureTransition(job, toStep) {
  if (job.activeStep === toStep) return;
  const allowed = JOB_STEP_TRANSITIONS[job.activeStep] || [];
  if (!allowed.includes(toStep)) {
    throw new ApiError(
      400,
      `Cannot move from "${job.activeStep}" to "${toStep}" (allowed: ${allowed.join(', ') || 'none — terminal state'})`,
    );
  }
  // The inspection photos ("Required for verification" in the partner app) are
  // the only on-site proof of what was found. They used to be optional on the
  // server, so a partner could skip straight through the inspection.
  if (job.activeStep === 'inspection') {
    const photos = job.diagnosis?.photos || {};
    if (!photos.product || !photos.serial) {
      throw new ApiError(400, 'Upload the product photo and the serial-number photo before leaving the inspection step');
    }
  }
}

async function findOwnedJob(serviceProviderId, jobId) {
  const job = await Job.findById(jobId).populate({ path: 'serviceRequest', populate: [{path:'user'},{path:'booking',select:'-businessBilling'},{path:'appliance'}] });
  if (!job) throw new ApiError(404, 'Job not found');
  if (String(job.serviceProvider) !== serviceProviderId) throw new ApiError(403, 'Not authorized to access this job');
  if (job.serviceRequest?.status === 'Cancelled' || job.serviceRequest?.booking?.status === 'Cancelled') job.activeStep = 'cancelled';
  if (job.serviceRequest?.booking?.completionOtp && !job.serviceRequest.completionOtp) {
    job.serviceRequest.completionOtp = job.serviceRequest.booking.completionOtp;
  }
  if (!job.spareParts || job.spareParts.length === 0) {
    const poList = await PartOrder.find({ job: job._id });
    if (poList.length > 0) {
      job.spareParts = poList.map((po) => ({
        name: po.partName,
        sku: po.sku,
        price: po.price || 0,
        checked: true,
        source: 'manual',
      }));
    }
  }
  return job;
}

/**
 * Job.activeStep and ServiceRequest.status are two separate state machines
 * (JOB_STEP_TRANSITIONS / SERVICE_REQUEST_TRANSITIONS) that this service keeps
 * in lockstep — every service provider action that moves the job forward also drives
 * the ServiceRequest through its matching status, since brand-admin/customer
 * screens read the ServiceRequest, not the Job. `srStatus` is the target
 * ServiceRequest status; transitionStatus() itself throws if that move isn't
 * legal from the current status, which is the desired behavior here (a
 * mismatch means the two machines have drifted out of sync — a real bug, not
 * something to silently swallow).
 */
async function simpleTransition(serviceProviderId, jobId, toStep, srStatus) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  if(job.warrantyClaim&&job.providerRescheduleStatus==='PENDING')throw new ApiError(409,'Respond to the reschedule request before starting the visit');

  let targetStep = toStep;
  if (job.activeStep === 'revisit_scheduled' && toStep === 'ontheway') targetStep = 'revisit_ontheway';
  if ((job.activeStep === 'revisit_scheduled' || job.activeStep === 'revisit_ontheway') && toStep === 'inspection') targetStep = 'revisit_arrived';
  if ((job.activeStep === 'revisit_arrived' || job.activeStep === 'revisit_complete') && toStep === 'repaircomplete') targetStep = 'revisit_complete';

  ensureTransition(job, targetStep);
  if (targetStep === 'ontheway') assertNotBeforeScheduledDay(job.serviceRequest?.booking);
  job.activeStep = targetStep;
  let updatedSr = null;
  const STEP_DESCRIPTIONS = {
    ontheway: 'Partner is on the way',
    inspection: 'Partner arrived for inspection',
    repaircomplete: 'Repair completed',
    revisit_ontheway: 'Partner is on the way (revisit)',
    revisit_arrived: 'Partner arrived (revisit)',
    revisit_complete: 'Repair completed (revisit)',
  };
  const stepDescription = STEP_DESCRIPTIONS[targetStep] || `Status updated: ${srStatus || targetStep}`;
  if (job.warrantyClaim && ['repaircomplete', 'revisit_complete'].includes(targetStep)) {
    let savedClaim;
    await runInTransaction(async session => {
      await job.save(session ? { session } : undefined);
      const sr = await ServiceRequest.findById(job.serviceRequest._id || job.serviceRequest).session(session);
      updatedSr = SERVICE_REQUEST_TRANSITIONS[sr?.status]?.includes(srStatus)
        ? await transitionStatus(sr._id, srStatus, { description: stepDescription, session, skipWarrantySync: true }) : sr;
      await syncClaimFromJob(updatedSr, { session, persistOnly: true, onPersist: c => { savedClaim = c; } });
    });
    if (savedClaim) await flushAudit(savedClaim);
  } else {
    await job.save();
  }
  if (!updatedSr && srStatus) {
    const serviceRequest = await ServiceRequest.findById(job.serviceRequest._id || job.serviceRequest);
    if (SERVICE_REQUEST_TRANSITIONS[serviceRequest?.status]?.includes(srStatus)) {
      updatedSr = await transitionStatus(job.serviceRequest, srStatus, { description: stepDescription });
    } else {
      updatedSr = serviceRequest;
    }
  } else if (!updatedSr) {
    updatedSr = await ServiceRequest.findById(job.serviceRequest._id || job.serviceRequest);
  }

  if (targetStep === 'ontheway' || targetStep === 'revisit_ontheway') {
    try {
      const sr = updatedSr || (await ServiceRequest.findById(job.serviceRequest._id || job.serviceRequest));
      const provider = await ServiceProvider.findById(serviceProviderId);
      // Warranty jobs: the claim sends its own "Technician On the Way" (Phase 10).
      if (sr?.user && !sr.warrantyClaim) {
        await emitNotification('serviceProvider.ontheway', {
          user: sr.user,
          serviceProviderName: provider?.name || 'Service Provider',
          bookingId: sr.booking,
          serviceRequestId: sr._id || sr.id,
        });
      }
    } catch (e) {
      console.error('[notification] Failed to emit serviceProvider.ontheway:', e.message);
    }
  }

  // Real-time socket notification to customer and booking room
  try {
    const io = getIO();
    if (io && updatedSr) {
      const stepPayload = {
        bookingId: updatedSr.booking ? String(updatedSr.booking) : null,
        serviceRequestId: String(updatedSr._id || updatedSr.id),
        status: updatedSr.status,
        activeStep: targetStep,
        instantStatus: targetStep === 'ontheway' || targetStep === 'revisit_ontheway' ? 'EN_ROUTE' :
                       targetStep === 'inspection' || targetStep === 'revisit_arrived' ? 'ARRIVED' :
                       targetStep === 'repaircomplete' || targetStep === 'revisit_complete' ? 'REPAIR_DONE' : targetStep,
      };
      if (updatedSr.user) {
        io.to(`user:${updatedSr.user}`).emit('booking:updated', stepPayload);
        io.to(`user:${updatedSr.user}`).emit('service_request:updated', stepPayload);
        io.to(`user:${updatedSr.user}`).emit('instant:status_update', stepPayload);
      }
      if (updatedSr.booking) {
        io.to(`booking:${updatedSr.booking}`).emit('booking:updated', stepPayload);
      }
    }
  } catch (_sockErr) {
    // Non-blocking socket emission
  }

  await syncJobTracking(job, targetStep);

  // A job step can matter to a warranty claim without changing the request's
  // status (on the way to an already-scheduled visit), so sync here as well as
  // in transitionStatus — the sync is forward-only, so running twice is harmless.
  if (updatedSr?.warrantyClaim) {
    await syncClaimFromJob(updatedSr).catch((err) => console.warn('[partner-warranty] step sync failed:', err.message));
  }

  return job;
}

// Populated on the pre-accept ServiceRequest so the "AMC Plan Details" /
// "Extended Warranty" cards on the job screen show the customer's real
// coverage before the service provider has accepted. Those cards used to be
// hardcoded — "AMC Gold Plan", "15 Jan 2027", "3" visits remaining — for every
// AMC job regardless of which plan (or how many visits) the customer actually
// had left. Once accepted, acceptJob() below snapshots this same data onto the
// Job document itself (job.amc / job.ew), so listActiveJobs needs no populate.
const AMC_POPULATE = { path: 'amcSubscription', populate: { path: 'plan', select: 'name' } };
const EW_POPULATE = { path: 'extendedWarrantyOrder' };

export async function listAvailableJobs(serviceProviderId) {
  const provider = await ServiceProvider.findById(serviceProviderId).populate('city');
  if (!(await eligibilityFor(provider)).eligible) return [];
  const serviceProviderCity = (provider?.serviceCityName || provider?.city?.name || '').toLowerCase().trim();

  const acceptedServiceRequestIds = await Job.distinct('serviceRequest');
  const srs = await ServiceRequest.find({
    $or: [
      { serviceProvider: serviceProviderId, status: 'Assigned' },
      // Open offers: broadcast to everyone in the city — except a partner who
      // already said no to this request, whether it was offered to them
      // directly (declinedAssignmentBy) or from the open feed (both land in declinedBy).
      // Partner-warranty jobs are never open offers: they go only to a partner
      // who passes the warranty rules (skill, brand, service area).
      { serviceProvider: null, status: { $in: ['New', 'Assigned', 'Pending'] }, declinedBy: { $ne: serviceProviderId }, warrantyClaim: null },
    ],
    _id: { $nin: acceptedServiceRequestIds },
    paymentHold: { $ne: true },
  })
    .populate('user').populate({path:'booking',select:'-businessBilling'})
    .populate(AMC_POPULATE)
    .populate(EW_POPULATE)
    .sort({ createdAt: -1 });

  const allowedCategories = await Promise.all(srs.map(sr => eligibilityFor(provider, { category: sr.category })));
  const visible = srs.filter((sr, index) => {
    if (!allowedCategories[index].eligible || searchHasExpired(sr, sr.booking)) return false;
    const areaCity = sr.zone || sr.booking?.address?.city;
    if (areaCity && !inWarrantyServiceArea(provider, { city: areaCity, state: sr.booking?.address?.state, pincode: sr.pincode || sr.booking?.address?.pincode, latitude: sr.customerLocation?.latitude ?? sr.booking?.address?.latitude, longitude: sr.customerLocation?.longitude ?? sr.booking?.address?.longitude })) return false;
    // If specifically assigned to this service provider, always visible to them
    if (sr.serviceProvider && String(sr.serviceProvider) === String(serviceProviderId)) {
      return true;
    }

    // For broadcast unassigned jobs, only show if in service provider's city
    if (!serviceProviderCity) return false;
    const jobCity = (sr.zone || sr.booking?.address?.city || '').toLowerCase().trim();
    return Boolean(jobCity && jobCity === serviceProviderCity);
  });

  // What the partner will earn if they accept: the booking's fixed catalogue
  // payout (docs/master-catalogue Phase 5) — the same rule acceptJob freezes
  // onto the Job — or the brand RateCard for a complaint with no booking.
  const warrantyInfo = await warrantyInfoBySr(visible);
  return Promise.all(
    visible.map(async (sr) => {
      const estEarnings = await estimateServiceProviderEarnings(sr, sr.booking);
      return { ...sr.toJSON(), estEarnings, warranty: warrantyInfo.get(String(sr._id)) || null };
    }),
  );
}

/**
 * Headline figures for the service provider's History and Dashboard screens.
 * Those screens used to show a fixed "4.9 ★", "99.2% success rate" and
 * "Elite Partner" for everyone; every number here comes from real jobs and
 * customer reviews, and is null when there is nothing to base it on yet.
 */
export async function getJobSummary(serviceProviderId) {
  const providerObjectId = new mongoose.Types.ObjectId(String(serviceProviderId));
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [jobStats, ratingStats] = await Promise.all([
    Job.aggregate([
      { $match: { serviceProvider: providerObjectId } },
      {
        $group: {
          _id: null,
          totalJobs: { $sum: 1 },
          completedJobs: { $sum: { $cond: [{ $eq: ['$activeStep', 'completed'] }, 1, 0] } },
          inProgressJobs: {
            $sum: { $cond: [{ $in: ['$activeStep', ['completed', 'idle', 'cancelled']] }, 0, 1] },
          },
          completedToday: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$activeStep', 'completed'] }, { $gte: ['$updatedAt', startOfToday] }] },
                1,
                0,
              ],
            },
          },
          lifetimeEarnings: {
            $sum: {
              $cond: [
                { $eq: ['$activeStep', 'completed'] },
                { $ifNull: ['$billingEstimate.serviceProviderEarnings', 0] },
                0,
              ],
            },
          },
        },
      },
    ]),
    Review.aggregate([
      { $match: { serviceProvider: providerObjectId, serviceProviderRating: { $gte: 1 } } },
      { $group: { _id: null, average: { $avg: '$serviceProviderRating' }, count: { $sum: 1 } } },
    ]),
  ]);

  const jobs = jobStats[0] || {};
  const ratings = ratingStats[0];
  const incentiveAgg = await PartnerWalletTransaction.aggregate([
    { $match: { serviceProvider: providerObjectId, type: 'SPARE_PARTS_INCENTIVE' } },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  const sparePartsIncentiveTotal = Number(incentiveAgg[0]?.total || 0);
  const totalJobs = jobs.totalJobs || 0;
  const completedJobs = jobs.completedJobs || 0;

    return {
      totalJobs,
      completedJobs,
      inProgressJobs: jobs.inProgressJobs || 0,
      completedToday: jobs.completedToday || 0,
      lifetimeEarnings: (jobs.lifetimeEarnings || 0) + sparePartsIncentiveTotal,
      sparePartsIncentiveTotal,
    // Exclude active in-progress jobs from the denominator so ongoing work
    // isn't counted as an incomplete/failed job.
    completionRate:
      completedJobs + (jobs.cancelledJobs || 0) > 0
        ? Math.round((completedJobs / (completedJobs + (jobs.cancelledJobs || 0))) * 100)
        : completedJobs > 0
          ? 100
          : null,
    rating: ratings ? Number(ratings.average.toFixed(1)) : null,
    reviewCount: ratings?.count || 0,
  };
}

export async function listActiveJobs(serviceProviderId) {
  const candidates = await Job.find({ serviceProvider: serviceProviderId, activeStep: { $nin: ['completed', 'idle', 'cancelled'] } })
    .populate({ path: 'serviceRequest', populate: [{path:'user'},{path:'booking',select:'-businessBilling'},{path:'appliance'}] })
    .sort({ createdAt: -1 });
  // Also hide legacy jobs whose parent was cancelled before Job cancellation
  // was synchronized, so an already-cancelled booking cannot remain active.
  const jobs = candidates.filter(job => job.serviceRequest?.status !== 'Cancelled' && job.serviceRequest?.booking?.status !== 'Cancelled');

  await Promise.all(
    jobs.map(async (j) => {
      if (j.serviceRequest) {
        if (j.serviceRequest.booking?.completionOtp && !j.serviceRequest.completionOtp) {
          j.serviceRequest.completionOtp = j.serviceRequest.booking.completionOtp;
        }
      }
      if (!j.spareParts || j.spareParts.length === 0) {
        const poList = await PartOrder.find({ job: j._id });
        if (poList.length > 0) {
          j.spareParts = poList.map((po) => ({
            name: po.partName,
            sku: po.sku,
            price: po.price || 0,
            checked: true,
            source: 'manual',
          }));
        }
      }
    }),
  );

  // Partner-warranty jobs: brand, product, issue, NCCJ / claim IDs (client #11).
  // They're this partner's accepted jobs, so the full block (address included).
  const warrantyInfo = await warrantyInfoBySr(jobs.map((j) => j.serviceRequest).filter(Boolean), { forAssignedPartner: true });
  return jobs.map((j) => ({ ...j.toJSON(), warranty: (j.serviceRequest && warrantyInfo.get(String(j.serviceRequest._id))) || null }));
}

const HISTORY_TYPE_FILTERS = {
  paid: ['NCC Paid Service'],
  quick: ['NCC Paid Service'],
  warranty: ['Brand Warranty', 'NCC Extended Warranty'],
  foc: ['Brand Warranty', 'NCC Extended Warranty'],
  amc: ['AMC Visit'],
};

async function attachSparePartsIncentive(serviceProviderId, jobs) {
  const list = Array.isArray(jobs) ? jobs : [jobs];
  const valid = list.filter(Boolean);
  if (!valid.length) return jobs;
  const jobIds = valid.map((j) => j._id).filter(Boolean);
  const rows = await PartnerWalletTransaction.aggregate([
    {
      $match: {
        serviceProvider: new mongoose.Types.ObjectId(String(serviceProviderId)),
        job: { $in: jobIds },
        type: 'SPARE_PARTS_INCENTIVE',
      },
    },
    { $group: { _id: '$job', total: { $sum: '$amount' } } },
  ]);
  const byJob = new Map(rows.map((r) => [String(r._id), Number(r.total || 0)]));
  const mapOne = (j) => {
    const obj = typeof j.toJSON === 'function' ? j.toJSON() : { ...j };
    obj.sparePartsIncentive = Math.round((byJob.get(String(j._id)) || 0) * 100) / 100;
    return obj;
  };
  return Array.isArray(jobs) ? list.map((j) => (j ? mapOne(j) : j)) : (jobs ? mapOne(jobs) : jobs);
}

export async function listJobHistory(serviceProviderId, { status = 'all', type = 'all', search = '', page = 1, limit = 50 } = {}) {
  const query = { serviceProvider: serviceProviderId };

  if (status === 'completed') {
    query.activeStep = 'completed';
  } else if (status === 'cancelled') {
    // Two distinct ways a job ends up cancelled: a revisit the service
    // provider themselves marked unable-to-fix/cancelled ('revisit.repairStatus'),
    // and a customer declining a requested spare part, which cancels the job
    // outright at the top level (activeStep — see booking.service.js's
    // respondToPartRequest).
    query.$or = [{ 'revisit.repairStatus': 'cancelled' }, { activeStep: 'cancelled' }];
  } else if (status === 'in_progress') {
    query.activeStep = { $nin: ['completed', 'idle', 'cancelled'] };
  }

  // `status` doubles as the type filter for older clients that only send one pill.
  // 'b2b2c' = partner-warranty jobs only (paid by NCC, not the customer).
  if (type === 'b2b2c') query.warrantyClaim = { $ne: null };
  const typeFilter = HISTORY_TYPE_FILTERS[type] || HISTORY_TYPE_FILTERS[status];
  if (typeFilter) query.type = { $in: typeFilter };

  const pageNum = Math.max(1, Number(page) || 1);
  const lim = Math.min(100, Math.max(1, Number(limit) || 50));
  const term = String(search || '').trim().toLowerCase();

  const find = () =>
    Job.find(query)
      .populate({
        path: 'serviceRequest',
        populate: [
          { path: 'user', select: 'name phone' },
          { path: 'booking', select: '-businessBilling' },
          { path: 'brand', select: 'name' },
          { path: 'amcSubscription', populate: { path: 'plan', select: 'name' } },
          { path: 'extendedWarrantyOrder' },
        ],
      })
      .sort({ updatedAt: -1, createdAt: -1 });

  if (!term) {
    const [items, total] = await Promise.all([
      find().skip((pageNum - 1) * lim).limit(lim),
      Job.countDocuments(query),
    ]);
    return { items: await attachSparePartsIncentive(serviceProviderId, items), total, page: pageNum, limit: lim };
  }

  // Search spans populated fields (customer, brand, ticket number), so it has to
  // run before paginating — filtering one page afterwards used to drop matches
  // on later pages and report the unfiltered total.
  const all = await find();
  const matches = all.filter((j) => {
    const sr = j.serviceRequest || {};
    const haystack = [
      j.humanId,
      String(j._id),
      sr.humanId,
      sr.brandTicketNo,
      sr.category,
      sr.description,
      sr.model,
      sr.brand?.name,
      sr.booking?.brand,
      sr.booking?.service?.name,
      sr.booking?.fullName,
      sr.user?.name,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(term);
  });

  return {
    items: await attachSparePartsIncentive(serviceProviderId, matches.slice((pageNum - 1) * lim, pageNum * lim)),
    total: matches.length,
    page: pageNum,
    limit: lim,
  };
}

export async function getJob(serviceProviderId, id) {
  const job = await findOwnedJob(serviceProviderId, id);
  return attachSparePartsIncentive(serviceProviderId, job);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Everything the job-details screen needs about the appliance being serviced,
 * in one call: the customer's real appliance record (warranty recomputed live,
 * not the possibly-stale cached field), the add-on services and spare parts
 * actually sold for this category (from the same catalogs booking/super-admin
 * already maintain — not the frontend's old hardcoded five-item lists), and
 * this appliance's real repair history (past completed Jobs on the same
 * OwnedAppliance, or same customer+category when no appliance was linked).
 */
/**
 * What the partner needs to know about the job and the money, from the
 * booking's frozen snapshot (docs/master-catalogue Phase 5): the exact
 * service (type · size · quantity, express), the customer's answers to the
 * offering's questions, the offering's instructions and scope, the partner's
 * fixed payout breakdown, and what to collect on site — the same numbers
 * computeJobBilling will bill. Never the NCC margin.
 */
async function buildJobSummary(job, sr) {
  const booking = sr?.booking || null;
  const c = booking?.commercial || null;
  const offering = booking?.offering
    ? await ServiceOffering.findById(booking.offering).select('customerInstructions included excluded estimatedDurationMins').lean()
    : null;
  const bill = computeJobBilling(job, booking);
  return {
    serviceName: c?.offeringName || booking?.service?.name || sr?.description || null,
    offeringCode: c?.offeringCode || null,
    productType: c?.productType?.name || booking?.productType || null,
    variant: c?.variant?.label || null,
    service: c?.service?.name || null,
    quantity: c?.quantity ?? booking?.quantity ?? 1,
    unitLabel: c?.unitLabel || booking?.service?.unit || null,
    isExpress: Boolean(booking?.isExpress),
    coverage: c?.coverage?.type || null,
    requiredInfo: (booking?.requiredInfo || []).map(({ key, label, value }) => ({ key, label, value })),
    customerInstructions: offering?.customerInstructions || '',
    included: offering?.included || [],
    excluded: offering?.excluded || [],
    estimatedDurationMins: offering?.estimatedDurationMins ?? null,
    customerAmount: {
      bookingTotal: booking?.totalPrice ?? 0,
      alreadyPaid: bill.alreadyPaid,
      toCollect: bill.amountToCollect,
      paymentMode: booking?.paymentMode || 'after',
    },
    partApproval: booking?.partApproval || null,
    payout: withAddOnPayout(job.payout, job.additionalServices),
  };
}

export async function getJobDetailContext(serviceProviderId, jobId) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  const sr = job.serviceRequest;
  const applianceDoc = sr?.appliance || null;
  const categoryValue = sr?.category || applianceDoc?.category || null;

  const [sparePartDocs, appliance, myInventoryDocs] = await Promise.all([
    categoryValue
      ? SparePartCatalog.find({
          isActive: { $ne: false },
          $or: [
            { category: { $regex: new RegExp(`^${escapeRegExp(categoryValue)}$`, 'i') } },
            { compatibleCategories: categoryValue },
          ],
        }).sort({ name: 1 })
      : SparePartCatalog.find({ isActive: { $ne: false } }).sort({ name: 1 }).limit(20),
    applianceDoc ? withWarranty(applianceDoc) : Promise.resolve(null),
    ServiceProviderInventoryItem.find({ serviceProvider: serviceProviderId, qty: { $gt: 0 } }).lean(),
  ]);

  const invByPartId = new Map();
  const invBySku = new Map();
  const invByName = new Map();
  for (const inv of myInventoryDocs) {
    if (inv.part) invByPartId.set(String(inv.part), inv);
    if (inv.sku) invBySku.set(String(inv.sku).toUpperCase(), inv);
    if (inv.name) invByName.set(String(inv.name).toLowerCase(), inv);
  }

  // Extra work the partner can add: Master Catalogue offerings (priced by the
  // same engine as bookings, with their configured payout). `price` is the
  // pre-GST unit price the add-on picker shows; `id` is the offering id the
  // add endpoint takes.
  const addonServices = (await listAddOnOfferings(serviceProviderId, jobId)).map((o) => ({
    id: o.id,
    offeringId: o.id,
    code: o.code,
    name: o.name,
    price: o.customerPrice,
    spPayout: o.spPayout,
    unit: o.unitLabel,
    minQty: o.minQty,
    maxQty: o.maxQty,
  }));

  const spareParts = sparePartDocs.map((p) => {
    const matchedInv =
      invByPartId.get(String(p._id)) ||
      (p.sku ? invBySku.get(String(p.sku).toUpperCase()) : null) ||
      invByName.get(String(p.name || '').toLowerCase()) ||
      null;
    const myStockQty = matchedInv ? Number(matchedInv.qty || 0) : 0;
    return {
      id: p.id,
      part: p.id,
      name: p.name,
      brand: p.brand || null,
      sku: p.sku || p.humanId || '',
      code: p.code || null,
      hsnCode: p.hsnCode || null,
      category: p.category || null,
      price: Math.round(p.retailPrice),
      partnerSupplyPrice: Number(p.partnerSupplyPrice || 0),
      incentivePercent: Number(p.incentivePercent || 0),
      stock: p.stock,
      myStockQty,
      inMyStock: myStockQty > 0,
      status: p.status,
      imageUrl: p.imageUrl,
      unit: p.unit,
      warrantyMonths: p.warrantyMonths || 0,
    };
  });

  // Past completed visits on the same appliance (or same customer + category,
  // when the request wasn't linked to a registered appliance).
  let matchSrIds = [];
  if (applianceDoc) {
    matchSrIds = await ServiceRequest.find({ appliance: applianceDoc._id }).distinct('_id');
  } else if (sr?.user && categoryValue) {
    matchSrIds = await ServiceRequest.find({ user: sr.user._id || sr.user, category: categoryValue }).distinct('_id');
  }

  const pastJobs = matchSrIds.length
    ? await Job.find({ serviceRequest: { $in: matchSrIds }, activeStep: 'completed', _id: { $ne: job._id } })
        .populate({ path: 'serviceRequest', select: 'description' })
        .populate({ path: 'serviceProvider', select: 'name' })
        .sort({ updatedAt: -1 })
        .limit(20)
    : [];

  const history = pastJobs.map((j) => ({
    id: j.id,
    date: j.updatedAt,
    complaint: j.serviceRequest?.description || null,
    serviceProviderName: j.serviceProvider?.name || null,
    notes: j.diagnosis?.notes || null,
    partsReplaced: (j.spareParts || []).filter((p) => p.checked).map((p) => ({ name: p.name, price: p.price })),
    servicesPerformed: (j.additionalServices || []).filter((s) => s.checked).map((s) => s.name),
  }));

  const partOrders = await PartOrder.find({ job: job._id }).sort({ createdAt: 1 });
  const requiredParts = (job.spareParts && job.spareParts.length > 0)
    ? job.spareParts.map((p) => ({
        id: p.id || p._id,
        name: p.name,
        sku: p.sku || null,
        price: p.price,
        checked: p.checked !== false,
      }))
    : partOrders.map((po) => ({
        id: po.id || po._id,
        name: po.partName,
        sku: po.sku || null,
        price: po.price,
        qty: po.qty || 1,
        checked: true,
      }));

  const warrantyClaim = sr?.warrantyClaim ? await WarrantyClaim.findById(sr.warrantyClaim).populate('brand', 'name') : null;

  return {
    jobSummary: await buildJobSummary(job, sr),
    // Partner-warranty job: brand, product, issue, both IDs, "Warranty Service".
    warranty: warrantyJobInfo(warrantyClaim, sr, { forAssignedPartner: true }),
    appliance: appliance
      ? {
          id: appliance.id,
          category: appliance.category,
          brand: appliance.brand,
          model: appliance.model,
          modelNumber: appliance.modelNumber,
          serialNumber: appliance.serialNumber,
          purchaseDate: appliance.purchaseDate,
          warrantyStatus: appliance.warrantyStatus,
          warrantyExpiresOn: appliance.warrantyExpiresOn,
        }
      : null,
    addonServices,
    spareParts,
    requiredParts,
    // Other appliances the customer asked to have serviced on this visit.
    extraWork: extraWorkView(job, sr?.booking?.category || sr?.category),
    partOrders: partOrders.map((po) => ({
      id: po.id || po._id,
      name: po.partName,
      sku: po.sku || null,
      price: po.price,
      qty: po.qty || 1,
      status: po.status,
      customerApprovalStatus: po.customerApprovalStatus,
      orderSource: po.orderSource,
      fulfillmentType: po.fulfillmentType,
    })),
    history,
  };
}

/**
 * Accepting a job creates the Job doc (idle -> assigned). `type` and the
 * AMC/EW linkage are accepted as explicit input for now — there's no real AMC/
 * Extended-Warranty *purchase* flow yet (deliberately deferred in Phase 5), so
 * a job can't fully infer its own type from the ServiceRequest/Booking alone.
 * Real bookings (which Phase 4 does build end-to-end) always resolve to
 * 'NCC Paid Service' automatically; anything else needs an explicit override,
 * which in a fuller implementation would come from the brand/AMC context
 * instead of being service provider (or test) supplied.
 */
export async function acceptJob(serviceProviderId, serviceRequestId, { type, amcSubscriptionId, extendedWarrantyOrderId } = {}) {
  let serviceRequest = await ServiceRequest.findById(serviceRequestId);
  if (!serviceRequest) throw new ApiError(404, 'Service request not found');
  if (['Cancelled', 'Closed', 'Completed', 'Customer Confirmation'].includes(serviceRequest.status)) {
    throw new ApiError(409, 'This service request is no longer available');
  }
  if (serviceRequest.paymentHold) throw new ApiError(409, 'This booking is waiting for the customer to pay the advance');

  await assertJobEligible(serviceProviderId, { category: serviceRequest.category });
  const acceptingProvider = await ServiceProvider.findById(serviceProviderId).populate('city');
  const sourceBooking = serviceRequest.booking ? await Booking.findById(serviceRequest.booking) : null;
  if (searchHasExpired(serviceRequest, sourceBooking)) throw new ApiError(409, 'The 30-minute provider search has expired');
  const areaCity = serviceRequest.zone || sourceBooking?.address?.city;
  if (areaCity && !inWarrantyServiceArea(acceptingProvider, { city: areaCity, state: sourceBooking?.address?.state, pincode: serviceRequest.pincode || sourceBooking?.address?.pincode, latitude: serviceRequest.customerLocation?.latitude ?? sourceBooking?.address?.latitude, longitude: serviceRequest.customerLocation?.longitude ?? sourceBooking?.address?.longitude })) throw new ApiError(403, 'This request is outside your registered service area');
  let claimOpen = false;

  // Open offers — requests nobody is assigned to — are broadcast to every
  // service provider in the city and listed in their feed, but accepting one
  // used to fail with 403 because only an assigned request could be accepted.
  // First to accept claims it; the conditional update keeps two providers
  // from both winning the same job.
  if (!serviceRequest.serviceProvider && serviceRequest.status === 'New') {
    if (serviceRequest.declinedOpenOfferBy?.some((id) => String(id) === String(serviceProviderId))) {
      throw new ApiError(403, 'You already declined this request');
    }
    const offers = await listAvailableJobs(serviceProviderId);
    if (!offers.some((sr) => String(sr.id || sr._id) === String(serviceRequest._id))) {
      throw new ApiError(403, 'This request is outside your service area');
    }
    if (acceptingProvider.onboardingPolicyVersion === 1) {
      claimOpen = true;
      serviceRequest.serviceProvider = serviceProviderId;
    } else {
    const claimed = await ServiceRequest.findOneAndUpdate(
      { _id: serviceRequest._id, serviceProvider: null, status: 'New' },
      { serviceProvider: serviceProviderId, assignedAt: new Date() },
      { new: true },
    );
    if (!claimed) throw new ApiError(409, 'Another service provider has already taken this job');
    await transitionStatus(serviceRequest._id, 'Assigned', { description: 'Claimed from open offers' });
    serviceRequest = await ServiceRequest.findById(serviceRequest._id);
    }
  }

  if (String(serviceRequest.serviceProvider) !== String(serviceProviderId)) throw new ApiError(403, 'This request is not assigned to you');

  const existing = await Job.findOne({ serviceRequest: serviceRequestId });
  if (existing) throw new ApiError(400, 'A job already exists for this service request');

  const booking = serviceRequest.booking ? await Booking.findById(serviceRequest.booking) : null;
  if (booking?.status === 'Cancelled') throw new ApiError(409, 'This booking has been cancelled');

  // Auto-infer AMC/EW references and job type from serviceRequest if not explicitly passed
  const resolvedAmcSubId = amcSubscriptionId || serviceRequest.amcSubscription;
  const resolvedEwOrderId = extendedWarrantyOrderId || serviceRequest.extendedWarrantyOrder;

  let inferredJobType = 'Brand Warranty';
  if (resolvedEwOrderId) inferredJobType = 'NCC Extended Warranty';
  else if (resolvedAmcSubId) inferredJobType = 'AMC Visit';
  else if (serviceRequest.warranty === 'In Warranty') inferredJobType = 'Brand Warranty';
  else if (booking && booking.totalPrice > 0) inferredJobType = 'NCC Paid Service';
  else if (booking) inferredJobType = 'NCC Paid Service';

  // A partner-warranty (B2B2C) job is always a Brand Warranty job — free to
  // the customer, paid by NCC — whatever type the app sends: the partner app
  // used to send 'NCC Paid Service' for these offers, which billed the customer.
  const jobType = serviceRequest.warrantyClaim ? 'Brand Warranty' : type || inferredJobType;
  const isD2C = jobType === 'NCC Paid Service';
  const price = booking ? booking.totalPrice : 0;

  // Frozen now: later catalogue price or payout changes never reach this job.
  const payout = await initialJobPayout({ ...serviceRequest.toObject(), amcSubscription: resolvedAmcSubId, extendedWarrantyOrder: resolvedEwOrderId }, booking);

  const jobData = {
    serviceRequest: serviceRequest._id,
    serviceProvider: serviceProviderId,
    warrantyClaim: serviceRequest.warrantyClaim || null,
    type: jobType,
    isD2C,
    isPartner: !isD2C,
    isNccEw: jobType === 'NCC Extended Warranty',
    price,
    payout,
    estEarnings: payout.total,
    activeStep: 'assigned',
  };

  if (jobType === 'AMC Visit' && resolvedAmcSubId) {
    const subscription = await AMCSubscription.findById(resolvedAmcSubId).populate('plan');
    if (!subscription) throw new ApiError(404, 'AMC subscription not found');
    // Security: subscriptionId is caller-supplied — without this check a service provider
    // could link (and later drain a visit from) any OTHER customer's subscription.
    if (String(subscription.user) !== String(serviceRequest.user)) {
      throw new ApiError(403, 'That AMC subscription does not belong to this service request\'s customer');
    }
    jobData.amc = {
      planName: subscription.planSnapshot?.name || (subscription.plan ? subscription.plan.name : undefined),
      amcSubscription: subscription._id,
      visitsTotal: subscription.visitsTotal,
      visitsRemaining: subscription.visitsRemaining,
      visitNumber: subscription.visitNumber,
      planExpiry: subscription.expiryDate,
      planType: subscription.planSnapshot?.tier || (subscription.plan ? subscription.plan.tier : undefined),
      inspectionDue: Boolean(subscription.inspection?.required && subscription.inspection.status === 'Due'),
    };
  }

  if (jobType === 'NCC Extended Warranty' && resolvedEwOrderId) {
    const ewOrder = await ExtendedWarrantyOrder.findById(resolvedEwOrderId);
    if (!ewOrder) throw new ApiError(404, 'Extended warranty order not found');
    // Security: same reasoning as the AMC subscription check above.
    if (String(ewOrder.user) !== String(serviceRequest.user)) {
      throw new ApiError(403, 'That extended warranty order does not belong to this service request\'s customer');
    }
    const ewPlan = !ewOrder.planName && mongoose.isValidObjectId(ewOrder.tierId)
      ? await ExtendedWarrantyPlan.findById(ewOrder.tierId).select('name').lean() : null;
    jobData.ew = {
      planName: ewOrder.planName || ewPlan?.name || (!mongoose.isValidObjectId(ewOrder.tierId) ? ewOrder.tierId : null),
      extendedWarrantyOrder: ewOrder._id,
      validTill: ewOrder.validTill,
      claimsRemaining: ewOrder.claimsRemaining,
      claimsTotal: ewOrder.claimsTotal,
    };
  }

  let job;
  if (acceptingProvider.onboardingPolicyVersion === 1) {
    job = await runInTransaction(async session => {
      const p = await ServiceProvider.findById(serviceProviderId).session(session);
      await assertJobEligible(p, { category: serviceRequest.category, session });
      if (areaCity && !inWarrantyServiceArea(p, { city: areaCity, state: sourceBooking?.address?.state, pincode: serviceRequest.pincode || sourceBooking?.address?.pincode, latitude: serviceRequest.customerLocation?.latitude ?? sourceBooking?.address?.latitude, longitude: serviceRequest.customerLocation?.longitude ?? sourceBooking?.address?.longitude })) throw new ApiError(403, 'This request is outside your registered service area');
      await ServiceProvider.updateOne({ _id: p._id }, { $inc: { activeJobsCount: 1, eligibilityRevision: 1 } }, { session });
      let sr = await ServiceRequest.findById(serviceRequestId).session(session);
      if (searchHasExpired(sr, sourceBooking)) throw new ApiError(409, 'The 30-minute provider search has expired');
      if (claimOpen) {
        if (sr.serviceProvider || sr.status !== 'New') throw new ApiError(409, 'Another provider has already taken this job');
        sr.serviceProvider = p._id; await sr.save({ session });
        sr = await transitionStatus(sr._id, 'Assigned', { description: 'Claimed from open offers', session });
      }
      if (String(sr.serviceProvider) !== String(p._id) || sr.status !== 'Assigned') throw new ApiError(409, 'This request is no longer available');
      sr.isAccepted = true; sr.acceptedAt = new Date(); await sr.save({ session });
      serviceRequest = await transitionStatus(sr._id, 'Engineer Accepted', { description: 'Provider accepted the job', session });
      if (booking) {
        const updated = await Booking.updateOne({ _id: booking._id, status: { $nin: ['Cancelled', 'Completed'] } }, { $set: { isAccepted: true, searchExpiresAt: null, status: 'Ongoing', serviceProvider: p._id, ...(booking.isInstant ? { instantStatus: 'EN_ROUTE' } : {}) } }, { session });
        if (!updated.matchedCount) throw new ApiError(409, 'This booking is no longer available');
      }
      const [created] = await Job.create([jobData], { session });
      return created;
    }, { required: true });
    if (job.warrantyClaim) await (await import('../partner-warranty/claimDispatch.js')).syncJobStage(serviceRequest._id);
  } else {
    job = await Job.create(jobData);
  await ServiceProvider.findByIdAndUpdate(serviceProviderId, { $inc: { activeJobsCount: 1 } });

  // A service provider can only be assigned (and therefore accept) once the SR itself
  // is 'Assigned' — booking.service.js's auto-assign flow already puts it there
  // for D2C jobs; non-D2C fixtures must do the same before calling acceptJob.

  serviceRequest.isAccepted = true;
  serviceRequest.acceptedAt = new Date();
  await serviceRequest.save();
  await transitionStatus(serviceRequest._id, 'Engineer Accepted', { description: 'Service partner accepted the job' });


  if (booking) {
    booking.isAccepted = true;
    booking.searchExpiresAt = null; // found someone — stop the search clock
    booking.status = 'Ongoing';
    booking.serviceProvider = serviceProviderId;
    if (booking.isInstant) booking.instantStatus = 'EN_ROUTE';
    await booking.save();
  }

  }

  // Real-time broadcast to the customer that their service provider is accepted & booked!
  try {
    const io = getIO();
    const provider = await ServiceProvider.findById(serviceProviderId);
    const acceptPayload = {
      bookingId: booking?.id || String(serviceRequest.booking),
      serviceRequestId: serviceRequest.id,
      status: 'Engineer Accepted',
      isAccepted: true,
      serviceProvider: {
        id: provider?._id || serviceProviderId,
        name: provider?.name || 'ServiceProvider',
        phone: provider?.phone || '',
        rating: provider?.rating || 4.8,
        specs: provider?.specs || [],
      },
    };
    if (serviceRequest.user) {
      io.to(`user:${serviceRequest.user}`).emit('booking:accepted', acceptPayload);
      io.to(`user:${serviceRequest.user}`).emit('instant:status_update', acceptPayload);
      io.to(`user:${serviceRequest.user}`).emit('service_request:updated', acceptPayload);
    }
    // Broadcast to all service providers that this job was claimed and is no longer available in open offers
    io.to('instant:serviceProviders').emit('job:claimed', acceptPayload);
    io.to('serviceProviders').emit('job:claimed', acceptPayload);
    io.to('instant:serviceProviders').emit('instant:status_update', acceptPayload);
    const jobCity = (serviceRequest.zone || booking?.address?.city || '').toLowerCase().trim();
    if (jobCity) {
      io.to(`city:${jobCity}`).emit('job:claimed', acceptPayload);
      io.to(`city:${jobCity}`).emit('instant:status_update', acceptPayload);
    }
  } catch {
    // Socket emit optional
  }

  // Customer<->service provider chat only makes sense once both sides of a real,
  // verified pairing exist — this is that moment (see chat.routes.js's doc
  // comment for why there's no client-facing "create conversation" endpoint).
  await getOrCreateConversation({ serviceRequest: serviceRequest._id, customer: serviceRequest.user, serviceProvider: serviceProviderId });

  await syncJobTracking(job);

  return job;
}

export const startTravel = (serviceProviderId, jobId) => simpleTransition(serviceProviderId, jobId, 'ontheway', 'Visit Scheduled');
export const arrive = (serviceProviderId, jobId) => simpleTransition(serviceProviderId, jobId, 'inspection', 'Engineer Reached');
export async function confirmRepairComplete(serviceProviderId, jobId, report = {}) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  if (job.warrantyClaim && await PartOrder.exists({job:job._id,status:{$nin:['Installed','Rejected']}})) throw new ApiError(409,'Install all requested parts before completing the repair');
  ensureTransition(job, job.activeStep.startsWith('revisit_') ? 'revisit_complete' : 'repaircomplete');
  if (report.photos?.length) for (const url of report.photos) if (!isOwnUploadUrl(url)) throw new ApiError(400, 'Completion photos must come from uploads');
  const provider = await ServiceProvider.findById(serviceProviderId).select('user').lean();
  job.completion = { ...report, uploadedBy: provider?.user || null, at: new Date() };
  await job.save();
  return simpleTransition(serviceProviderId, jobId, 'repaircomplete', 'Repair Completed');
}

/** Diagnosis is content submitted *during* the inspection step (Screens 5/6 in
 * the frontend), not itself a Job.activeStep transition — arrive() already
 * moved to 'inspection'; submitSpareParts() is what advances past it. It does
 * drive the ServiceRequest forward though ('Engineer Reached' -> 'Diagnosis Done'). */
export async function submitDiagnosis(serviceProviderId, jobId, diagnosisData = {}) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  if (job.activeStep !== 'inspection') {
    throw new ApiError(400, `Diagnosis can only be submitted during inspection (current step: "${job.activeStep}")`);
  }

  // Deep-merge diagnosis data so we don't clobber existing photos when updating notes or vice versa
  job.diagnosis = {
    checklistActions: diagnosisData.checklistActions ?? job.diagnosis?.checklistActions ?? {},
    notes: diagnosisData.notes ?? job.diagnosis?.notes ?? '',
    photos: {
      product: diagnosisData.photos?.product ?? job.diagnosis?.photos?.product ?? '',
      serial: diagnosisData.photos?.serial ?? job.diagnosis?.photos?.serial ?? '',
      issue: diagnosisData.photos?.issue ?? job.diagnosis?.photos?.issue ?? '',
    },
    warrantyCheck: diagnosisData.warrantyCheck ?? job.diagnosis?.warrantyCheck ?? null,
  };
  await job.save();

  // Technician inspection photos live in job.diagnosis.photos (dedicated gallery
  // in Super Admin). Do not copy them into serviceRequest.attachments so they
  // don't appear under "Customer Uploaded Photos".
  const serviceRequest = await ServiceRequest.findById(job.serviceRequest);

  // Only the first submission moves the request on. Saving again — a service provider
  // editing their notes, or the inspection step submitting diagnosis before the
  // parts list — used to attempt an illegal 'Diagnosis Done' -> 'Diagnosis Done'
  // transition and fail the whole call with a 400.
  if (SERVICE_REQUEST_TRANSITIONS[serviceRequest?.status]?.includes('Diagnosis Done')) {
    await transitionStatus(job.serviceRequest, 'Diagnosis Done', { description: 'Service partner submitted diagnosis' });
  }

  // Emit real-time progress to customer and booking room
  try {
    const io = getIO();
    if (io && serviceRequest) {
      const diagPayload = {
        bookingId: serviceRequest.booking ? String(serviceRequest.booking) : null,
        serviceRequestId: String(serviceRequest._id || serviceRequest.id),
        status: 'Diagnosis Done',
        activeStep: 'inspection',
        instantStatus: 'INSPECTION',
      };
      if (serviceRequest.user) {
        io.to(`user:${serviceRequest.user}`).emit('booking:updated', diagPayload);
        io.to(`user:${serviceRequest.user}`).emit('service_request:updated', diagPayload);
      }
      if (serviceRequest.booking) {
        io.to(`booking:${serviceRequest.booking}`).emit('booking:updated', diagPayload);
      }
    }
  } catch (_sockErr) {
    // Non-critical socket emission failure
  }

  await syncJobTracking(job);

  return job;
}

// ─── Catalogue add-ons: extra work done on site ──────────────────────────
// Picked from the Master Catalogue and priced by the same engine as bookings,
// so the customer pays a configured price and the partner earns the
// offering's configured payout (assumption A6). Allowed until billing.

const ADD_ON_CLOSED_STEPS = new Set([
  'billing', 'revisit_billing', 'revisit_payment', 'awaitingpayment', 'completed', 'cancelled',
]);

async function addOnContext(job) {
  const serviceRequest = await ServiceRequest.findById(job.serviceRequest).populate('booking');
  return {
    categoryKey: serviceRequest?.booking?.category || serviceRequest?.category,
    city: serviceRequest?.booking?.address?.city || serviceRequest?.zone || null,
  };
}

/**
 * Offerings a partner can add on site, in the job's category (or another one
 * via `category`). Only offerings that need no further choice — a
 * size-specific offering, or one whose type/service has no sizes — so the
 * partner picks one row and a quantity.
 */
export async function listAddOnOfferings(serviceProviderId, jobId, { category } = {}) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  const context = await addOnContext(job);
  const categoryDoc = await Category.findOne({ key: category || context.categoryKey });
  if (!categoryDoc) return [];
  const provider = await ServiceProvider.findById(serviceProviderId);
  if (provider.onboardingPolicyVersion === 1 && !(await eligibilityFor(provider, { category: categoryDoc.key })).eligible) return [];

  const bookable = await loadBookableOfferings({ category: categoryDoc._id }, { city: context.city });
  const parentIds = bookable.filter((b) => !b.offering.variant).map((b) => b.offering.productType?._id || b.offering.service._id);
  const withVariants = new Set(
    (await Variant.find({ isActive: true, $or: [{ productType: { $in: parentIds } }, { service: { $in: parentIds } }] }).lean())
      .map((v) => String(v.productType || v.service)),
  );

  return bookable
    .filter(({ offering }) => offering.variant || !withVariants.has(String(offering.productType?._id || offering.service._id)))
    .map(({ offering, rate }) => ({
      id: String(offering._id),
      code: offering.code,
      name: offering.name,
      unitLabel: offering.unitLabel,
      minQty: offering.minQty,
      maxQty: offering.maxQty,
      customerPrice: toRupees(rate.customerPrice),
      spPayout: toRupees(rate.spPayout),
    }));
}

export async function addJobAddOn(serviceProviderId, jobId, { offeringId, quantity = 1 }) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  if (ADD_ON_CLOSED_STEPS.has(job.activeStep)) {
    throw new ApiError(400, 'Extra work can only be added before billing');
  }
  const context = await addOnContext(job);
  const quote = await buildQuote({ lines: [{ offeringId, quantity }], location: { city: context.city } }, { coverageType: null });
  const [line] = quote.lines;
  const provider = await ServiceProvider.findById(serviceProviderId);
  const offering = await ServiceOffering.findById(offeringId).populate('category', 'key name');
  if (provider.onboardingPolicyVersion === 1) {
    await assertJobEligible(provider, { category: offering.category.key });
  }

  job.additionalServices.push({
    categoryKey: offering?.category?.key || null,
    categoryName: offering?.category?.name || null,
    offeringId,
    code: line.offering.code,
    name: line.offering.name,
    quantity: line.quantity,
    unitPrice: toRupees(line.unitPrice),
    sacCode: (await ServiceOffering.findById(offeringId).select('tax').lean())?.tax?.sacCode || null,
    gstPercent: line.gstPercent,
    taxableAmount: toRupees(line.taxableAmount),
    gstAmount: toRupees(line.gstAmount),
    finalAmount: toRupees(line.finalAmount),
    price: toRupees(line.finalAmount),
    spPayout: toRupees(line.spPayoutTotal),
    checked: true,
  });
  job.payout = withAddOnPayout(job.payout, job.additionalServices);
  job.estEarnings = job.payout.total;
  await job.save();
  return job;
}

export async function removeJobAddOn(serviceProviderId, jobId, addOnId) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  if (ADD_ON_CLOSED_STEPS.has(job.activeStep)) {
    throw new ApiError(400, 'Extra work can only be changed before billing');
  }
  const before = job.additionalServices.length;
  job.additionalServices = job.additionalServices.filter((a) => String(a._id) !== String(addOnId));
  if (job.additionalServices.length === before) throw new ApiError(404, 'Add-on not found on this job');
  job.payout = withAddOnPayout(job.payout, job.additionalServices);
  job.estEarnings = job.payout.total;
  await job.save();
  return job;
}

// ─── Extra appliances on the same visit ──────────────────────────────────
// The customer asks the partner, already on site, to service another
// appliance too. The partner adds that appliance's service from the catalogue
// (addJobAddOn with another category) and, if it needs a spare part, asks the
// customer to approve the part's price first (requestExtraPart). The customer
// answers in their app (booking.service respondToExtraPart). Approved parts and
// the extra services join the one final bill, paid by cash or online.

// Steps where the partner is at the customer's door and the bill is still open.
const EXTRA_WORK_STEPS = new Set(['inspection', 'spareapproval', 'repaircomplete', 'revisit_arrived', 'revisit_complete']);

function assertExtraWorkOpen(job) {
  if (!EXTRA_WORK_STEPS.has(job.activeStep)) {
    throw new ApiError(409, 'Extra appliances can be added only while you are at the customer and before the bill is made');
  }
}

/** Appliance types the partner can add to this visit (every active category but the booked one). */
export async function listExtraApplianceTypes(serviceProviderId, jobId) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  const { categoryKey } = await addOnContext(job);
  const categories = await Category.find({ isActive: true }).select('key name').sort({ name: 1 }).lean();
  return categories.filter((c) => c.key !== categoryKey).map((c) => ({ key: c.key, name: c.name }));
}

/** The spare parts catalogue for one appliance type, retail price before GST. */
export async function listExtraPartCatalog(serviceProviderId, jobId, { category } = {}) {
  await findOwnedJob(serviceProviderId, jobId);
  if (!category) return [];
  const parts = await SparePartCatalog.find({
    isActive: { $ne: false },
    $or: [{ category: { $regex: new RegExp(`^${escapeRegExp(category)}$`, 'i') } }, { compatibleCategories: category }],
  }).sort({ name: 1 }).limit(200);
  return parts.map((p) => ({ id: p.id, name: p.name, code: p.code || null, price: Math.round(p.retailPrice), stock: p.stock }));
}

async function notifyCustomerOfJob(job, event, payload) {
  try {
    const sr = await ServiceRequest.findById(job.serviceRequest?._id || job.serviceRequest).select('user booking');
    const io = getIO();
    if (!io || !sr) return sr;
    const body = { bookingId: sr.booking ? String(sr.booking) : null, serviceRequestId: String(sr._id), ...payload };
    if (sr.user) io.to(`user:${sr.user}`).emit(event, body);
    if (sr.booking) io.to(`booking:${sr.booking}`).emit(event, body);
    return sr;
  } catch {
    return null;
  }
}

export async function requestExtraPart(serviceProviderId, jobId, { categoryKey, partCatalogId, name, unitPrice, quantity = 1 }) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  assertExtraWorkOpen(job);
  const { categoryKey: mainKey } = await addOnContext(job);
  if (categoryKey === mainKey) {
    throw new ApiError(400, 'Parts for the booked appliance go through the normal spare-parts step');
  }
  const category = await Category.findOne({ key: categoryKey }).select('key name').lean();
  if (!category) throw new ApiError(400, 'Unknown appliance type');
  if (!job.additionalServices.some((a) => a.checked !== false && a.categoryKey === categoryKey)) {
    throw new ApiError(409, `Add the ${category.name} service first, then its spare parts`);
  }

  // A catalogue part is priced by the catalogue, never by the app.
  let part = { name: String(name || '').trim(), unitPrice: Number(unitPrice), sku: undefined, partCatalogId: undefined };
  if (partCatalogId) {
    const doc = await SparePartCatalog.findById(partCatalogId);
    if (!doc || doc.isActive === false) throw new ApiError(404, 'Spare part not found');
    part = { name: doc.name, unitPrice: Math.round(doc.retailPrice), sku: doc.code || undefined, partCatalogId: doc._id };
  }
  if (!part.name) throw new ApiError(400, 'Enter the spare part name');
  if (!(part.unitPrice > 0)) throw new ApiError(400, 'Enter the spare part price');
  const qty = Math.max(1, Math.min(20, Math.floor(Number(quantity) || 1)));
  const charges = computeCharges({ partsCost: part.unitPrice * qty });

  job.extraParts.push({
    categoryKey: category.key,
    categoryName: category.name,
    ...part,
    quantity: qty,
    gstPercent: charges.gstPercent,
    gstAmount: charges.gstAmount,
    totalAmount: charges.total,
    status: 'Pending',
    requestedAt: new Date(),
  });
  await job.save();
  const added = job.extraParts[job.extraParts.length - 1];

  const sr = await notifyCustomerOfJob(job, 'booking:updated', { extraPartPending: true });
  if (sr?.user) {
    await emitNotification('job.extra_part_approval', {
      user: sr.user,
      appliance: category.name,
      partName: qty > 1 ? `${part.name} x ${qty}` : part.name,
      amount: charges.total,
      bookingId: sr.booking ? String(sr.booking) : null,
    }).catch(() => {});
  }
  return { job, part: added };
}

/** The extra appliances on this job, for the partner's screen to refresh while a part awaits the customer. */
export async function getExtraWork(serviceProviderId, jobId) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  const { categoryKey } = await addOnContext(job);
  return { ...extraWorkView(job, categoryKey), open: EXTRA_WORK_STEPS.has(job.activeStep) };
}

export async function removeExtraPart(serviceProviderId, jobId, partId) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  assertExtraWorkOpen(job);
  const part = job.extraParts.id(partId);
  if (!part) throw new ApiError(404, 'Spare part not found on this job');
  part.deleteOne();
  await job.save();
  await notifyCustomerOfJob(job, 'booking:updated', { extraPartRemoved: true });
  return job;
}

function assertNoPendingExtraParts(job) {
  const pending = (job.extraParts || []).filter((p) => p.status === 'Pending');
  if (pending.length) {
    throw new ApiError(409, `Waiting for the customer to approve ${pending.map((p) => p.name).join(', ')}. Ask them to answer in their app, or remove the part.`);
  }
}

/**
 * Selecting spare parts both submits the parts list and advances
 * inspection -> spareapproval. For warranty-covered jobs (anything but D2C
 * 'NCC Paid Service'), parts are free to the customer ("Covered" in the
 * frontend's AMC/BrandWarranty/ExtendedWarranty overview screens) — the
 * service provider gets reimbursed instead via an auto-created FOC Claim per part,
 * matching ServiceProviderContext.jsx's placePartsOrder behavior.
 */
export async function submitSpareParts(serviceProviderId, jobId, { parts = [], customerSuppliedPart = false, customerSuppliedPartNote = '' }) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  ensureTransition(job, 'spareapproval');

  const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

  if (customerSuppliedPart) {
    job.customerSuppliedPart = true;
    job.customerSuppliedPartNote = customerSuppliedPartNote || 'Customer-supplied part — no NCC part warranty';
    job.spareParts = parts.map((p) => ({ ...p, checked: false }));
  } else {
    job.customerSuppliedPart = false;
    job.customerSuppliedPartNote = '';
    const enriched = [];
    for (const p of parts) {
      if (!p.checked) {
        enriched.push(p);
        continue;
      }
      // Match partner's own NCC-issued stock item by part ObjectId, SKU, or name
      // (so manufacturer `code` vs internal `sku` can never silently miss deduction).
      const matchClauses = [];
      if (p.part) matchClauses.push({ part: p.part });
      if (p.sku) matchClauses.push({ sku: String(p.sku).toUpperCase() });
      if (p.name) matchClauses.push({ name: p.name });
      const invItem = matchClauses.length
        ? await ServiceProviderInventoryItem.findOne({
            serviceProvider: serviceProviderId,
            $or: matchClauses,
          })
        : null;
      const catalogPart =
        !invItem && (p.sku || p.part)
          ? await SparePartCatalog.findOne(p.part ? { _id: p.part } : { sku: String(p.sku).toUpperCase() }).lean()
          : null;

      const supplyPrice = round2(invItem?.supplyPrice ?? catalogPart?.partnerSupplyPrice ?? 0);
      const gstPercent = Number(invItem?.gstPercent ?? catalogPart?.gstPercent ?? 18);
      const incentivePercent = Number(invItem?.incentivePercent ?? catalogPart?.incentivePercent ?? 0);
      const customerPriceExGst = round2(
        invItem?.customerPrice ||
        catalogPart?.customerPrice ||
        p.price ||
        0,
      );
      const incentiveAmount = job.isD2C ? round2((customerPriceExGst * incentivePercent) / 100) : 0;

      let stockDeducted = Boolean(p.stockDeducted);
      if (invItem && invItem.qty > 0 && !stockDeducted) {
        const deducted = await ServiceProviderInventoryItem.findOneAndUpdate(
          { _id: invItem._id, qty: { $gte: 1 } },
          { $inc: { qty: -1 } },
          { new: true },
        );
        if (deducted) {
          stockDeducted = true;
          const spDoc = await ServiceProvider.findById(serviceProviderId).select('user').lean();
          await PartnerStockLedger.create({
            serviceProvider: serviceProviderId,
            part: invItem.part || catalogPart?._id || null,
            sku: invItem.sku || p.sku || '',
            partName: p.name,
            type: 'JOB_CONSUMED',
            qtyChange: -1,
            qtyAfter: deducted.qty,
            unitSupplyPrice: supplyPrice,
            valueChange: -supplyPrice,
            referenceType: 'job',
            referenceId: job.humanId || String(job._id),
            note: `Consumed on job ${job.humanId || job._id}`,
            actor: spDoc?.user || null,
          });
        }
      }

      enriched.push({
        ...p,
        part: invItem?.part || catalogPart?._id || p.part || null,
        sku: invItem?.sku || catalogPart?.sku || p.sku || '',
        supplyPrice,
        customerPriceExGst,
        gstPercent,
        incentivePercent,
        incentiveAmount,
        stockDeducted,
        incentiveCredited: Boolean(p.incentiveCredited),
      });
    }
    job.spareParts = enriched;
  }

  const checkedParts = (job.spareParts || []).filter((p) => p.checked);
  if (job.serviceRequest?.warrantyClaim && checkedParts.length) return (await (await import('../brand-crm/ticketParts.service.js')).requestWarrantyParts(serviceProviderId, jobId, { parts: checkedParts })).job;

  if (!job.isD2C) {
    // A Brand Warranty parts claim is billed to the manufacturer, and the brand
    // panel finds its claims by brand name — so it has to carry the real name.
    // It used to be the literal "Brand Warranty Claim", which matched no brand.
    const sr = job.serviceRequest;
    const brandDoc = sr?.brand ? await Brand.findById(sr.brand._id || sr.brand).select('name').lean() : null;
    const warrantyBrandName = brandDoc?.name || sr?.appliance?.brand || sr?.booking?.brand || 'Brand Warranty Claim';
    const claimBrandByType = {
      'AMC Visit': 'NCC Warehouse Order',
      'NCC Extended Warranty': 'NCC EW Claim',
      'Brand Warranty': warrantyBrandName,
    };
    const claimTypeByType = {
      'AMC Visit': 'Warehouse Order',
      'NCC Extended Warranty': 'Extended Warranty',
      'Brand Warranty': 'Brand',
    };

    const existingClaims = await Claim.find({
      raisedByModel: 'ServiceProvider',
      raisedBy: serviceProviderId,
      serviceRequest: job.serviceRequest._id || job.serviceRequest,
    });
    const existingItemNames = new Set(existingClaims.map((c) => c.item));

    await Promise.all(
      checkedParts
        .filter((part) => !existingItemNames.has(part.name))
        .map((part) =>
          raiseServiceProviderClaim(serviceProviderId, {
            serviceRequest: job.serviceRequest,
            brand: claimBrandByType[job.type] || 'D2C Claim',
            claimType: claimTypeByType[job.type] || 'D2C',
            item: part.name,
            amount: part.price,
            reason: 'Spare part used during a warranty/AMC-covered job',
          }),
        ),
    );
  }

  job.activeStep = 'spareapproval';
  await job.save();

  // Notify customer AND set booking.partApproval so the Customer BookingDetails
  // Approve/Decline modal pops up immediately for D2C spare parts.
  if (job.isD2C && checkedParts.length > 0) {
    const partsSub = checkedParts.reduce((s, p) => s + Number(p.price || 0), 0);
    const partsTotalWithGst = round2(partsSub * 1.18);
    const srDoc = await ServiceRequest.findById(job.serviceRequest._id || job.serviceRequest).select('booking user category');
    if (srDoc?.booking) {
      await Booking.findByIdAndUpdate(srDoc.booking, {
        $set: {
          partApproval: {
            status: 'Pending',
            partNames: checkedParts.map((p) => p.name),
            amount: partsTotalWithGst,
            requestedAt: new Date(),
          },
        },
      });
    }
    const srForNotify = await notifyCustomerOfJob(job, 'booking:updated', { sparePartPending: true });
    if (srForNotify?.user) {
      await emitNotification('job.extra_part_approval', {
        user: srForNotify.user,
        appliance: srDoc?.category || 'appliance',
        partName: checkedParts.map((p) => p.name).join(', '),
        amount: partsTotalWithGst,
        bookingId: srForNotify.booking || srDoc?.booking || undefined,
      });
    }
  }

  if (checkedParts.length > 0) {
    // Modeled as an immediate pass-through — this Phase 6 build doesn't track a
    // real "waiting for parts to arrive" delay window, just the fact that parts
    // were needed and are now in hand.
    const sr = await ServiceRequest.findById(job.serviceRequest._id || job.serviceRequest);
    if (sr && sr.status !== 'Spare Received') {
      if (SERVICE_REQUEST_TRANSITIONS[sr.status]?.includes('Spare Required')) {
        await transitionStatus(job.serviceRequest, 'Spare Required', { description: 'Spare parts required for repair' });
      }
      const srAfterReq = await ServiceRequest.findById(job.serviceRequest._id || job.serviceRequest);
      if (SERVICE_REQUEST_TRANSITIONS[srAfterReq?.status]?.includes('Spare Ordered')) {
        await transitionStatus(job.serviceRequest, 'Spare Ordered', { description: 'Spare parts ordered' });
      }
      const srAfterOrd = await ServiceRequest.findById(job.serviceRequest._id || job.serviceRequest);
      if (SERVICE_REQUEST_TRANSITIONS[srAfterOrd?.status]?.includes('Spare Received')) {
        await transitionStatus(job.serviceRequest, 'Spare Received', { description: 'Spare parts received' });
      }
    }
  }

  await syncJobTracking(job, 'spareapproval');

  return job;
}

/**
 * Service Provider marks that a spare part is required for the job.
 * Creates a PartOrder for Super Admin approval/dispatch, transitions the service request
 * to 'Spare Required' / 'Spare Ordered', and parks the job at 'completed_pending' until
 * the part is delivered and the revisit is scheduled by Super Admin.
 */
export async function requestSparePart(
  serviceProviderId,
  jobId,
  {
    partName,
    sku,
    price,
    qty = 1,
    orderSource = 'NCC Warehouse',
    fulfillmentType = orderSource === 'NCC Warehouse' ? 'in_stock' : 'procurement',
    parts = [],
    notes = '',
  } = {},
) {
  const job = await findOwnedJob(serviceProviderId, jobId);

  if (job.serviceRequest?.warrantyClaim) return (await import('../brand-crm/ticketParts.service.js')).requestWarrantyParts(serviceProviderId, jobId, { partName, sku, price, qty, orderSource, fulfillmentType, parts, notes });

  const items = parts.length > 0
    ? parts
    : [{ name: partName || 'Spare Part', sku, price: Number(price) || 0, qty: Number(qty) || 1 }];

  const r2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
  const enrichedItems = await Promise.all(
    items.map(async (item) => {
      const itemName = item.name || partName || 'Spare Part';
      const itemSku = item.sku || sku || undefined;
      const itemQty = Number(item.qty || qty || 1);
      const itemPartId = item.part || item.partId || item.id || null;
      let catalogPart = null;
      if (itemPartId && mongoose.isValidObjectId(itemPartId)) {
        catalogPart = await SparePartCatalog.findById(itemPartId).lean();
      }
      if (!catalogPart && itemSku) {
        catalogPart = await SparePartCatalog.findOne({ sku: String(itemSku).toUpperCase() }).lean();
      }
      if (!catalogPart && itemName) {
        catalogPart = await SparePartCatalog.findOne({ name: itemName }).lean();
      }
      const exGstUnit = r2(
        catalogPart
          ? (catalogPart.customerPriceExGst || catalogPart.retailPrice || item.price || price || 0)
          : (item.price != null ? item.price : price || 0),
      );
      const gstPercent = Number(catalogPart?.gstPercent ?? 18);
      const customerTotalUnit = r2(exGstUnit * (1 + gstPercent / 100));
      const supplyPrice = r2(catalogPart?.partnerSupplyPrice ?? 0);
      const incentivePercent = Number(catalogPart?.incentivePercent ?? 10);
      const incentiveAmount = job.isD2C ? r2((exGstUnit * incentivePercent) / 100) : 0;
      return {
        part: catalogPart?._id || null,
        name: catalogPart?.name || itemName,
        sku: catalogPart?.sku || itemSku || undefined,
        qty: itemQty,
        price: exGstUnit,
        customerPriceExGst: exGstUnit,
        gstPercent,
        customerTotal: customerTotalUnit,
        partnerSupplyPrice: supplyPrice,
        incentivePercent,
        incentiveAmount,
      };
    }),
  );

  job.spareParts = enrichedItems.map((ei) => ({
    part: ei.part,
    name: ei.name,
    sku: ei.sku,
    price: ei.price,
    customerPriceExGst: ei.customerPriceExGst,
    gstPercent: ei.gstPercent,
    customerTotal: ei.customerTotal,
    partnerSupplyPrice: ei.partnerSupplyPrice,
    incentivePercent: ei.incentivePercent,
    incentiveAmount: ei.incentiveAmount,
    checked: true,
    source: ei.part ? 'catalog' : 'manual',
  }));

  job.activeStep = 'completed_pending';

  // Create PartOrder records for super admin queue
  const createdOrders = await Promise.all(
    enrichedItems.map((ei) =>
      PartOrder.create({
        serviceProvider: serviceProviderId,
        job: job._id,
        partName: ei.name,
        sku: ei.sku,
        qty: ei.qty,
        price: ei.price,
        orderSource: orderSource || 'NCC Warehouse',
        fulfillmentType,
        status: 'Pending',
      }),
    ),
  );

  const primaryPartOrder = createdOrders[0];
  job.revisit = {
    status: 'Pending Approval',
    partOrderId: primaryPartOrder?._id,
    notes: notes || 'Spare part requested by serviceProvider',
  };
  await job.save();

  // Progress service request status and timeline
  const sr = await ServiceRequest.findById(job.serviceRequest);
  if (sr) {
    if (SERVICE_REQUEST_TRANSITIONS[sr.status]?.includes('Diagnosis Done')) {
      await transitionStatus(job.serviceRequest, 'Diagnosis Done', { description: 'Service Provider completed diagnosis' });
    }
    const currentSr = await ServiceRequest.findById(job.serviceRequest);
    if (SERVICE_REQUEST_TRANSITIONS[currentSr.status]?.includes('Spare Required')) {
      await transitionStatus(job.serviceRequest, 'Spare Required', {
        description: `Spare part required: ${enrichedItems.map((i) => i.name).join(', ')}`,
      });
    }
    const updatedSr = await ServiceRequest.findById(job.serviceRequest);
    if (SERVICE_REQUEST_TRANSITIONS[updatedSr.status]?.includes('Spare Ordered')) {
      await transitionStatus(job.serviceRequest, 'Spare Ordered', {
        description: `Part request sent to Super Admin for approval (${orderSource})`,
      });
    }

    // Update Booking status and notify customer (GST-inclusive final estimate)
    let customerUserId = null;
    const requestedAmount = r2(enrichedItems.reduce((sum, i) => sum + i.customerTotal * i.qty, 0));
    if (sr.booking) {
      const booking = await Booking.findById(sr.booking);
      if (booking) {
        customerUserId = booking.user;
        booking.status = 'Ongoing';
        booking.instantStatus = 'PARTS_PENDING';
        // The customer has to approve this specific cost before it goes
        // anywhere near the super-admin queue — see respondToPartRequest.
        booking.partApproval = {
          status: 'Pending',
          partNames: items.map((i) => i.name),
          amount: requestedAmount,
          requestedAt: new Date(),
          respondedAt: null,
        };
        await booking.save();
      }
    } else if (sr.user) {
      customerUserId = sr.user;
    }

    if (customerUserId) {
      const partNames = items.map((i) => i.name).join(', ');
      await emitNotification('serviceProvider.parts_pending', {
        user: customerUserId,
        category: sr.category,
        partName: partNames,
        amount: requestedAmount,
        bookingId: sr.booking ? String(sr.booking) : null,
      }).catch(() => {});

      try {
        const io = getIO();
        io.to(`user:${customerUserId}`).emit('booking:updated', {
          bookingId: sr.booking,
          status: 'Ongoing',
          instantStatus: 'PARTS_PENDING',
          partPending: true,
          partName: partNames,
          partApprovalAmount: requestedAmount,
        });
        io.to(`user:${customerUserId}`).emit('instant:status_update', {
          bookingId: sr.booking,
          instantStatus: 'PARTS_PENDING',
        });
        io.to(`user:${customerUserId}`).emit('service_request:updated', {
          serviceRequestId: sr._id,
          status: 'Spare Ordered',
        });
      } catch (_err) {
        // Non-critical socket emission failure
      }
    }
  }

  return { job, partOrders: createdOrders };
}

/**
 * Computes the final bill. D2C jobs charge the base service price + checked
 * spare parts + checked extras; warranty-covered jobs only ever charge the
 * checked extras (parts were already turned into Claims above; the frontend's
 * job-type overview screens consistently show spare parts as "₹0 Covered").
 */
export async function generateBilling(serviceProviderId, jobId) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  // A job that came back for a spare part bills through the revisit branch, the
  // same way simpleTransition aliases travel/arrive/repair-complete. Without
  // this a rescheduled job dead-ended at 'revisit_complete': billing was
  // refused, payment could never be collected, the customer's booking stayed
  // Upcoming forever and the service provider was never paid for the return visit.
  const billingStep = job.activeStep === 'revisit_complete' ? 'revisit_billing' : 'billing';
  ensureTransition(job, billingStep);
  assertNoPendingExtraParts(job);
  if (await inspectionBlocksBilling(job)) throw new ApiError(409, 'Do the AMC first-visit check before billing: photograph the appliance and its serial label, then pass or fail it.');

  const serviceRequest = await ServiceRequest.findById(job.serviceRequest).populate('booking');
  job.billingEstimate = computeJobBilling(job, serviceRequest?.booking);
  job.payout = withAddOnPayout(job.payout, job.additionalServices);
  job.estEarnings = job.payout.total;
  job.activeStep = billingStep;
  await job.save();
  return job;
}

/**
 * Shared terminal-action logic once a payment is actually confirmed (either
 * immediately for Cash/already-covered jobs, or after verifyJobPayment()
 * confirms a real Razorpay Checkout payment below): credits the service provider's
 * earnings (atomic — same findOneAndUpdate pattern as wallet.service.js),
 * decrements the linked AMCSubscription/ExtendedWarrantyOrder if this was
 * that kind of job, and closes out the ServiceRequest. Not a multi-document
 * transaction — same documented tradeoff as order.service.js (DATA_MODEL.md
 * Phase 5 addendum).
 */
async function finalizeJobCompletion(job, payment) {
  const serviceRequest = await ServiceRequest.findById(job.serviceRequest);
  const serviceProviderId = job.serviceProvider;

  // A partner warranty (B2B2C) job is paid out manually by NCC (client #20),
  // so its earning is recorded on the job as unsettled instead of joining the
  // withdrawable balance — otherwise a Quick payout could take it straight out.
  const manualSettlement = Boolean(serviceRequest?.warrantyClaim);
  // AMC v2 (Option B — Unified Wallet + Admin Approval Gate):
  // New AMC visits do NOT auto-credit EarningsTally on completion; they wait for
  // Super Admin approval in AMC Orders → Payouts & Approvals. Legacy AMC plans
  // without partnerPayoutPerVisit / combo continue auto-crediting ₹150 as before.
  const existingAmcVisit = job.type === 'AMC Visit' && serviceRequest?._id
    ? await AMCVisit.findOne({ serviceRequest: serviceRequest._id })
    : null;
  const amcApprovalGated = job.type === 'AMC Visit'
    && !manualSettlement
    && Boolean(job.amc?.amcSubscription || serviceRequest?.amcSubscription)
    && await isAmcPayoutApprovalGated(serviceRequest, existingAmcVisit);
  const earned = (manualSettlement || amcApprovalGated) ? 0 : job.billingEstimate.serviceProviderEarnings;
  if (manualSettlement) job.settlement = { status: 'unsettled' };

  // Calculate Spare Parts Incentive strictly on Ex-GST price for D2C jobs
  // (FOC / warranty parts earn ₹0 incentive; never double-credit).
  const incentiveParts =
    !manualSettlement && job.isD2C && !job.customerSuppliedPart
      ? (job.spareParts || []).filter((p) => p.checked && !p.incentiveCredited && Number(p.incentiveAmount || 0) > 0)
      : [];
  const sparePartsIncentiveTotal = Math.round(
    (incentiveParts.reduce((s, p) => s + Number(p.incentiveAmount || 0), 0) + Number.EPSILON) * 100,
  ) / 100;
  const totalWalletCredit = earned + sparePartsIncentiveTotal;

  const updatedTally = await EarningsTally.findOneAndUpdate(
    { serviceProvider: serviceProviderId },
    {
      $inc: {
        today: totalWalletCredit,
        total: totalWalletCredit,
        completedToday: 1,
        completedTotal: 1,
      },
    },
    { upsert: true, new: true },
  );

  const refId = job.humanId || serviceRequest?.humanId || String(job._id);
  if (earned > 0) {
    await PartnerWalletTransaction.create({
      serviceProvider: serviceProviderId,
      type: 'SERVICE_PAYOUT',
      job: job._id,
      referenceId: refId,
      amount: earned,
      balanceAfter: updatedTally?.total || earned,
      description: `Service payout for job ${refId}`,
    });
  }
  if (incentiveParts.length > 0) {
    for (const part of incentiveParts) {
      const amt = Number(part.incentiveAmount || 0);
      await PartnerWalletTransaction.create({
        serviceProvider: serviceProviderId,
        type: 'SPARE_PARTS_INCENTIVE',
        job: job._id,
        referenceId: refId,
        sku: part.sku || '',
        partName: part.name,
        baseAmountExGst: Number(part.customerPriceExGst || part.price || 0),
        incentivePercent: Number(part.incentivePercent || 0),
        amount: amt,
        balanceAfter: updatedTally?.total || totalWalletCredit,
        description: `${part.incentivePercent || 0}% spare parts incentive on ${part.name} (Ex-GST ₹${part.customerPriceExGst || part.price || 0})`,
      });
      part.incentiveCredited = true;
    }
    job.markModified('spareParts');
  }

  if (job.type === 'AMC Visit' && (job.amc?.amcSubscription || serviceRequest?.amcSubscription)) {
    const subId = job.amc?.amcSubscription || serviceRequest?.amcSubscription;
    const visitNumber = job.amc?.visitNumber || existingAmcVisit?.visitNumber || 1;
    if (amcApprovalGated) {
      // Do NOT decrement visitsRemaining yet — only decrement on Super Admin Approve
      // so rejected/held visits never waste a customer's AMC entitlement.
      const payoutAmount = Math.round((Number(job.billingEstimate?.serviceProviderEarnings ?? job.payout?.total ?? 0) + Number.EPSILON) * 100) / 100;
      const targetFilter = existingAmcVisit
        ? { _id: existingAmcVisit._id }
        : { subscription: subId, visitNumber, itemKey: 'main' };
      await AMCVisit.findOneAndUpdate(
        targetFilter,
        {
          ...(existingAmcVisit ? {} : {
            $setOnInsert: {
              subscription: subId,
              visitNumber,
              itemKey: 'main',
              categoryKey: serviceRequest?.category || null,
              visitType: 'scheduled',
            },
          }),
          $set: {
            serviceRequest: serviceRequest?._id || job.serviceRequest,
            job: job._id,
            serviceProvider: serviceProviderId,
            status: 'Pending Approval',
            payoutStatus: 'Pending Approval',
            partnerPayoutAmount: payoutAmount,
          },
        },
        { upsert: !existingAmcVisit, new: true },
      );
    } else {
      const updatedSubscription = await AMCSubscription.findOneAndUpdate(
        { _id: subId, visitsRemaining: { $gt: 0 } },
        { $inc: { visitsRemaining: -1, visitNumber: 1 } },
        { new: true },
      );
      if (updatedSubscription) {
        const targetFilter = existingAmcVisit
          ? { _id: existingAmcVisit._id }
          : { subscription: subId, visitNumber };
        await AMCVisit.findOneAndUpdate(
          targetFilter,
          { status: 'Completed', serviceProvider: serviceProviderId, job: job._id },
          { upsert: !existingAmcVisit },
        );
      }
    }
  }

  if (job.type === 'NCC Extended Warranty' && job.ew && job.ew.extendedWarrantyOrder) {
    await ExtendedWarrantyOrder.findOneAndUpdate(
      { _id: job.ew.extendedWarrantyOrder, claimsRemaining: { $gt: 0 } },
      { $inc: { claimsRemaining: -1 } },
    );
  }

  job.activeStep = 'completed';
  await job.save();

  await ServiceProvider.findByIdAndUpdate(serviceProviderId, {
    $inc: {
      activeJobsCount: -1,
      completedJobsCount: 1,
      // Cash the partner took from the customer is the company's money in their hand.
      ...(payment?.method === 'Cash' && payment.amount > 0 ? { cashCollected: payment.amount } : {}),
    },
  });

  // Career rank, job milestones and newly unlocked benefits. The hourly sweep
  // catches up if this fails, so it never holds up the customer's completion.
  await syncPartner(serviceProviderId).catch((err) => console.warn('[partner-growth] Could not update after a job:', err.message));

  // OTP-verified payment completion closes the service request cleanly so
  // Super Admin shows "Completed" instead of leaving it stuck in "Customer Confirmation".
  await transitionStatus(serviceRequest._id, 'Customer Confirmation', {
    description: payment?.method === 'Online' ? 'Online payment verified' : 'Payment collected by service partner',
  });
  await transitionStatus(serviceRequest._id, 'Closed', {
    description: 'Job completed after OTP verification and payment',
  });

  // The customer's own screens (My Bookings, the booking detail) are keyed on
  // Booking.status, which nothing in the job lifecycle ever advanced — a paid,
  // finished job still displayed as "Upcoming" to the customer, and stayed that
  // way permanently. This is the single completion path for both the Cash and
  // the gateway-verified routes, so syncing here covers both.
  let updatedBooking = null;
  if (serviceRequest.booking) {
    updatedBooking = await Booking.findById(serviceRequest.booking);
    if (updatedBooking && updatedBooking.status !== 'Cancelled') {
      updatedBooking.status = 'Completed';
      updatedBooking.completedAt = new Date();
      if (updatedBooking.isInstant) updatedBooking.instantStatus = 'COMPLETED';
      await updatedBooking.save();
      if (updatedBooking.businessBilling) {
        try { await issueInvoice(updatedBooking._id, { automatic: true }); }
        catch (error) { if (error.statusCode !== 409) console.warn('[customer invoice] Issuance deferred:', error.message); }
      }
    }
  }

  // Real-time socket broadcast for instant completion across customer, provider, and tracking screens
  try {
    const io = getIO();
    if (io) {
      const completionPayload = {
        bookingId: serviceRequest.booking ? String(serviceRequest.booking) : null,
        bookingHumanId: updatedBooking?.humanId,
        serviceRequestId: String(serviceRequest._id || serviceRequest.id),
        serviceRequestHumanId: serviceRequest.humanId,
        jobId: String(job._id || job.id),
        status: 'Completed',
        srStatus: 'Closed',
        instantStatus: 'COMPLETED',
        activeStep: 'completed',
      };

      if (serviceRequest.user) {
        io.to(`user:${serviceRequest.user}`).emit('booking:completed', completionPayload);
        io.to(`user:${serviceRequest.user}`).emit('booking:updated', completionPayload);
        io.to(`user:${serviceRequest.user}`).emit('service_request:updated', completionPayload);
        io.to(`user:${serviceRequest.user}`).emit('instant:status_update', completionPayload);
      }
      if (serviceRequest.booking) {
        io.to(`booking:${serviceRequest.booking}`).emit('booking:completed', completionPayload);
        io.to(`booking:${serviceRequest.booking}`).emit('booking:updated', completionPayload);
      }
      if (updatedBooking?.humanId) {
        io.to(`booking:${updatedBooking.humanId}`).emit('booking:completed', completionPayload);
        io.to(`booking:${updatedBooking.humanId}`).emit('booking:updated', completionPayload);
      }
      if (serviceProviderId) {
        io.to(`service-provider:${serviceProviderId}`).emit('job:completed', completionPayload);
        io.to(`service-provider:${serviceProviderId}`).emit('job:updated', completionPayload);
      }
      io.emit('tracking:update', { jobId: String(job._id || job.id), status: 'Completed' });
    }
  } catch (err) {
    console.error('[job.service] Failed to emit completion socket events:', err.message);
  }

  // Rewards Program: coins and XP for what the customer paid on this visit,
  // credited once per booking. A covered (Rs.0) job earns nothing.
  if (!serviceRequest.warrantyClaim && serviceRequest.user) {
    await awardForSpend(serviceRequest.user, job.billingEstimate?.total || 0, { key: `spend:${serviceRequest.booking || job._id}` })
      .catch((err) => console.warn('[rewards] Could not credit coins for the visit:', err.message));
  }

  // Warranty jobs cost the customer nothing and their claim announces the
  // completion itself — no "Payment of Rs.0 received" (Phase 10).
  if (!serviceRequest.warrantyClaim) {
    await emitNotification('payment.success', {
      user: serviceRequest.user,
      amount: payment.amount,
      bookingId: serviceRequest.booking?._id || serviceRequest.booking || undefined,
      serviceRequestId: serviceRequest.id,
    });
    await emitNotification('service.completed', { user: serviceRequest.user, serviceRequestId: serviceRequest.id });
  }

  return { job, payment };
}

/**
 * Two payment paths, same reasoning as order.service.js's createOrder()
 * (post-Phase-15, real Razorpay integration — no legitimate gateway lets a
 * server charge a customer with zero interaction):
 *  - amount <= 0 (fully covered visit) or paymentMethod === 'Cash' (service provider
 *    collected cash/card-in-hand on-site — no gateway involved at all):
 *    completes synchronously exactly as before.
 *  - amount > 0 and a real gateway method: moves the job to 'awaitingpayment'
 *    and returns a Razorpay order for the frontend/service provider's device to open
 *    Checkout.js against (e.g. handed to the customer to complete in person).
 *    verifyJobPayment() below is what actually finishes the job once Checkout
 *    reports success.
 */
export async function collectPayment(serviceProviderId, jobId, { paymentMethod = 'Cash', otp, signatureUrl } = {}) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  const serviceRequest = await ServiceRequest.findById(job.serviceRequest).populate('booking');

  // Validate completion OTP matches the customer's booking OTP
  const expectedOtp = serviceRequest?.booking?.completionOtp || serviceRequest?.completionOtp;
  if (expectedOtp) {
    if (!otp) {
      throw new ApiError(400, 'Completion OTP is required. Please enter the 4-digit OTP shown in the customer\'s app.');
    }
    const cleanReceived = String(otp).trim();
    const cleanExpected = String(expectedOtp).trim();
    if (cleanReceived !== cleanExpected) {
      throw new ApiError(400, 'Invalid completion OTP. Please enter the correct 4-digit OTP shown in the customer\'s app.');
    }
  }

  // Repeating a successful completion must not consume another visit/claim
  // or credit the technician's earnings a second time.
  if (job.activeStep === 'completed') {
    const payment = await Payment.findOne({ targetType: 'job', targetId: job._id, status: 'Success' }).sort({ createdAt: -1 });
    if (!payment) throw new ApiError(409, 'This job is already completed');
    return { job, payment, razorpay: null };
  }

  assertNoPendingExtraParts(job);
  if (expectedOtp) { job.completion ||= {}; job.completion.otpVerifiedAt = new Date(); }

  // Bill if it wasn't generated yet — same rules as generateBilling.
  if (!job.billingEstimate || job.billingEstimate.total == null) {
    job.billingEstimate = computeJobBilling(job, serviceRequest?.booking);
    job.payout = withAddOnPayout(job.payout, job.additionalServices);
    job.estEarnings = job.payout.total;
  }

  if (otp || expectedOtp) {
    if (!job.revisit) job.revisit = {};
    job.revisit.otp = otp || expectedOtp;
  }
  if (signatureUrl) {
    if (!job.revisit) job.revisit = {};
    job.revisit.signatureUrl = signatureUrl;
  }

  // Only what's still owed: a verified advance or coins were already paid.
  const amount = job.billingEstimate.amountToCollect ?? job.billingEstimate.total;
  const needsGateway = amount > 0 && paymentMethod !== 'Cash' && paymentMethod !== 'cash';

  if (!needsGateway) {
    ensureTransition(job, 'completed');
    const payment = await Payment.create({
      user: serviceRequest.user,
      targetType: 'job',
      targetId: job._id,
      amount,
      method: paymentMethod,
      status: 'Success',
      gatewayRef: null,
    });
    const result = await finalizeJobCompletion(job, payment);
    return { ...result, razorpay: null };
  }

  ensureTransition(job, 'awaitingpayment');
  const razorpayOrder = await createRazorpayOrder({ amount, receipt: `job_${job.id}`, notes: { jobId: job.id } });
  await Payment.create({
    user: serviceRequest.user,
    targetType: 'job',
    targetId: job._id,
    amount,
    method: paymentMethod,
    status: 'Pending',
    gatewayRef: razorpayOrder.id,
  });

  job.activeStep = 'awaitingpayment';
  await job.save();

  return {
    job,
    payment: null,
    razorpay: { orderId: razorpayOrder.id, amount: razorpayOrder.amount, currency: razorpayOrder.currency, keyId: env.razorpay.keyId },
  };
}

export async function requestCustomerOnlinePayment(serviceProviderId, jobId, { otp } = {}) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  const serviceRequest = await ServiceRequest.findById(job.serviceRequest).populate('booking');

  const expectedOtp = serviceRequest?.booking?.completionOtp || serviceRequest?.completionOtp;
  if (expectedOtp) {
    if (!otp) {
      throw new ApiError(400, "Completion OTP is required. Please enter the 4-digit OTP shown in the customer's app.");
    }
    if (String(otp).trim() !== String(expectedOtp).trim()) {
      throw new ApiError(400, "Invalid completion OTP. Please enter the correct 4-digit OTP shown in the customer's app.");
    }
  }

  if (job.activeStep === 'completed') {
    throw new ApiError(400, 'This job is already completed.');
  }

  assertNoPendingExtraParts(job);
  if (expectedOtp) { job.completion ||= {}; job.completion.otpVerifiedAt = new Date(); }

  if (!job.billingEstimate || job.billingEstimate.total == null) {
    job.billingEstimate = computeJobBilling(job, serviceRequest?.booking);
    job.payout = withAddOnPayout(job.payout, job.additionalServices);
    job.estEarnings = job.payout.total;
  }

  if (otp || expectedOtp) {
    if (!job.revisit) job.revisit = {};
    job.revisit.otp = otp || expectedOtp;
  }

  const amount = Math.round((Number(job.billingEstimate.amountToCollect ?? job.billingEstimate.total ?? 0) + Number.EPSILON) * 100) / 100;
  if (amount <= 0) {
    throw new ApiError(400, 'No balance amount is due for this job.');
  }

  if (job.activeStep !== 'awaitingpayment') {
    ensureTransition(job, 'awaitingpayment');
    job.activeStep = 'awaitingpayment';
  }
  await job.save();

  const bookingId = serviceRequest?.booking?._id || serviceRequest?.booking || null;
  if (serviceRequest?.user) {
    await sendAdHocPush({
      recipientId: serviceRequest.user,
      title: `Balance payment due — ₹${amount.toLocaleString('en-IN')}`,
      body: `Please pay the remaining balance of ₹${amount.toLocaleString('en-IN')} online to complete your service.`,
      type: 'payment',
      priority: 'High',
      cta: bookingId ? { label: `Pay ₹${amount.toLocaleString('en-IN')} Now`, route: `/bookings/${bookingId}` } : undefined,
    }).catch(() => {});
  }
  await notifyCustomerOfJob(job, 'booking:updated', { balancePaymentPending: true, amount });

  return { job, amount, requested: true };
}

/**
 * Confirms a job's Razorpay Checkout payment. Same server-side-lookup
 * security reasoning as order.service.js's verifyOrderPayment() — the
 * Razorpay order id used for signature verification comes from the Pending
 * Payment record this job's own collectPayment() created, never from the
 * client.
 */
export async function verifyJobPayment(serviceProviderId, jobId, { razorpayPaymentId, razorpaySignature }) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  if (job.activeStep !== 'awaitingpayment') {
    throw new ApiError(400, `Job is not awaiting payment (current step: "${job.activeStep}")`);
  }

  // A partner who reopened online payment has more than one pending order;
  // the signature names the one actually paid, newest tried first.
  const pendingPayments = await Payment.find({ targetType: 'job', targetId: job._id, status: 'Pending' }).sort({ createdAt: -1 });
  if (!pendingPayments.length) throw new ApiError(400, 'No pending payment found for this job');

  const pendingPayment = pendingPayments.find((p) =>
    verifyRazorpaySignature({ orderId: p.gatewayRef, paymentId: razorpayPaymentId, signature: razorpaySignature }),
  );
  if (!pendingPayment) throw new ApiError(400, 'Payment signature verification failed');

  const result = await settleJobPayment(pendingPayment, razorpayPaymentId);
  return { ...result, razorpay: null };
}

/**
 * The one place a job's online payment becomes "paid" — the partner's app
 * (verifyJobPayment), Razorpay's webhook, or the reconciliation sweep. The
 * Pending -> Success flip is atomic so the job is completed exactly once.
 */
export async function settleJobPayment(payment, razorpayPaymentId, { method } = {}) {
  const claimed = await Payment.findOneAndUpdate(
    { _id: payment._id, status: 'Pending' },
    { $set: { status: 'Success', razorpayPaymentId, ...(method ? { method } : {}) } },
    { new: true },
  );
  if (!claimed) return { settled: false, payment: await Payment.findById(payment._id) };
  const job = await Job.findById(payment.targetId);
  if (!job) return { settled: true, payment: claimed };
  return finalizeJobCompletion(job, claimed);
}

/**
 * The AMC visit history behind this job, so the service provider arriving on site can
 * see what was actually done before. The drawer used to render two invented
 * visits ("TDS Check (280 → 140 ppm)", service providers "Rahul S." and "Amir K.")
 * for every AMC job, against real customers.
 */
export async function getJobAmcHistory(serviceProviderId, jobId) {
  const job = await findOwnedJob(serviceProviderId, jobId);
  const subscriptionId = job.amc?.amcSubscription;
  if (!subscriptionId) return { subscription: null, visits: [] };

  const [subscription, visits] = await Promise.all([
    AMCSubscription.findById(subscriptionId).populate('plan', 'name visitsTotal'),
    AMCVisit.find({ subscription: subscriptionId })
      .populate('serviceProvider', 'name')
      .sort({ visitNumber: 1 }),
  ]);

  return {
    subscription: subscription
        ? {
            id: subscription.id,
            planName: subscription.plan?.name || subscription.planSnapshot?.name || null,
            status: subscription.status || null,
            activationMode: subscription.activationMode || 'first_visit_check',
            inspectionDue: Boolean(subscription.inspection?.required && subscription.inspection?.status === 'Due'),
            visitsTotal: subscription.visitsTotal,
            visitsRemaining: subscription.visitsRemaining,
            expiryDate: subscription.expiryDate,
          }
      : null,
    visits: visits.map((v) => ({
      id: v.id,
      visitNumber: v.visitNumber,
      scheduledDate: v.scheduledDate,
      status: v.status,
      serviceProvider: v.serviceProvider?.name || null,
      tasks: (v.tasks || []).map((t) => t.label).filter(Boolean),
      notes: v.notes || null,
    })),
  };
}

export async function respondToReschedule(serviceProviderId, jobIdOrBookingId, { action, reason } = {}) {
  let job = null;
  if (mongoose.Types.ObjectId.isValid(jobIdOrBookingId)) {
    job = await Job.findOne({
      _id: jobIdOrBookingId,
      serviceProvider: serviceProviderId,
    }).populate({ path: 'serviceRequest', populate: { path: 'user booking' } });
  }

  let booking = null;
  let serviceRequest = null;

  if (job) {
    serviceRequest = job.serviceRequest;
    booking = job.serviceRequest?.booking;
  } else {
    // Try finding booking directly
    const query = mongoose.Types.ObjectId.isValid(jobIdOrBookingId)
      ? { _id: jobIdOrBookingId, serviceProvider: serviceProviderId }
      : { humanId: jobIdOrBookingId, serviceProvider: serviceProviderId };

    booking = await Booking.findOne(query);
    if (booking && booking.serviceRequest) {
      serviceRequest = await ServiceRequest.findById(booking.serviceRequest);
      job = await Job.findOne({ serviceRequest: serviceRequest?._id, serviceProvider: serviceProviderId });
    }
  }

  if (!booking && !job) {
    throw new ApiError(404, 'Job or booking not found for this service provider');
  }

  if (job?.warrantyClaim && job.providerRescheduleStatus === 'PENDING') {
    if (!['accept','reject'].includes(action)) throw new ApiError(400, 'Choose accept or reject');
    const { respondToTicketReschedule } = await import('../brand-crm/ticketComm.service.js');
    return respondToTicketReschedule(serviceProviderId, job, action, reason);
  }
  if (job?.warrantyClaim) throw new ApiError(409, 'No pending reschedule for this job');

  if (action === 'accept') {
    if (booking) {
      booking.providerRescheduleStatus = 'ACCEPTED';
      booking.status = 'Upcoming';
      if (booking.isInstant) booking.instantStatus = 'ASSIGNED';
      await booking.save();
    }
    if (serviceRequest) {
      serviceRequest.status = 'Visit Scheduled';
      serviceRequest.timeline.push({
        stepLabel: 'Reschedule Confirmed',
        done: true,
        timestamp: new Date(),
        description: 'Service partner confirmed arrival for the rescheduled appointment.',
      });
      await serviceRequest.save();
    }
    if (job) {
      job.activeStep = 'assigned';
      await job.save();
    }

    // Socket to customer
    try {
      const io = getIO();
      const payload = {
        bookingId: booking?._id,
        serviceRequestId: serviceRequest?._id,
        status: 'Upcoming',
        providerRescheduleStatus: 'ACCEPTED',
        message: 'Your service partner has accepted the rescheduled appointment.',
      };
      if (booking?.user) io.to(`user:${booking.user}`).emit('booking:reschedule_accepted', payload);
      if (booking?.user) io.to(`user:${booking.user}`).emit('instant:status_update', payload);
    } catch (err) {
      // The reschedule is already saved; a failed live update only delays the customer's screen.
      console.warn('[respondToReschedule] socket notify failed:', err.message);
    }

    return { ok: true, action: 'accepted', booking };
  } else {
    // action === 'reject' (or decline)
    const oldSpId = serviceProviderId;

    if (booking) {
      booking.serviceProvider = null;
      booking.isAccepted = false;
      booking.providerRescheduleStatus = 'REJECTED';
      booking.status = 'Upcoming';
      if (booking.isInstant) booking.instantStatus = 'SEARCHING';
      await booking.save();
    }

    if (serviceRequest) {
      serviceRequest.serviceProvider = null;
      serviceRequest.isAccepted = false;
      serviceRequest.status = 'New';
      if (serviceRequest.isInstant) serviceRequest.instantStatus = 'SEARCHING';
      serviceRequest.timeline.push({
        stepLabel: 'Partner Unavailable for Reschedule',
        done: false,
        timestamp: new Date(),
        description: reason ? `Previous partner declined rescheduled time: ${reason}` : 'Previous partner unavailable for rescheduled time. Finding next specialist.',
      });
      await serviceRequest.save();
    }

    if (job) {
      job.activeStep = 'declined';
      job.declinedReason = reason || 'Unavailable at rescheduled time';
      await job.save();
    }

    // Find next available service provider in the territory
    let nextProvider = null;
    try {
      if (booking) {
        nextProvider = await findAvailableServiceProvider({
          category: booking.category,
          city: booking.address?.city,
          state: booking.address?.state,
        });

        if (nextProvider && String(nextProvider._id) !== String(oldSpId)) {
          booking.serviceProvider = nextProvider._id;
          booking.instantStatus = 'ASSIGNED';
          await booking.save();

          if (serviceRequest) {
            serviceRequest.serviceProvider = nextProvider._id;
            serviceRequest.status = 'Assigned';
            // Starts the new provider's 60s response window (see sweepExpiredAssignments).
            serviceRequest.assignedAt = new Date();
            serviceRequest.timeline.push({
              stepLabel: 'Assigned',
              done: true,
              timestamp: new Date(),
              description: `Reassigned to ${nextProvider.name} for the rescheduled appointment`,
            });
            await serviceRequest.save();
          }
        }
      }
    } catch (e) {
      console.error('[respondToReschedule] error finding next provider:', e.message);
    }

    // Socket broadcasts
    try {
      const io = getIO();
      const payload = {
        bookingId: booking?._id,
        serviceRequestId: serviceRequest?._id,
        status: 'Upcoming',
        instantStatus: nextProvider ? 'ASSIGNED' : 'SEARCHING',
        serviceProvider: nextProvider ? { id: nextProvider.id, name: nextProvider.name, phone: nextProvider.phone } : null,
        message: nextProvider
          ? `Reassigned to new partner ${nextProvider.name}`
          : 'Searching for nearest available service partner for your rescheduled appointment...',
      };
      if (booking?.user) io.to(`user:${booking.user}`).emit('booking:reschedule_rejected', payload);
      if (booking?.user) io.to(`user:${booking.user}`).emit('instant:status_update', payload);
      io.to(INSTANT_ROOM).emit('instant:status_update', payload);

      if (nextProvider) {
        io.to(`service-provider:${nextProvider._id}`).emit('job:assigned', {
          bookingId: booking?._id,
          serviceRequestId: serviceRequest?._id,
          category: booking?.category,
          serviceName: booking?.service?.name,
          scheduledDate: booking?.scheduledDate,
          timeSlot: booking?.timeSlot,
        });
      }
    } catch (err) {
      // The decline is already saved; a failed live update only delays the other screens.
      console.warn('[respondToReschedule] socket notify failed:', err.message);
    }

    return { ok: true, action: 'rejected', reallocated: Boolean(nextProvider), nextProvider };
  }
}
