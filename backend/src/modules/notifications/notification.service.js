import { recordTicketNotification } from '../brand-crm/ticketNotification.service.js';
import mongoose from 'mongoose';
import { Notification } from './notification.model.js';
import { NotificationPreference } from './notificationPreference.model.js';
import { NotificationReceipt } from './notificationReceipt.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { getIO } from '../../sockets/io.js';
import { User } from '../auth/user.model.js';
import { BROADCAST_ROLE_FILTER, broadcastAudiencesForRole, ROLES } from '../../config/constants.js';
import { sendPush } from './providers/push.provider.js';
import { sendWhatsApp } from './providers/whatsapp.provider.js';
import { sendSms } from './providers/sms.provider.js';
import { loadBrandAccess } from '../brand-crm/brandPermission.middleware.js';

// firebase-admin's sendEachForMulticast rejects more than 500 tokens in one
// call, so a broadcast to the whole customer base is many calls, not one.
const FCM_MULTICAST_LIMIT = 500;

// How many users to pull per DB round-trip while fanning out. Independent of
// the FCM cap above — one user can hold up to 20 tokens.
const BROADCAST_USER_PAGE = 500;

// Domain-event -> Notification template map. Each template returns:
//   - The standard in-app notification fields (recipient, type, title, message, cta, priority)
//   - `smsBody`      — short copy for SMS (≤ 160 chars ideally; DLT {message} slot)
//   - `whatsappBody` — richer copy for WhatsApp (can be multi-line)
//
// Booking/job/escalation services call emit(event, payload) as a side effect
// rather than constructing a Notification doc themselves — one place owns what
// each event actually says.
const EVENT_TEMPLATES = {
  'provider.onboarding': p => ({ recipient: p.user, type: 'provider', title: p.title, message: p.message, priority: 'High', cta: { label: p.cta || 'View onboarding', route: p.route } }),
  'city.interest': p => ({ recipient: p.user, type: 'service', title: p.title, message: p.message, cta: { label: 'See requests', route: p.route } }),
  'city.launched': p => ({ recipient: p.user, type: 'service', title: p.title, message: p.message, priority: 'High', cta: { label: p.label, route: p.route } }),
  'brand.callback_due': p=>({recipient:p.user,type:'service',title:'Customer callback due',message:`${p.humanId}: ${p.remarks}`,cta:{label:'Open ticket',route:`/brand-admin/tickets/${p.warrantyClaim}`}}),
  'brand.visit_reschedule': p=>({recipient:p.user||null,type:'service',title:'Visit reschedule request',message:`${p.humanId}: ${p.date}, ${p.slot}. ${p.reason}`,cta:p.cta||{label:'Open request',route:`/super-admin/warranty-claims/${p.warrantyClaim}`}}),
  'booking.created': (p) => ({
    recipient: p.user,
    type: 'created',
    title: 'Booking Confirmed',
    message: `Your ${p.category} service booking has been confirmed.`,
    cta: p.bookingId ? { label: 'View Booking', route: `/bookings/${p.bookingId}` } : undefined,
    smsBody: `Your ${p.category} service booking is confirmed. Track via Nigam Care app.`,
    whatsappBody: `*Booking Confirmed!*\n\nYour *${p.category}* service has been booked successfully.\n\nOpen the Nigam Care app to track your booking.`,
  }),
  'job.search_expired': (p) => ({
    recipient: p.user, type: 'jobs', title: 'Job offer expired',
    message: `${p.humanId || 'The service request'} was cancelled after 30 minutes without acceptance.`,
    priority: 'High', cta: { label: 'View jobs', route: '/service-provider/history' },
  }),
  'job.cancelled': (p) => ({
    recipient: p.user,
    type: 'jobs',
    title: 'Job cancelled by customer',
    message: `The customer cancelled ${p.humanId || p.category || 'their service booking'}.${p.reason ? ` Reason: ${p.reason}` : ''}`,
    priority: 'High',
    cta: { label: 'View jobs', route: '/service-provider/history' },
  }),
  'booking.payment_expired': (p) => ({
    recipient: p.user,
    type: 'service',
    title: 'Booking cancelled — payment not completed',
    message: `Your ${p.category || 'service'} booking was cancelled because the advance payment was not completed in time. If any amount was debited it will be refunded automatically.`,
    cta: { label: 'Book again', route: '/services' },
    smsBody: 'Your Nigam Care booking was cancelled as the advance payment was not completed. Any debited amount will be refunded.',
  }),
  'booking.search_expired': (p) => ({
    recipient: p.user,
    type: 'service',
    title: p.reason === 'NO_PROVIDERS_NEARBY' ? 'No service provider near you' : 'Service providers are busy',
    message: p.message,
    cta: { label: 'Book again', route: '/services' },
    smsBody: p.message,
    whatsappBody: `*We couldn't find a service provider*\n\n${p.message}`,
  }),
  'serviceProvider.city_change_approved': (p) => ({
    recipient: p.user,
    type: 'provider',
    title: 'Service city change approved',
    message: `You now serve ${p.cityName}. New jobs will come from ${p.cityName}.${p.note ? ` Note: ${p.note}` : ''}`,
    cta: { label: 'View profile', route: '/service-provider/personal-info' },
    smsBody: `Your request to serve ${p.cityName} is approved. New jobs will come from ${p.cityName}.`,
    whatsappBody: `*Service city updated*\n\nYou now serve *${p.cityName}*. New jobs will come from there.`,
  }),
  'serviceProvider.city_change_rejected': (p) => ({
    recipient: p.user,
    type: 'provider',
    title: 'Service city change not approved',
    message: `Your request to move to ${p.cityName} was not approved.${p.note ? ` Reason: ${p.note}` : ''}`,
    cta: { label: 'View request', route: '/service-provider/personal-info' },
    smsBody: `Your request to move to ${p.cityName} was not approved.${p.note ? ` Reason: ${p.note}` : ''}`,
    whatsappBody: `*Service city change not approved*\n\nYour request to move to *${p.cityName}* was not approved.${p.note ? `\nReason: ${p.note}` : ''}`,
  }),
  'serviceProvider.city_changed_by_admin': (p) => ({
    recipient: p.user,
    type: 'provider',
    title: 'Your service city was changed',
    message: `An admin changed your service city to ${p.cityName}. New jobs will come from ${p.cityName}.${p.note ? ` Note: ${p.note}` : ''}`,
    cta: { label: 'View profile', route: '/service-provider/personal-info' },
    smsBody: `Your service city was changed to ${p.cityName} by the admin team.`,
    whatsappBody: `*Service city changed*\n\nThe admin team set your service city to *${p.cityName}*.`,
  }),
  'serviceProvider.assigned': (p) => ({
    recipient: p.user,
    type: 'assigned',
    title: 'Service Provider Assigned',
    message: `${p.serviceProviderName || 'A service provider'} has been assigned to your service request.`,
    cta: p.serviceRequestId ? { label: 'View Details', route: `/service-requests/${p.serviceRequestId}` } : undefined,
    smsBody: `${p.serviceProviderName || 'A service provider'} has been assigned to your service request. Track live on the Nigam Care app.`,
    whatsappBody: `*Service Provider Assigned!*\n\n*${p.serviceProviderName || 'A service provider'}* is assigned to your request.\n\nOpen the Nigam Care app to track details.`,
  }),
  'serviceProvider.ontheway': (p) => ({
    recipient: p.user,
    type: 'assigned',
    title: 'Service Provider is On The Way!',
    message: `${p.serviceProviderName || 'Your service provider'} has started the trip and is heading to your address.`,
    cta: p.bookingId ? { label: 'Track Live', route: `/bookings/${p.bookingId}` } : undefined,
    smsBody: `${p.serviceProviderName || 'Your service provider'} is on the way to your location for service. Track live on the Nigam Care app.`,
    whatsappBody: `*Service Provider is On The Way!*\n\n*${p.serviceProviderName || 'Your service provider'}* has started the trip and is heading to your address.\n\nOpen the Nigam Care app to track live.`,
  }),
  'serviceProvider.parts_pending': (p) => ({
    recipient: p.user,
    type: 'assigned',
    title: 'Approve Spare Part Request ',
    message: `Your ${p.category || 'service'} technician has requested a spare part (${p.partName || 'Spare Part'}) worth ₹${p.amount ?? 0}. Please approve this cost to continue — it won't be ordered until you do.`,
    cta: p.bookingId ? { label: 'Review & Approve', route: `/bookings/${p.bookingId}` } : undefined,
    smsBody: `Your technician has requested a spare part (${p.partName || 'Spare Part'}) worth ₹${p.amount ?? 0}. Approve it in the Nigam Care app to continue.`,
    whatsappBody: `*Spare Part Approval Needed*\n\nYour technician has requested *${p.partName || 'Spare Part'}* worth *₹${p.amount ?? 0}* for your *${p.category || 'service'}*.\n\nOpen the Nigam Care app to approve or decline this cost before it's ordered.`,
  }),
  // A spare part for an extra appliance the customer added on the visit: the
  // partner fits it only after the customer approves the price.
  'job.extra_part_approval': (p) => ({
    recipient: p.user,
    type: 'assigned',
    title: 'Approve spare part price',
    message: `To repair your ${p.appliance || 'appliance'}, the technician needs ${p.partName || 'a spare part'} costing Rs.${p.amount ?? 0} (incl. GST). Approve it in the app and the repair goes ahead; decline and it won't be fitted.`,
    cta: p.bookingId ? { label: 'Review & Approve', route: `/bookings/${p.bookingId}` } : undefined,
    smsBody: `Nigam Care: your technician needs ${p.partName || 'a spare part'} (Rs.${p.amount ?? 0} incl. GST) to repair your ${p.appliance || 'appliance'}. Approve or decline it in the Nigam Care app.`,
    whatsappBody: `*Spare Part Approval Needed*\n\nTo repair your *${p.appliance || 'appliance'}*, the technician needs *${p.partName || 'a spare part'}* costing *Rs.${p.amount ?? 0}* (incl. GST).\n\nOpen the Nigam Care app to approve or decline.`,
  }),
  // To the PARTNER: rank, loyalty, achievement, benefit and claim updates.
  // Always sent with a dedupeKey, so each one arrives once.
  'growth.update': (p) => ({
    recipient: p.user,
    type: 'provider',
    title: p.title,
    message: p.message,
    cta: { label: 'Open Growth & Welfare', route: `/service-provider/growth?tab=${p.tab || 'ranks'}` },
  }),
  // To the PARTNER: the decision on a skill certificate.
  'certification.update': (p) => ({
    recipient: p.user,
    type: 'provider',
    title: p.title,
    message: p.message,
    cta: { label: 'Open Skills & Certifications', route: p.route },
  }),
  // To SUPER ADMINS: a partner passed a test and needs a certificate decision.
  'certification.review_admin': (p) => ({
    recipient: p.user,
    type: 'provider',
    title: 'Certificate approval waiting',
    message: `${p.partnerName} (${p.partnerCode}) passed ${p.skill} with ${p.percentage}%.`,
    cta: { label: 'Review result', route: '/super-admin/service-provider-app-customization?tab=skills&view=results' },
    priority: 'Medium',
  }),
  // To the CUSTOMER: NCC Shield / AMC verification and activation updates.
  'protection.update': (p) => ({
    recipient: p.user,
    type: 'service',
    title: p.title,
    message: p.message,
    cta: { label: 'Open My Plan', route: `/protection-plans/${p.kind}/${p.id}` },
    smsBody: `Nigam Care: ${p.message}`,
  }),
  // To the CUSTOMER: their AMC (simple AMC journey) changed.
  'amc.update': (p) => ({
    recipient: p.user,
    type: 'service',
    title: p.title,
    message: p.message,
    cta: { label: 'Open My AMC', route: `/amc/my/${p.id}` },
    smsBody: `Nigam Care: ${p.message}`,
  }),
  // To SUPER ADMINS: something on an AMC needs a decision (e.g. a failed first-visit check).
  'amc.admin': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: p.title,
    message: p.message,
    cta: { label: 'Open AMC orders', route: `/super-admin/amc/orders?id=${p.id}` },
    priority: 'High',
  }),
  // To SUPER ADMINS: a purchase is waiting for product verification.
  'protection.review_admin': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: `${p.label} verification waiting`,
    message: `${p.number || 'A purchase'}: ${p.name} needs product verification before it can be activated.`,
    cta: { label: 'Open Plan Verification', route: `/super-admin/warranty-verification?kind=${p.kind}` },
    priority: 'Medium',
  }),
  // To the PARTNER: the customer's answer on an extra-appliance part.
  'job.extra_part_answered': (p) => ({
    recipient: p.user,
    type: 'provider',
    title: p.approved ? 'Customer approved the spare part' : 'Customer declined the spare part',
    message: p.approved
      ? `The customer approved ${p.partName || 'the spare part'} (Rs.${p.amount ?? 0}) for their ${p.appliance || 'appliance'}. Go ahead with the repair.`
      : `The customer declined ${p.partName || 'the spare part'} for their ${p.appliance || 'appliance'}. Do not fit it; it is not on the bill.`,
    cta: { label: 'Open Job', route: '/service-provider/active-job' },
  }),
  // Sent to the SERVICE PROVIDER (not the customer) — the customer declined
  // the part's cost, so the job that was parked at 'completed_pending'
  // waiting on their sign-off is now cancelled outright.
  'job.part_rejected_cancelled': (p) => ({
    recipient: p.user,
    type: 'provider',
    title: 'Job cancelled — customer declined the spare part',
    message: `The customer declined the ${p.partName || 'spare part'} request (₹${p.amount ?? 0}) for their ${p.category || 'service'} job. The service is cancelled.`,
    cta: p.jobId ? { label: 'View Job', route: `/service-provider/active-job` } : undefined,
    smsBody: `Customer declined the spare part request for their ${p.category || 'service'} job. The service is cancelled.`,
    whatsappBody: `*Job Cancelled*\n\nThe customer declined the *${p.partName || 'spare part'}* request (₹${p.amount ?? 0}) for their *${p.category || 'service'}* job.\n\nThe service is now cancelled.`,
  }),
  // Sent to the SERVICE PROVIDER when a customer who previously rejected a
  // part request changes their mind and re-approves it, reopening the job.
  'job.part_reraised': (p) => ({
    recipient: p.user,
    type: 'provider',
    title: 'Customer re-approved the spare part',
    message: `The customer re-approved the ${p.partName || 'spare part'} request for their ${p.category || 'service'} job. It's back with Super Admin for approval and will be scheduled once actioned.`,
    cta: p.jobId ? { label: 'View Job', route: `/service-provider/active-job` } : undefined,
    smsBody: `Customer re-approved the spare part request for their ${p.category || 'service'} job. Awaiting Super Admin approval again.`,
    whatsappBody: `*Spare Part Re-approved*\n\nThe customer re-approved *${p.partName || 'spare part'}* for their *${p.category || 'service'}* job.\n\nIt's back with Super Admin for approval.`,
  }),
  'service.rescheduled': (p) => ({
    recipient: p.user,
    type: 'assigned',
    title: 'Service Revisit Rescheduled ',
    message: `Your ${p.category || 'service'} revisit has been scheduled for ${p.scheduledDate || 'the scheduled date'} (${p.timeSlot || '10:00 AM - 01:00 PM'}). Spare part has been delivered to your serviceProvider.`,
    cta: p.bookingId ? { label: 'View Booking', route: `/bookings` } : undefined,
    smsBody: `Your ${p.category || 'service'} revisit is scheduled for ${p.scheduledDate || 'upcoming date'} (${p.timeSlot || '10:00 AM - 01:00 PM'}). Track live on Nigam Care app.`,
    whatsappBody: `*Service Rescheduled!*\n\nYour *${p.category || 'service'}* revisit is confirmed for *${p.scheduledDate || 'the scheduled date'}* (*${p.timeSlot || '10:00 AM - 01:00 PM'}*).\n\nThe spare part is delivered and ${p.serviceProviderName || 'your serviceProvider'} will visit to complete the repair.`,
  }),
  'payment.success': (p) => {
    const formatted = Number(p.amount || 0).toLocaleString('en-IN');
    return {
      recipient: p.user,
      type: 'payment',
      title: 'Payment Successful',
      message: `Payment of ₹${formatted} was successful.`,
      cta: p.bookingId
        ? { label: 'View Details', route: `/bookings/${p.bookingId}` }
        : p.serviceRequestId
          ? { label: 'View Details', route: `/service-requests/${p.serviceRequestId}` }
          : undefined,
      smsBody: `Payment of Rs.${formatted} received for your Nigam Care service. Thank you!`,
      whatsappBody: `*Payment Received!*\n\nWe've received your payment of *₹${formatted}*.\n\nThank you for choosing Nigam Care!`,
    };
  },
  'service.completed': (p) => ({
    recipient: p.user,
    type: 'completed',
    title: 'Service Completed',
    message: 'Your service request has been completed.',
    cta: p.serviceRequestId ? { label: 'View Details', route: `/service-requests/${p.serviceRequestId}` } : undefined,
    smsBody: 'Your Nigam Care service is complete. Please rate your experience on the app.',
    whatsappBody: `*Service Completed!*\n\nYour service request has been completed successfully.\n\nPlease rate your experience on the Nigam Care app — your feedback helps us improve! `,
  }),
  'claim.approved': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Claim Approved',
    message: `Your claim for "${p.item || 'a part'}" has been approved.`,
    smsBody: `Your claim for "${p.item || 'a part'}" has been approved by Nigam Care.`,
    whatsappBody: `*Claim Approved!*\n\nYour claim for *"${p.item || 'a part'}"* has been approved.\n\nOur team will process it shortly.`,
  }),
  'escalation.raised': (p) => ({
    broadcastRole: 'All',
    type: 'dispatch',
    title: 'Escalation Raised',
    message: p.reason || 'A new escalation has been raised.',
    priority: 'High',
    // Stays in-app on purpose. Role-wide push exists (deliverBroadcastPush) but
    // is reserved for the console's composer, where a human chose the audience:
    // an ops escalation firing a phone alert at every user on the platform is
    // not what "raise an escalation" should mean.
  }),
  // Sent through emitToBrand, one copy per user of the brand the claim belongs
  // to. It used to go to the whole Brands broadcast role, so every brand saw
  // every other brand's claims.
  'brand.warranty_claim': (p) => ({
    recipient: p.user,
    type: 'dispatch',
    title: 'Brand Warranty Claim',
    message: p.reason || 'A new Brand Warranty claim has been raised.',
    priority: 'High',
  }),
  // ── Partner warranty claims (docs/partner-warranty) ──
  // The claim routes pass `cta` (from claimLinks) so each app opens its own
  // screen; templates only own the wording.
  'brand.contact_requested':p=>({recipient:p.user,type:'claims',title:'Customer contact requested',message:`Contact the customer for ${p.humanId}: ${p.reason}`,priority:'Medium',cta:p.cta}),
  'brand.ticket_assigned': p => ({ recipient:p.user,type:'claims',title:'Ticket assigned to you',message:`You are responsible for ticket ${p.humanId}.`,priority:'Medium',cta:p.cta }),
  'warranty.claim_submitted': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Warranty Claim Submitted',
    message: `Your ${p.brandName} ${p.productName} claim ${p.humanId} has been sent to ${p.brandName} for verification.`,
    cta: p.cta,
    priority: 'Medium',
    smsBody: `Nigam Care: warranty claim ${p.humanId} submitted to ${p.brandName}. Track it in the app.`,
    whatsappBody: `*Warranty Claim Submitted*\n\nTicket: *${p.humanId}*\n${p.brandName} · ${p.productName}\n\nWe've sent it to ${p.brandName} for verification. You can track it in the Nigam Care app.`,
  }),
  'warranty.new_claim_brand': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'New Warranty Claim',
    message: `${p.humanId}: ${p.productName} — ${p.issueName} (${p.city || p.pincode}). Awaiting your review.`,
    cta: p.cta,
    priority: 'High',
  }),
  'warranty.new_claim_admin': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'New Partner Warranty Claim',
    message: `${p.humanId}: ${p.brandName} ${p.productName} — ${p.issueName} (${p.city || p.pincode}).`,
    cta: p.cta,
    priority: 'Medium',
  }),
  'warranty.info_requested': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Action Needed on Your Warranty Claim',
    message: `${p.brandName} needs more information for ${p.humanId}: ${p.message}`,
    cta: p.cta,
    priority: 'High',
    smsBody: `Nigam Care: ${p.brandName} needs more information for warranty claim ${p.humanId}. Open the app to respond.`,
    whatsappBody: `*More Information Needed*\n\nTicket: *${p.humanId}*\n${p.brandName} says: "${p.message}"\n\nPlease open the Nigam Care app to upload it.`,
  }),
  'warranty.claim_approved': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Warranty Claim Approved',
    message: `${p.brandName} approved ${p.humanId}. We're assigning a service partner near you.`,
    cta: p.cta,
    priority: 'High',
    smsBody: `Nigam Care: ${p.brandName} approved warranty claim ${p.humanId}. A service partner will be assigned shortly.`,
    whatsappBody: `*Warranty Claim Approved*\n\nTicket: *${p.humanId}*\n${p.brandName} has approved your claim. We're assigning a service partner near you.`,
  }),
  'warranty.claim_rejected': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Warranty Claim Not Approved',
    message: `${p.brandName} did not approve ${p.humanId}: ${p.reason}`,
    cta: p.cta,
    priority: 'High',
    smsBody: `Nigam Care: ${p.brandName} did not approve warranty claim ${p.humanId}. See the reason in the app.`,
    whatsappBody: `*Warranty Claim Not Approved*\n\nTicket: *${p.humanId}*\nReason from ${p.brandName}: "${p.reason}"`,
  }),
  'warranty.claim_decided_admin': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: `Warranty Claim ${p.decision}`,
    message: `${p.brandName} ${p.decision.toLowerCase()} ${p.humanId}${p.reason ? `: ${p.reason}` : ''}.`,
    cta: p.cta,
    priority: 'Medium',
  }),
  'warranty.allocation_failed': (p) => ({
    recipient: p.user,
    type: 'dispatch',
    title: 'Warranty Job Needs Manual Assignment',
    message: `${p.jobId} (${p.humanId}, ${p.brandName} ${p.productName}, ${p.pincode}): ${p.reason}`,
    cta: p.cta,
    priority: 'High',
  }),
  'warranty.claim_cancelled': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Warranty Claim Cancelled',
    message: `${p.humanId} was cancelled: ${p.reason}`,
    cta: p.cta,
    priority: 'High',
  }),
  'warranty.claim_reopened': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Warranty Claim Reopened',
    message: `${p.humanId} has been reopened${p.forBrand ? ` for review: ${p.reason}` : ' — we\'re on it.'}`,
    cta: p.cta,
    priority: 'Medium',
  }),
  'warranty.claim_escalated': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Warranty Claim Escalated by NCC',
    message: `${p.humanId}: ${p.reason}`,
    cta: p.cta,
    priority: 'High',
  }),
  'warranty.sla_warning_admin': (p) => ({
    recipient: p.user,
    type: 'dispatch',
    title: 'Warranty SLA at 80%',
    message: `${p.humanId} (${p.brandName}): ${p.stageLabel} due ${p.due}.`,
    cta: p.cta,
    priority: 'Medium',
  }),
  'warranty.sla_breach_admin': (p) => ({
    recipient: p.user,
    type: 'dispatch',
    title: 'Warranty SLA Breached',
    message: `${p.humanId} (${p.brandName}): ${p.stageLabel} was due ${p.due}.`,
    cta: p.cta,
    priority: 'High',
  }),
  'warranty.sla_warning_brand': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Warranty Claim Awaiting Your Decision',
    message: `${p.humanId}: please approve or reject before ${p.due}.`,
    cta: p.cta,
    priority: 'High',
  }),
  'warranty.sla_breach_brand': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Approval Deadline Missed — Escalated',
    message: `${p.humanId}: the approval deadline (${p.due}) has passed and NCC has escalated the claim.`,
    cta: p.cta,
    priority: 'High',
  }),
  // Service progress (Phase 10) — one template per audience; `title` names the stage.
  'warranty.progress_customer': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: p.title,
    message: `${p.humanId}${p.detail ? ` — ${p.detail}` : ''}${p.title === 'Service Completed' ? '. Please confirm the service in the app.' : ''}`,
    cta: p.cta,
    priority: p.title === 'Technician On the Way' ? 'High' : 'Medium',
    smsBody: `Nigam Care: ${p.title} for warranty claim ${p.humanId}.${p.detail ? ` ${p.detail}.` : ''}`,
    whatsappBody: `*${p.title}*\n\nTicket: *${p.humanId}*${p.detail ? `\n${p.detail}` : ''}`,
  }),
  'warranty.progress_brand': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: `Claim Update: ${p.title}`,
    message: `${p.humanId}${p.detail ? ` — ${p.detail}` : ''}`,
    cta: p.cta,
    priority: 'Low',
  }),
  'warranty.progress_admin': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: `Warranty: ${p.title}`,
    message: `${p.humanId}${p.detail ? ` — ${p.detail}` : ''}`,
    cta: p.cta,
    priority: 'Low',
  }),
  'warranty.webhook_failed': (p) => ({
    recipient: p.user,
    type: 'dispatch',
    title: 'Brand Webhook Delivery Failed',
    message: `${p.brandName}: ${p.type} could not be delivered after ${p.attempts} attempts (${p.error}).`,
    priority: 'Medium',
  }),
  'b2b2c.payout_settled': (p) => ({
    recipient: p.user,
    type: 'payments',
    title: 'Warranty Job Payout Settled',
    message: `NCC settled ₹${p.amount} for ${p.jobs} partner-warranty job(s). Reference: ${p.reference}.`,
    cta: p.cta,
    priority: 'Medium',
    smsBody: `Nigam Care: Rs.${p.amount} settled for ${p.jobs} warranty job(s). Ref ${p.reference}.`,
  }),
  'payout.update': (p) => ({
    recipient: p.user,
    type: 'payments',
    title: p.title || 'Payout Update',
    message: p.message || 'There is an update on your payout.',
    cta: p.cta || { label: 'View Earnings', route: '/service-provider/recent-earnings' },
    priority: 'Medium',
    dedupeKey: p.dedupeKey,
  }),
  // To SUPER ADMINS: a partner submitted a wallet withdrawal request.
  'payout.admin': (p) => ({
    recipient: p.user,
    type: 'payments',
    title: p.title || 'New Partner Withdrawal Request',
    message: p.message || 'A partner requested a wallet withdrawal.',
    cta: p.cta || { label: 'Review Payouts', route: '/super-admin/partner-payouts' },
    priority: 'High',
  }),
  // To the service partner (client #16). Their app shows a pop-up only while
  // open; these reach the bell, push and SMS too.
  'warranty.job_offered_partner': (p) => ({
    recipient: p.user,
    type: 'jobs',
    title: 'New Warranty Job',
    message: `${p.brandName} ${p.productName} — ${p.issueName}${p.area ? ` in ${p.area}` : ''}. Job ${p.jobId}. Free for the customer; NCC pays you. Respond within 60 seconds.`,
    cta: { label: 'View Job', route: '/service-provider/dashboard' },
    priority: 'High',
    smsBody: `Nigam Care: new warranty job ${p.jobId} (${p.brandName} ${p.productName}${p.area ? `, ${p.area}` : ''}). Open the partner app to accept.`,
  }),
  'warranty.job_withdrawn_partner': (p) => {
    const why = {
      reassigned: 'NCC has given it to another partner',
      cancelled: 'the warranty claim was cancelled',
      hold: 'NCC has put it on hold',
    }[p.kind] || 'NCC has withdrawn it';
    return {
      recipient: p.user,
      type: 'jobs',
      title: p.kind === 'hold' ? 'Warranty Job On Hold' : 'Warranty Job Withdrawn',
      message: `Job ${p.jobId} (${p.brandName} ${p.productName}): ${why}. ${p.kind === 'hold' ? 'Please don\'t visit until NCC resumes it.' : 'You don\'t need to visit.'}`,
      cta: { label: 'My Jobs', route: '/service-provider/dashboard' },
      priority: 'High',
      smsBody: `Nigam Care: warranty job ${p.jobId} — ${why}. ${p.kind === 'hold' ? 'Do not visit until resumed.' : 'No visit needed.'}`,
    };
  },
  'warranty.job_resumed_partner': (p) => ({
    recipient: p.user,
    type: 'jobs',
    title: 'Warranty Job Resumed',
    message: `Job ${p.jobId} (${p.brandName} ${p.productName}) is back on — continue as planned.`,
    cta: { label: 'Open Job', route: '/service-provider/dashboard' },
    priority: 'Medium',
  }),
  'warranty.info_provided': (p) => ({
    recipient: p.user,
    type: 'claims',
    title: 'Customer Sent More Information',
    message: `${p.humanId}: the customer answered your request${p.documentCount ? ` and added ${p.documentCount} document(s)` : ''}.`,
    cta: p.cta,
    priority: 'High',
  }),
  // Fired at the referrer when someone signs up using their code
  // (auth.service.js's signupVerify) — lets them know their code actually
  // got used, and that the bonus landed, without having to go check.
  'referral.code_used': (p) => ({
    recipient: p.referrerId,
    type: 'referral',
    title: 'Your referral code was used! ',
    message: `${p.refereeName || 'Someone'} just signed up using your referral code — ₹${p.bonusAmount} has been credited to your wallet.`,
    cta: { label: 'View Rewards', route: '/rewards-play-zone' },
    smsBody: `${p.refereeName || 'Someone'} signed up using your Nigam Care referral code. ₹${p.bonusAmount} credited to your wallet!`,
    whatsappBody: `*Referral Bonus!*\n\n${p.refereeName || 'Someone'} just signed up using your referral code.\n\n₹${p.bonusAmount} has been credited to your Nigam Care wallet!`,
  }),
};

// ── Channel delivery helpers ──────────────────────────────────────────────────

/**
 * Which preference switches a notification is subject to, derived from its
 * `type`. Extracted so the personal and broadcast paths can't drift apart —
 * an opt-out has to mean the same thing whether the message was addressed to
 * one user or to their whole role.
 */
function classifyType(notification, template) {
  const t = notification.type || '';
  return {
    isPromotional: t === 'promo' || t === 'promotional' || t === 'offer' || Boolean(template?.isPromotional),
    isBookingUpdate: t === 'created' || t === 'assigned' || t === 'status' || t === 'completed' || t === 'payment',
    isSecurityAlert: t === 'security' || t === 'login',
  };
}

/** Does this user's preference doc allow a push of this type? (No doc = yes.) */
function isPushAllowed(prefs, flags) {
  if (prefs?.push === false || prefs?.pushNotifications === false) return false;
  if (flags.isPromotional && prefs?.whatsAppPromo === false && prefs?.emailPromo === false) return false;
  if (flags.isBookingUpdate && prefs?.bookingUpdates === false) return false;
  if (flags.isSecurityAlert && prefs?.securityAlerts === false) return false;
  return true;
}

/**
 * The mirror of isPushAllowed as a Mongo query: preference docs that opt OUT
 * of a push of this type. Fanning out a broadcast can't afford one preference
 * lookup per user, and preferences default to enabled — so we fetch only the
 * (typically small) set of explicit opt-outs and treat everyone else as in.
 */
function pushOptOutQuery(flags) {
  const or = [{ push: false }, { pushNotifications: false }];
  if (flags.isPromotional) or.push({ whatsAppPromo: false, emailPromo: false });
  if (flags.isBookingUpdate) or.push({ bookingUpdates: false });
  if (flags.isSecurityAlert) or.push({ securityAlerts: false });
  return { $or: or };
}

/**
 * Delivers push + SMS + WhatsApp for a personally-addressed notification.
 * Uses Promise.allSettled so any single channel failure never affects others.
 * Never throws — logs errors silently.
 *
 * Push is driven by the notification's own title/message, so it runs for any
 * template. SMS and WhatsApp each require their body on the template — that's
 * how a template opts out of those two channels (ad-hoc admin pushes pass {}).
 */
async function deliverExternal(notification, template, recipientId) {
  if (!recipientId) return; // broadcast notifications have no resolvable recipient

  try {
    const [user, prefs] = await Promise.all([
      User.findById(recipientId).select('phone fcmTokens').lean(),
      NotificationPreference.findOne({ user: recipientId }).lean(),
    ]);
    if (!user) return;

    // Check category preferences
    const flags = classifyType(notification, template);

    const pushEnabled = process.env.NOTIFICATION_PUSH_ENABLED !== 'false' && isPushAllowed(prefs, flags);

    let whatsappEnabled = prefs?.whatsapp !== false && process.env.NOTIFICATION_WHATSAPP_ENABLED !== 'false';
    if (flags.isPromotional && prefs?.whatsAppPromo === false) {
      whatsappEnabled = false;
    }

    let smsEnabled = prefs?.sms !== false && process.env.NOTIFICATION_SMS_ENABLED !== 'false';

    const tasks = [];
    const delivered = (channel,task) => task.then(async result=>{if(result===true)await recordTicketNotification(notification,channel,template.templateKey||'ad_hoc');return result;});

    // ── FCM Push ─────────────────────────────────────────────────────────────
    if (pushEnabled && user.fcmTokens?.length) {
      tasks.push(
        delivered('push',sendPush({
          tokens: user.fcmTokens,
          title: notification.title,
          body: notification.message,
          data: { notificationId: String(notification._id) },
          onStaleTokens: (stale) => {
            User.updateOne(
              { _id: recipientId },
              { $pull: { fcmTokens: { $in: stale } } },
            ).catch((e) => console.error('[push] stale-token prune failed:', e.message));
          },
        })),
      );
    }

    // ── WhatsApp ─────────────────────────────────────────────────────────────
    if (whatsappEnabled && user.phone && template.whatsappBody) {
      tasks.push(delivered('whatsapp',sendWhatsApp({ to: user.phone, body: template.whatsappBody })));
    }

    // ── SMS ──────────────────────────────────────────────────────────────────
    if (smsEnabled && user.phone && template.smsBody) {
      tasks.push(delivered('sms',sendSms({ to: user.phone, body: template.smsBody })));
    }

    if (tasks.length) {
      const results = await Promise.allSettled(tasks);
      results.forEach((r) => {
        if (r.status === 'rejected') {
          console.error('[notifications] external channel error:', r.reason?.message);
        }
      });
    }
  } catch (err) {
    console.error('[notifications] deliverExternal error:', err.message);
  }
}

/**
 * Fan a broadcast out to every device token held by the targeted role.
 *
 * deliverExternal() above can't do this: it resolves a single User document,
 * so a broadcast (recipient: null) fell straight through its guard and sent
 * nothing at all. This walks the audience in pages instead, and never holds
 * the whole token set in memory at once.
 *
 * Never throws — the notification is already saved and socket-delivered by the
 * time this runs, so a Firebase outage must not turn into a failed request.
 *
 * @returns {Promise<{recipients:number, tokens:number, batches:number}>} counts
 *          for logging; also what the tests assert on.
 */
async function deliverBroadcastPush(notification, broadcastRole, template = {}) {
  const stats = { recipients: 0, tokens: 0, batches: 0 };
  if (process.env.NOTIFICATION_PUSH_ENABLED === 'false') return stats;

  try {
    const roleFilter = BROADCAST_ROLE_FILTER[broadcastRole];
    if (roleFilter === undefined) {
      console.error(`[notifications] unknown broadcastRole "${broadcastRole}" — nothing sent`);
      return stats;
    }

    const flags = classifyType(notification, template);

    // One query for the whole audience's opt-outs, not one per user.
    const optOuts = await NotificationPreference.find(pushOptOutQuery(flags)).select('user').lean();
    const optedOut = new Set(optOuts.map((p) => String(p.user)));

    const userQuery = { fcmTokens: { $exists: true, $ne: [] } };
    if (roleFilter) userQuery.role = roleFilter;

    const title = notification.title;
    const body = notification.message;
    const data = { notificationId: String(notification._id), broadcastRole };

    // Stale tokens are pruned once at the end rather than per batch: they come
    // from many different users, so a single updateMany beats N updateOnes.
    const stale = [];

    let batch = [];
    const flush = async () => {
      if (!batch.length) return;
      const tokens = batch;
      batch = [];
      stats.batches += 1;
      stats.tokens += tokens.length;
      await sendPush({ tokens, title, body, data, onStaleTokens: (s) => stale.push(...s) });
    };

    // Paginate by _id rather than skip/limit — a broadcast to a large audience
    // would otherwise re-scan the collection on every page.
    let lastId = null;
    for (;;) {
      const page = await User.find(lastId ? { ...userQuery, _id: { $gt: lastId } } : userQuery)
        .select('_id fcmTokens')
        .sort({ _id: 1 })
        .limit(BROADCAST_USER_PAGE)
        .lean();
      if (!page.length) break;
      lastId = page[page.length - 1]._id;

      for (const user of page) {
        if (optedOut.has(String(user._id))) continue;
        stats.recipients += 1;
        for (const token of user.fcmTokens) {
          batch.push(token);
          if (batch.length >= FCM_MULTICAST_LIMIT) await flush();
        }
      }

      if (page.length < BROADCAST_USER_PAGE) break;
    }
    await flush();

    if (stale.length) {
      await User.updateMany(
        { fcmTokens: { $in: stale } },
        { $pull: { fcmTokens: { $in: stale } } },
      ).catch((e) => console.error('[push] broadcast stale-token prune failed:', e.message));
    }

    return stats;
  } catch (err) {
    console.error('[notifications] deliverBroadcastPush error:', err.message);
    return stats;
  }
}

// A broadcast fan-out is deliberately not awaited by the request that triggers
// it, so tests (and a graceful shutdown) need a way to know when it has landed.
const pendingDeliveries = new Set();

function trackDelivery(promise) {
  pendingDeliveries.add(promise);
  promise.finally(() => pendingDeliveries.delete(promise));
  return promise;
}

/** Resolves once every in-flight fan-out has settled. */
export async function awaitPendingDeliveries() {
  // Looped, not a single allSettled: a settling delivery can spawn another.
  while (pendingDeliveries.size) {
    await Promise.allSettled([...pendingDeliveries]);
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Emit a domain event notification.
 *
 * Never throws — a bug in a notification template, or the DB write failing,
 * must not break the domain action that triggered it (a booking should still
 * succeed even if its confirmation notification fails to write). Callers
 * `await` this for ordering but don't need a try/catch around it.
 *
 * Delivery order:
 *   1. DB write (Notification document)
 *   2. Socket.IO real-time push (in-app)
 *   3. FCM mobile push + WhatsApp + SMS — fired in parallel via Promise.allSettled
 *
 * Broadcast templates (recipient: null) stop after step 2 — see the escalation
 * template. Role-wide device push is the console composer's job, via
 * sendAdHocPush(), where an admin explicitly picked the audience.
 */
export async function emit(event, payload) {
  const template = EVENT_TEMPLATES[event];
  if (!template) {
    console.error(`[notifications] unknown event: ${event}`);
    return null;
  }

  try {
    const data = template(payload);
    data.brand = payload.brand || null;
    data.warrantyClaim = payload.warrantyClaim || payload.meta?.claimId || null;
    data.templateKey=event;
    let notification;
    try{notification=await Notification.create({...data,...(payload.dedupeKey?{dedupeKey:payload.dedupeKey}:{})});}
    catch(e){if(e.code===11000&&payload.dedupeKey)return Notification.findOne({dedupeKey:payload.dedupeKey});throw e;}
    await recordTicketNotification(notification,'in_app',event);

    // Step 2: in-app Socket.IO
    const io = getIO();
    if (io) {
      const json = notification.toJSON();
      if (data.recipient) io.to(`user:${data.recipient}`).emit('notification:new', json);
      if (data.broadcastRole) io.to(`broadcast:${data.broadcastRole}`).emit('notification:new', json);
    }

    // Step 3: external channels — fire-and-forget (non-blocking)
    trackDelivery(deliverExternal(notification, data, data.recipient ? String(data.recipient) : null));

    return notification;
  } catch (err) {
    console.error(`[notifications] failed to emit "${event}":`, err.message);
    return null;
  }
}

/**
 * emit() once per user matching `filter`, with `user` set to each one — for
 * templates addressed to a group that isn't a broadcast audience (one brand's
 * staff, the super-admins). Never throws, same as emit().
 */
async function emitToUsers(event, filter, payload) {
  try {
    const users = await User.find(filter).select('_id').lean();
    await Promise.all(users.map((u) => emit(event, { ...payload, user: u._id })));
    return users.length;
  } catch (err) {
    console.error(`[notifications] failed to fan out "${event}":`, err.message);
    return 0;
  }
}

const BRAND_EVENT_PERMISSION = Object.freeze({
  'brand.warranty_claim': 'tickets:view',
  'warranty.new_claim_brand': 'tickets:view',
  'warranty.info_provided': 'tickets:view',
  'warranty.progress_brand': 'tickets:view',
  'warranty.claim_cancelled': 'tickets:view',
  'warranty.claim_reopened': 'tickets:view',
  'warranty.claim_escalated': 'escalations:view',
  'warranty.sla_warning_brand': 'escalations:view',
  'warranty.sla_breach_brand': 'escalations:view',
});

/** Notify active, authorized users of exactly one partner brand. */
export async function emitToBrand(event, brandId, payload, { permission = BRAND_EVENT_PERMISSION[event] } = {}) {
  const value = brandId?._id || brandId;
  if (!mongoose.isObjectIdOrHexString(value)) {
    console.error(`[notifications] refused brand fan-out "${event}": brandId must be an ObjectId`);
    return 0;
  }
  const brand = new mongoose.Types.ObjectId(String(value));
  try {
    const users = await User.find({ role: ROLES.BRAND_ADMIN, brand, status: 'Active' }).select('_id').lean();
    const authorized = permission
      ? (await Promise.all(users.map(async (user) => ({ user, access: await loadBrandAccess(user._id) }))))
        .filter(({ access }) => access?.brand === String(brand) && access.permissions.has(permission))
        .map(({ user }) => user)
      : users;
    await Promise.all(authorized.map((user) => emit(event, { ...payload, brand, user: user._id })));
    return authorized.length;
  } catch (err) {
    console.error(`[notifications] failed to fan out "${event}":`, err.message);
    return 0;
  }
}

/** Notify every super-admin. */
export function emitToAdmins(event, payload) {
  return emitToUsers(event, { role: ROLES.SUPER_ADMIN }, payload);
}

// ── Admin ad-hoc dispatch ─────────────────────────────────────────────────────
// The super-admin console composes one-off messages (service provider approval, a
// campaign blast) that map to no domain event, so they carry their own copy
// instead of going through EVENT_TEMPLATES. Delivery reuses the same plumbing
// as emit() — DB write, Socket.IO, then FCM via deliverExternal.

/**
 * Send an ad-hoc push to one user or to a whole role.
 * Unlike emit(), this throws — an admin pressing "send" gets a real error back
 * rather than a silent no-op.
 */
export async function sendAdHocPush({
  recipientId,
  brand,
  warrantyClaim,
  broadcastRole,
  title,
  body,
  type = 'provider',
  priority = 'Medium',
  cta,
  channels,
}) {
  if (!recipientId && !broadcastRole) {
    throw new ApiError(400, 'Either recipientId or broadcastRole is required');
  }
  if (recipientId && broadcastRole) {
    throw new ApiError(400, 'Provide recipientId or broadcastRole, not both');
  }

  if (recipientId) {
    const exists = await User.exists({ _id: recipientId });
    if (!exists) throw new ApiError(404, 'Recipient not found');
  }

  const notification = await Notification.create({
    recipient: recipientId || null,
    brand: brand || null,
    warrantyClaim: warrantyClaim || null,
    broadcastRole: broadcastRole || null,
    type,
    title,
    message: body,
    priority,
    cta,
  });

  await recordTicketNotification(notification,'in_app','ad_hoc');
  const io = getIO();
  if (io) {
    const json = notification.toJSON();
    if (recipientId) io.to(`user:${recipientId}`).emit('notification:new', json);
    if (broadcastRole) io.to(`broadcast:${broadcastRole}`).emit('notification:new', json);
  }

  // The in-app record above is always written; device push is opt-out. An
  // "in-app only" dispatch is a real choice in the composer — an announcement
  // worth showing in the app without buzzing every phone on the platform.
  if (channels && !channels.includes('push')) {
    return notification;
  }

  // Empty template => push only; SMS/WhatsApp are dispatched by their own endpoint.
  if (recipientId) {
    await deliverExternal(notification, {}, String(recipientId));
  } else {
    // Detached: a broadcast to a large audience is many sequential FCM calls,
    // and the admin who pressed "send" should not wait out the fan-out. Errors
    // are swallowed inside deliverBroadcastPush, so nothing can reject here.
    trackDelivery(
      deliverBroadcastPush(notification, broadcastRole).then((s) =>
        console.info(
          `[notifications] broadcast "${title}" -> ${broadcastRole}: ` +
            `${s.tokens} token(s) across ${s.batches} batch(es), ${s.recipients} recipient(s)`,
        ),
      ),
    );
  }

  return notification;
}

/**
 * Send an ad-hoc transactional SMS. Resolves the destination from an explicit
 * phone number, or from a user id when the console only has the former.
 */
export async function sendAdHocSms({ recipientId, phone, message, templateId }) {
  let to = phone;

  if (!to) {
    if (!recipientId) throw new ApiError(400, 'Either phone or recipientId is required');
    const user = await User.findById(recipientId).select('phone').lean();
    if (!user) throw new ApiError(404, 'Recipient not found');
    to = user.phone;
  }
  if (!to) throw new ApiError(400, 'Recipient has no phone number on record');

  await sendSms({ to, body: message, templateId });

  return { sent: true, to };
}

/**
 * One user's inbox: everything addressed to them personally, plus the
 * broadcasts aimed at their role.
 *
 * Takes the whole user rather than just an id because a broadcast's audience is
 * role-derived. This used to hardcode `broadcastRole: 'All'`, which made every
 * role-targeted broadcast — the console composer's whole purpose — permanently
 * invisible in every inbox.
 */
export async function listNotifications(user, { read, page, limit, sort } = {}) {
  const userId = new mongoose.Types.ObjectId(String(user.id));
  const audiences = broadcastAudiencesForRole(user.role);

  const match = { $or: [{ recipient: userId }, { broadcastRole: { $in: audiences } }] };
  const { skip, limit: lim, page: pg, sort: sortObj } = parsePagination({ page, limit, sort });

  // Aggregation rather than find(): a broadcast's read state for THIS user
  // lives in a receipt row, not on the document, so `read` has to be computed
  // per user before it can be filtered, sorted, or paginated on. Doing it in
  // JS after the fact would page over the wrong set.
  const withReadState = [
    { $match: match },
    {
      $lookup: {
        from: NotificationReceipt.collection.name,
        let: { nid: '$_id' },
        pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$notification', '$$nid'] }, { $eq: ['$user', userId] }] } } }],
        as: 'receipt',
      },
    },
    {
      $addFields: {
        // Personal notifications keep their own flag; a broadcast is read
        // exactly when this user has a receipt for it.
        read: {
          $cond: [{ $ne: ['$recipient', null] }, '$read', { $gt: [{ $size: '$receipt' }, 0] }],
        },
      },
    },
    ...(read !== undefined ? [{ $match: { read } }] : []),
  ];

  const [items, countResult] = await Promise.all([
    Notification.aggregate([
      ...withReadState,
      { $sort: sortObj },
      { $skip: skip },
      { $limit: lim },
      // The toJSON plugin that normally maps _id -> id does not run on
      // aggregation output, so shape it here or the frontend loses every id.
      { $addFields: { id: '$_id' } },
      { $project: { _id: 0, __v: 0, receipt: 0 } },
    ]),
    Notification.aggregate([...withReadState, { $count: 'total' }]),
  ]);

  const total = countResult[0]?.total || 0;
  return { items, meta: paginationMeta({ page: pg, limit: lim, total }) };
}

/**
 * One notification the user is entitled to see — their own, or a broadcast
 * aimed at their role.
 */
export async function getNotification(user, id) {
  const notification = await Notification.findById(id);
  if (!notification) throw new ApiError(404, 'Notification not found');

  const isOwn = notification.recipient && String(notification.recipient) === user.id;
  // Not merely "is a broadcast": a broadcast aimed at ServiceProviders is not a
  // customer's to read. Before role targeting meant anything this check was
  // Boolean(broadcastRole), which let any user open any broadcast by id.
  const isMyBroadcast =
    Boolean(notification.broadcastRole) &&
    broadcastAudiencesForRole(user.role).includes(notification.broadcastRole);
  if (!isOwn && !isMyBroadcast) throw new ApiError(403, 'Not authorized to view this notification');

  return notification;
}

/**
 * Mark one notification read for this user.
 *
 * A personal notification flips its own `read` flag. A broadcast writes a
 * receipt instead — flipping the shared flag would mark the message read for
 * every recipient at once, which is why this used to reject broadcasts with a
 * 400 rather than mishandle them.
 */
export async function markRead(user, id) {
  const notification = await Notification.findById(id);
  if (!notification) throw new ApiError(404, 'Notification not found');

  if (notification.recipient) {
    if (String(notification.recipient) !== user.id) {
      throw new ApiError(403, 'Not authorized to update this notification');
    }
    notification.read = true;
    await notification.save();
    return { ...notification.toJSON(), read: true };
  }

  if (!broadcastAudiencesForRole(user.role).includes(notification.broadcastRole)) {
    throw new ApiError(403, 'Not authorized to update this notification');
  }

  // Upsert: re-reading an already-read broadcast is a no-op, not a duplicate
  // row and not an E11000 against the unique (user, notification) index.
  await NotificationReceipt.updateOne(
    { user: user.id, notification: notification._id },
    { $setOnInsert: { readAt: new Date() } },
    { upsert: true },
  );

  // The document's own `read` flag is meaningless for a broadcast — report the
  // per-user truth the inbox will now show.
  return { ...notification.toJSON(), read: true };
}

/**
 * Clear this user's whole inbox: their personal notifications by flag, and
 * every broadcast aimed at their role by receipt.
 */
export async function markAllRead(user) {
  const audiences = broadcastAudiencesForRole(user.role);

  const [, unreadBroadcasts] = await Promise.all([
    Notification.updateMany({ recipient: user.id, read: false }, { read: true }),
    // Only broadcasts with no receipt yet — insertMany below would otherwise
    // collide with the unique index on every already-read one.
    Notification.aggregate([
      { $match: { broadcastRole: { $in: audiences } } },
      {
        $lookup: {
          from: NotificationReceipt.collection.name,
          let: { nid: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$notification', '$$nid'] },
                    { $eq: ['$user', new mongoose.Types.ObjectId(String(user.id))] },
                  ],
                },
              },
            },
          ],
          as: 'receipt',
        },
      },
      { $match: { receipt: { $size: 0 } } },
      { $project: { _id: 1 } },
    ]),
  ]);

  if (unreadBroadcasts.length) {
    const now = new Date();
    await NotificationReceipt.insertMany(
      unreadBroadcasts.map((b) => ({ user: user.id, notification: b._id, readAt: now })),
      // A receipt written concurrently by markRead() must not fail the batch.
      { ordered: false },
    ).catch((err) => {
      if (err?.code !== 11000) throw err;
    });
  }
}

/**
 * The super-admin console's broadcast history — every role-wide notification
 * ever composed, newest first. Distinct from listNotifications, which is a
 * single user's inbox.
 */
export async function listBroadcasts({ page, limit } = {}) {
  const { skip, limit: lim, page: pg, sort } = parsePagination({ page, limit, sort: '-createdAt' });
  const [items, total] = await Promise.all([
    Notification.find({ broadcastRole: { $ne: null } }).sort(sort).skip(skip).limit(lim),
    Notification.countDocuments({ broadcastRole: { $ne: null } }),
  ]);
  return { items, meta: paginationMeta({ page: pg, limit: lim, total }) };
}

/**
 * Reach stats for the console's notification composer. Only what is actually
 * recorded: how many accounts hold a live FCM token, and how many broadcasts
 * have been sent. Delivery/open rates would need per-message receipts from FCM,
 * which nothing here stores.
 */
export async function getPushStats({ broadcastRole } = {}) {
  const roleFilter = broadcastRole ? BROADCAST_ROLE_FILTER[broadcastRole] : null;
  if (broadcastRole && roleFilter === undefined) {
    throw new ApiError(400, `Unknown broadcast audience "${broadcastRole}"`);
  }

  const withTokens = { fcmTokens: { $exists: true, $ne: [] } };
  if (roleFilter) withTokens.role = roleFilter;

  // Reach has to mean what the fan-out will actually do, so it applies the same
  // opt-out rule — a user who turned push off is not reachable, and counting
  // them would tell the admin this will land on more phones than it will.
  // Previewed as a promo, which is what the composer sends.
  const optOuts = await NotificationPreference.find(
    pushOptOutQuery(classifyType({ type: 'promo' }, {})),
  ).select('user').lean();
  const reachable = optOuts.length
    ? { ...withTokens, _id: { $nin: optOuts.map((p) => p.user) } }
    : withTokens;

  const [devices, deviceHolders, audience, broadcasts] = await Promise.all([
    User.aggregate([
      { $match: reachable },
      { $group: { _id: null, total: { $sum: { $size: '$fcmTokens' } } } },
    ]),
    User.countDocuments(reachable),
    // Everyone in the audience, whether or not they can be pushed to — the
    // difference between this and deviceHolders is the honest "not reachable".
    User.countDocuments(roleFilter ? { role: roleFilter } : {}),
    Notification.countDocuments({ broadcastRole: { $ne: null } }),
  ]);

  return {
    activeDevices: devices[0]?.total || 0,
    deviceHolders,
    audience,
    broadcasts,
    broadcastRole: broadcastRole || null,
  };
}
