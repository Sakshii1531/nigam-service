// Central place for cross-module enums/constants so modules don't duplicate magic strings.
// See BACKEND_CONTEXT.md for the full domain reasoning behind each of these.

export const ROLES = Object.freeze({
  CUSTOMER: 'customer',
  SERVICE_PROVIDER: 'service_provider',
  BRAND_ADMIN: 'brand_admin',
  SUPER_ADMIN: 'super_admin',
  // Area Service Manager — oversees the service providers in one zone (City).
  // Provisioned by super-admin (asm.service.js's createAsm), not self-registered.
  ASM: 'asm',
  // Calls registered partners and helps them finish E-KYC. Works inside the
  // super-admin panel, limited to onboarding; cannot verify or approve.
  ONBOARDING_EXECUTIVE: 'onboarding_executive',
  // Internal office staff / sub-admin assigned a custom platform role.
  // Access is strictly limited to that role's <pageKey>:view / :manage keys.
  SUB_ADMIN: 'sub_admin',
});

// The audiences the super-admin console's broadcast composer can target, and
// the User.role each one selects ('All' = every role, no filter).
//
// Lives here rather than in the notifications module because three separate
// layers have to agree on who "ServiceProviders" means: the push fan-out, the inbox
// query, and the socket room a connection joins. They drifted before — the
// socket layer only ever joined 'broadcast:All', so a role-targeted broadcast
// was emitted into an empty room.
export const BROADCAST_AUDIENCES = Object.freeze({
  ALL: 'All',
  SERVICE_PROVIDERS: 'ServiceProviders',
  BRANDS: 'Brands',
  CUSTOMERS: 'Customers',
});

export const BROADCAST_ROLE_FILTER = Object.freeze({
  [BROADCAST_AUDIENCES.ALL]: null,
  [BROADCAST_AUDIENCES.SERVICE_PROVIDERS]: ROLES.SERVICE_PROVIDER,
  [BROADCAST_AUDIENCES.BRANDS]: ROLES.BRAND_ADMIN,
  [BROADCAST_AUDIENCES.CUSTOMERS]: ROLES.CUSTOMER,
});

/**
 * The role-specific broadcast audience a user belongs to, or null if they have
 * none. super_admin has no audience of its own — there is no "Admins" target in
 * the composer — so an admin only ever receives platform-wide ('All') broadcasts.
 */
export function broadcastAudienceForRole(role) {
  switch (role) {
    case ROLES.SERVICE_PROVIDER:
      return BROADCAST_AUDIENCES.SERVICE_PROVIDERS;
    case ROLES.BRAND_ADMIN:
      return BROADCAST_AUDIENCES.BRANDS;
    case ROLES.CUSTOMER:
      return BROADCAST_AUDIENCES.CUSTOMERS;
    default:
      return null;
  }
}

/** Every broadcast audience a user of this role should receive. */
export function broadcastAudiencesForRole(role) {
  const own = broadcastAudienceForRole(role);
  return own ? [BROADCAST_AUDIENCES.ALL, own] : [BROADCAST_AUDIENCES.ALL];
}

// Human-readable ID prefixes the frontend already assumes — preserve these exactly
// so the existing UI needs no changes once wired to real data (BACKEND_CONTEXT.md §7.2).
export const ID_PREFIXES = Object.freeze({
  BOOKING: 'NCC', // NCC-YYMMDD-####
  WARRANTY_TICKET: 'NCCW', // NCCW-{current year}-###### — partner warranty claim (docs/partner-warranty)
  SERVICE_JOB: 'NCCJ', // NCCJ-{current year}-###### — Service Job created from an approved warranty claim
  EXTENDED_WARRANTY: 'NCCEW', // NCCEW######
  AMC: 'NCCAMC', // NCCAMC####
  ORDER: 'NCCO', // NCCO######
  SERVICE_REQUEST: 'SR', // SR-####
  BRAND_INVOICE: 'BINV',
  INVOICE: 'INV', // INV-YYYY-###
  CLAIM: 'NC', // NC#####
  AMC_RECORD: 'AMC', // AMC-####
  EXCHANGE: 'EX', // EX-####
  REPLACEMENT: 'RPL', // RPL-###
  RETURN: 'RET', // RET-####
  PART_REQUEST: 'PR', // PR-####
  SKU: 'SKU', // SKU-####
  REVIEW: 'REV', // REV-###
  DOCUMENT: 'DOC', // DOC-###
  GUIDE: 'GD', // GD-###
  COURSE: 'CRS', // CRS-###
  CERTIFICATE: 'NCC-CERT', // NCC-CERT-YYYY-######
  APPLICATION: 'NCC-APP', // NCC-APP-YYYY-###### — service partner application
  SERVICE_PROVIDER: 'PROV', // PROV-###
  CUSTOMER: 'CUST', // CUST-###
  VERIFICATION: 'VR', // VR-####
  JOB: 'JOB', // JOB-xxx
  BENEFIT_CLAIM: 'NCCB', // NCCB-{current year}-###### — partner benefit claim (Partner Growth & Welfare)
  STOCK_ORDER: 'STK', // STK-YYYY-###### — partner spare-parts stock order
});

export const SERVICE_REQUEST_STATUS = Object.freeze([
  'New',
  'Assigned',
  'Engineer Accepted',
  'Visit Scheduled',
  'Engineer Reached',
  'Diagnosis Done',
  'Spare Required',
  'Spare Ordered',
  'Spare Received',
  'Repair Completed',
  'Customer Confirmation',
  'Closed',
  'Customer NA',
  'Reschedule',
  'Cancelled',
]);

// Service provider job state machine (BACKEND_CONTEXT.md §4.3), mirrors ActiveJob.jsx.
// 'awaitingpayment' added post-Phase-15 for the real Razorpay Checkout flow —
// billing -> completed directly still exists for Cash / already-covered ($0)
// jobs, which never touch a gateway at all (see job.service.js's collectPayment).
export const JOB_STEPS = Object.freeze([
  'idle',
  'details',
  'assigned',
  'ontheway',
  'inspection',
  'spareapproval',
  'revisit_scheduled',
  'revisit_ontheway',
  'revisit_arrived',
  'revisit_complete',
  'revisit_billing',
  'revisit_payment',
  'repaircomplete',
  'billing',
  'awaitingpayment',
  'completed',
  // Terminal: the customer rejected a requested spare part, ending the job —
  // see booking.service.js's respondToPartRequest. Re-raising a rejected part
  // (booking.service.js's reRaisePartRequest) moves it back to
  // 'completed_pending', the step it was parked at before the rejection.
  'cancelled',
]);

export const JOB_REVISIT_STEPS = Object.freeze([
  'revisit_scheduled',
  'revisit_ontheway',
  'revisit_arrived',
  'revisit_complete',
  'spare_part_required',
  'completed_pending',
  'cancellation_summary',
  'unable_to_fix_summary',
  'revisit_billing',
  'revisit_payment',
  'revisit_otp',
]);

// Format spec per human-readable ID prefix, keyed by the prefix STRING itself (not the
// ID_PREFIXES constant name) so idGenerator can look one up from just the prefix a model
// was configured with. `digits` = zero-padded sequence length; `dateSegment` = null (no
// reset) | 'YYYY' (resets yearly) | 'YYMMDD' (resets daily) — matches the exact formats
// the frontend already assumes (BACKEND_CONTEXT.md §7.2).
export const ID_SCHEMES = Object.freeze({
  [ID_PREFIXES.BRAND_INVOICE]: { digits: 6, dateSegment: 'YYYY', separator: '-' },
  [ID_PREFIXES.BENEFIT_CLAIM]: { digits: 6, dateSegment: 'YYYY', separator: '-' },
  [ID_PREFIXES.STOCK_ORDER]: { digits: 6, dateSegment: 'YYYY', separator: '-' },
  [ID_PREFIXES.BOOKING]: { digits: 4, dateSegment: 'YYMMDD', separator: '-' },
  [ID_PREFIXES.WARRANTY_TICKET]: { digits: 6, dateSegment: 'YYYY', separator: '-' },
  [ID_PREFIXES.SERVICE_JOB]: { digits: 6, dateSegment: 'YYYY', separator: '-' },
  [ID_PREFIXES.EXTENDED_WARRANTY]: { digits: 6, dateSegment: null, separator: '' },
  [ID_PREFIXES.AMC]: { digits: 4, dateSegment: null, separator: '' },
  [ID_PREFIXES.ORDER]: { digits: 6, dateSegment: null, separator: '' },
  [ID_PREFIXES.SERVICE_REQUEST]: { digits: 4, dateSegment: null, separator: '-' },
  [ID_PREFIXES.INVOICE]: { digits: 3, dateSegment: 'YYYY', separator: '-' },
  [ID_PREFIXES.CLAIM]: { digits: 5, dateSegment: null, separator: '' },
  [ID_PREFIXES.AMC_RECORD]: { digits: 4, dateSegment: null, separator: '-' },
  [ID_PREFIXES.EXCHANGE]: { digits: 4, dateSegment: null, separator: '-' },
  [ID_PREFIXES.REPLACEMENT]: { digits: 3, dateSegment: null, separator: '-' },
  [ID_PREFIXES.RETURN]: { digits: 4, dateSegment: null, separator: '-' },
  [ID_PREFIXES.PART_REQUEST]: { digits: 4, dateSegment: null, separator: '-' },
  [ID_PREFIXES.SKU]: { digits: 4, dateSegment: null, separator: '-' },
  [ID_PREFIXES.REVIEW]: { digits: 3, dateSegment: null, separator: '-' },
  [ID_PREFIXES.DOCUMENT]: { digits: 3, dateSegment: null, separator: '-' },
  [ID_PREFIXES.GUIDE]: { digits: 3, dateSegment: null, separator: '-' },
  [ID_PREFIXES.COURSE]: { digits: 3, dateSegment: null, separator: '-' },
  [ID_PREFIXES.CERTIFICATE]: { digits: 6, dateSegment: 'YYYY', separator: '-' },
  [ID_PREFIXES.APPLICATION]: { digits: 6, dateSegment: 'YYYY', separator: '-' },
  [ID_PREFIXES.SERVICE_PROVIDER]: { digits: 3, dateSegment: null, separator: '-' },
  [ID_PREFIXES.CUSTOMER]: { digits: 3, dateSegment: null, separator: '-' },
  [ID_PREFIXES.VERIFICATION]: { digits: 4, dateSegment: null, separator: '-' },
  [ID_PREFIXES.JOB]: { digits: 4, dateSegment: null, separator: '-' },
});

// Allowed next-statuses per current ServiceRequest.status — server-side transition
// validation (Phase 4 exit criterion), not the client-trusted enum the frontend
// mock UI uses. Terminal states (Closed, Cancelled) have no outgoing edges.
export const SERVICE_REQUEST_TRANSITIONS = Object.freeze({
  New: ['Assigned', 'Cancelled'],
  // 'New' is how a service provider's rejection returns the request to the pool so
  // the engine can offer it to somebody else.
  Assigned: ['Engineer Accepted', 'Customer NA', 'Cancelled', 'New'],
  'Engineer Accepted': ['Visit Scheduled', 'Reschedule', 'Cancelled'],
  'Visit Scheduled': ['Engineer Reached', 'Reschedule', 'Customer NA', 'Cancelled'],
  // 'Repair Completed' direct: on a return visit the service provider arrives with
  // the approved part and finishes the job — the diagnosis was done on the
  // first visit, so requiring it again stranded every rescheduled request at
  // 'Engineer Reached' and payment could never be collected.
  'Engineer Reached': ['Diagnosis Done', 'Repair Completed', 'Customer Confirmation', 'Customer NA', 'Spare Required'],
  'Diagnosis Done': ['Spare Required', 'Repair Completed', 'Spare Ordered', 'Customer Confirmation'],
  'Spare Required': ['Spare Ordered', 'Spare Received', 'Cancelled'],
  'Spare Ordered': ['Spare Received', 'Visit Scheduled', 'Cancelled'],
  'Spare Received': ['Visit Scheduled', 'Repair Completed', 'Engineer Reached', 'Customer Confirmation'],
  'Repair Completed': ['Customer Confirmation', 'Closed'],
  'Customer Confirmation': ['Closed'],
  'Customer NA': ['Visit Scheduled', 'Reschedule', 'Cancelled'],
  Reschedule: ['Visit Scheduled', 'Cancelled'],
  Cancelled: [],
  Closed: [],
});

// Allowed next-steps per current Job.activeStep — same server-side-validation
// reasoning as SERVICE_REQUEST_TRANSITIONS. Supports revisit sub-flow after spare approval.
export const JOB_STEP_TRANSITIONS = Object.freeze({
  idle: ['details', 'assigned'],
  details: ['assigned'],
  assigned: ['ontheway'],
  ontheway: ['inspection'],
  inspection: ['spareapproval', 'repaircomplete', 'spare_part_required', 'completed_pending'],
  spareapproval: ['spareapproval', 'revisit_scheduled', 'repaircomplete', 'spare_part_required', 'completed_pending'],
  spare_part_required: ['completed_pending', 'spare_part_job_details', 'revisit_scheduled', 'inspection'],
  completed_pending: ['spare_part_job_details', 'revisit_scheduled', 'cancelled'],
  spare_part_job_details: ['completed_pending', 'revisit_scheduled'],
  revisit_scheduled: ['revisit_ontheway', 'revisit_arrived', 'revisit_complete', 'completed'],
  revisit_ontheway: ['revisit_arrived', 'revisit_complete', 'completed'],
  revisit_arrived: ['revisit_complete', 'revisit_billing', 'revisit_payment', 'revisit_otp', 'completed'],
  revisit_complete: ['revisit_billing', 'revisit_payment', 'revisit_otp', 'repaircomplete', 'completed'],
  revisit_billing: ['revisit_payment', 'revisit_otp', 'completed', 'awaitingpayment'],
  revisit_payment: ['revisit_otp', 'completed', 'awaitingpayment'],
  revisit_otp: ['completed'],
  repaircomplete: ['billing', 'completed'],
  billing: ['completed', 'awaitingpayment'],
  awaitingpayment: ['completed'],
  completed: [],
  cancelled: ['completed_pending'],
});

export const GST_PERCENT_DEFAULT = 18; // Confirmed flat rate everywhere (user decision) — the frontend's 10% sighting (§9) was mock-data inconsistency, not a second real rate.

export const PAGINATION_DEFAULT = Object.freeze({ page: 1, limit: 20, maxLimit: 100 });
