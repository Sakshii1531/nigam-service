import { Router } from 'express';
import { requireBrandPermissionIfBrand } from '../brand-crm/brandPermission.middleware.js';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole, requireAsmPermission, requireAsmAnyPermission, requireAdminAccess } from '../../middleware/auth.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { ok } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { areaOfUser } from '../super-admin/asmArea.js';
import { resolveStaffArea, staffZoneMatches } from '../super-admin/staffScope.js';
import * as serviceRequestService from './serviceRequest.service.js';
import {
  transitionSchema,
  listServiceRequestsQuerySchema,
  idParamSchema,
  assignSchema,
} from './serviceRequest.validation.js';

export const serviceRequestRouter = Router();
serviceRequestRouter.use(requireAuth);

async function requestingServiceProviderId(reqUser) {
  if (reqUser.role !== ROLES.SERVICE_PROVIDER) return null;
  const serviceProvider = await ServiceProvider.findOne({ user: reqUser.id });
  return serviceProvider ? serviceProvider.id : null;
}

/** An ASM's own zone name (their City doc's name), resolved from their
 * profile — never client-supplied, since this is what canView/canTransition
 * and the list filter use as the actual security boundary. null for a
 * caller with no ASM profile or no city assigned yet (sees nothing, not
 * everything — see zoneMatches below). */
async function resolveAsmZone(reqUser) {
  if (reqUser.role !== ROLES.ASM) return null;
  try {
    const area = await areaOfUser(reqUser.id);
    return area?.names.length ? area.names : null;
  } catch {
    return null;
  }
}

/** Same loose case-insensitive match assignmentEngine.js's territory
 * restriction uses — zone is free text (ServiceRequest.zone: String, not a
 * City ref), so an exact string match would miss legitimate casing/spacing
 * variance between how it got typed in at booking time and the City doc's
 * canonical name. */
function zoneMatches(requestZone, asmZones) {
  if (!requestZone || !asmZones?.length) return false;
  const a = requestZone.trim().toLowerCase();
  // Every city in the manager's area: the base city and each zone.
  return asmZones.some((zone) => {
    const b = zone.trim().toLowerCase();
    return a === b || a.includes(b) || b.includes(a);
  });
}

function isBrandMatch(serviceRequest, reqUser) {
  return Boolean(reqUser.brand) && serviceRequest.brand && String(serviceRequest.brand) === reqUser.brand;
}

/** brand_admin is scoped to their own req.user.brand — a request with no brand
 * (or a different brand) set is invisible to them, same as another customer's
 * request is invisible to a customer. super_admin is the only role with no
 * forced filter. Customers and service providers can both *view* their own request,
 * but (see canTransition below) only the service provider may change its status.
 * An ASM can view (not drive the status of — that's the assigned service
 * provider's job) whatever falls in their own zone. */
function canView(serviceRequest, reqUser, serviceProviderId, asmZone, staffArea = null) {
  if (reqUser.role === ROLES.SUPER_ADMIN) return true;
  if (reqUser.role === ROLES.SUB_ADMIN) {
    const perms = reqUser.permissions || [];
    const hasAccess = ['requests:view', 'requests:manage', 'assignment:view', 'assignment:manage'].some((k) => perms.includes(k));
    if (!hasAccess) return false;
    return staffZoneMatches(serviceRequest.zone, staffArea);
  }
  if (reqUser.role === ROLES.BRAND_ADMIN) return isBrandMatch(serviceRequest, reqUser);
  if (reqUser.role === ROLES.CUSTOMER) return String(serviceRequest.user) === reqUser.id;
  if (reqUser.role === ROLES.SERVICE_PROVIDER) return serviceProviderId && String(serviceRequest.serviceProvider) === serviceProviderId;
  if (reqUser.role === ROLES.ASM) return zoneMatches(serviceRequest.zone, asmZone);
  return false;
}

/** Deliberately narrower than canView: a customer can see their own request but
 * never drive its status — only the assigned service provider or an admin can. */
function canTransition(serviceRequest, reqUser, serviceProviderId) {
  if (reqUser.role === ROLES.SUPER_ADMIN) return true;
  if (reqUser.role === ROLES.BRAND_ADMIN) return isBrandMatch(serviceRequest, reqUser);
  if (reqUser.role === ROLES.SERVICE_PROVIDER) return serviceProviderId && String(serviceRequest.serviceProvider) === serviceProviderId;
  return false;
}

// An area manager needs the bookings module (view, or assign which includes seeing them).
const asmSeesBookings = requireAsmAnyPermission('bookings:view', 'bookings:assign');
const staffSeesBookings = requireAdminAccess(['requests', 'assignment'], { action: 'view' });
serviceRequestRouter.get('/', requireBrandPermissionIfBrand('tickets:view'), asmSeesBookings, staffSeesBookings, validate(listServiceRequestsQuerySchema, 'query'), async (req, res, next) => {
  try {
    const filters = { ...req.query };
    if (req.user.role === ROLES.CUSTOMER) filters.user = req.user.id;
    else if (req.user.role === ROLES.SERVICE_PROVIDER) filters.serviceProvider = await requestingServiceProviderId(req.user);
    else if (req.user.role === ROLES.BRAND_ADMIN) {filters.brand = req.user.brand;filters.ticketOnly=true;}
    else if (req.user.role === ROLES.ASM) filters.zone = (await resolveAsmZone(req.user)) || '__no-zone-assigned__';
    else if (req.user.role === ROLES.SUB_ADMIN) {
      const staffArea = await resolveStaffArea(req.user);
      if (staffArea) {
        const names = [...staffArea.names, ...(staffArea.states || [])];
        filters.zone = names.length ? names : '__no-zone-assigned__';
      }
    }
    // super_admin: no forced filter, can see everything.

    const { items, meta } = await serviceRequestService.listServiceRequests(filters);
    ok(res, items, meta);
  } catch (err) {
    next(err);
  }
});

// No POST /: a brand no longer files a ServiceRequest directly. A complaint is
// a Brand CRM ticket (partner-warranty/ticketIntake.createTicket); its
// ServiceRequest — the NCC job — is created only when the ticket is approved
// (docs/brand-crm README D4).

serviceRequestRouter.get('/:id', requireBrandPermissionIfBrand('tickets:view'), asmSeesBookings, staffSeesBookings, validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    const serviceRequest = await serviceRequestService.getServiceRequest(req.params.id);
    const serviceProviderId = await requestingServiceProviderId(req.user);
    const asmZone = await resolveAsmZone(req.user);
    const staffArea = req.user.role === ROLES.SUB_ADMIN ? await resolveStaffArea(req.user) : null;
    if (!canView(serviceRequest, req.user, serviceProviderId, asmZone, staffArea)) throw new ApiError(403, 'Not authorized to view this request');
    ok(res, await serviceRequestService.getServiceRequestDetail(req.params.id));
  } catch (err) {
    next(err);
  }
});

serviceRequestRouter.patch(
  '/:id/status',
  requireBrandPermissionIfBrand('tickets:edit'),
  validate(idParamSchema, 'params'),
  validate(transitionSchema),
  async (req, res, next) => {
    try {
      const existing = await serviceRequestService.getServiceRequest(req.params.id);
      const serviceProviderId = await requestingServiceProviderId(req.user);
      if (!canTransition(existing, req.user, serviceProviderId)) throw new ApiError(403, 'Not authorized to update this request');

      const updated = await serviceRequestService.transitionStatus(req.params.id, req.body.status, {
        description: req.body.description,
      });
      ok(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

/** An ASM's Job Assignment console is scoped to their own zone the same way
 * their view of the list/detail is — reusing that same 404-not-403 pattern
 * (adminServiceProvider.service.js's findOr404) so probing an id outside
 * their zone can't distinguish "not mine" from "doesn't exist". No-op for
 * every other role, which is already gated by requireRole above it. */
async function assertAsmOwnsRequest(req) {
  if (req.user.role === ROLES.ASM) {
    const serviceRequest = await serviceRequestService.getServiceRequest(req.params.id);
    const asmZone = await resolveAsmZone(req.user);
    if (!zoneMatches(serviceRequest.zone, asmZone)) throw new ApiError(404, 'Service request not found');
    return;
  }
  if (req.user.role === ROLES.SUB_ADMIN) {
    const staffArea = await resolveStaffArea(req.user);
    if (!staffArea) return;
    const serviceRequest = await serviceRequestService.getServiceRequest(req.params.id);
    if (!staffZoneMatches(serviceRequest.zone, staffArea)) throw new ApiError(404, 'Service request not found');
  }
}

serviceRequestRouter.get(
  '/:id/service-provider-suggestions',
  requireRole(ROLES.SUPER_ADMIN, ROLES.ASM, ROLES.SUB_ADMIN),
  requireAsmPermission('bookings:assign'),
  requireAdminAccess(['assignment', 'requests'], { action: 'view' }),
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      await assertAsmOwnsRequest(req);
      ok(res, await serviceRequestService.suggestServiceProviders(req.params.id));
    } catch (err) {
      next(err);
    }
  },
);

// Why each partner can or can't take this request, and when it auto-cancels.
serviceRequestRouter.get(
  '/:id/assignment-check',
  requireRole(ROLES.SUPER_ADMIN, ROLES.ASM, ROLES.SUB_ADMIN),
  requireAsmPermission('bookings:assign'),
  requireAdminAccess(['assignment', 'requests'], { action: 'view' }),
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      await assertAsmOwnsRequest(req);
      ok(res, await serviceRequestService.assignmentCheck(req.params.id));
    } catch (err) {
      next(err);
    }
  },
);

serviceRequestRouter.patch(
  '/:id/assign',
  requireRole(ROLES.SUPER_ADMIN, ROLES.ASM, ROLES.SUB_ADMIN),
  requireAsmPermission('bookings:assign'),
  requireAdminAccess(['assignment', 'requests'], { action: 'manage' }),
  validate(idParamSchema, 'params'),
  validate(assignSchema),
  async (req, res, next) => {
    try {
      await assertAsmOwnsRequest(req);
      ok(res, await serviceRequestService.assignServiceProvider(req.params.id, req.body.serviceProvider));
    } catch (err) {
      next(err);
    }
  },
);
