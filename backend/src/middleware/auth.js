import { verifyAccessToken } from '../modules/auth/tokens.js';
import { ApiError } from './errorHandler.js';
import { auditContext } from '../modules/shared/auditContext.js';
import { loadStaffAccess } from '../modules/super-admin/staffScope.js';

/** Verifies the JWT access token and attaches req.user.
 * For `sub_admin` staff accounts, permissions & geo-scope are loaded live from
 * MongoDB (matching brand_admin's live model) so role updates, revocations, or
 * account suspensions apply immediately on the very next request — zero 15-min
 * stale JWT window. All other roles remain stateless (zero extra DB hit). */
export async function requireAuth(req, res, next) {
  let token = '';
  const header = req.headers.authorization || '';
  const [scheme, parsedToken] = header.split(' ');
  
  if (scheme === 'Bearer' && parsedToken) {
    token = parsedToken;
  } else if (req.query.token) {
    token = req.query.token;
  }

  if (!token) {
    return next(new ApiError(401, 'Missing or malformed Authorization header or token query parameter'));
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (_err) {
    return next(new ApiError(401, 'Invalid or expired access token'));
  }

  if (payload.role === 'sub_admin') {
    try {
      const live = await loadStaffAccess(payload.sub);
      if (!live) {
        return next(new ApiError(401, 'Staff account is inactive or no longer authorized'));
      }
      req.user = {
        id: payload.sub,
        role: payload.role,
        brand: payload.brand,
        permissions: live.permissions,
        roles: live.roles,
        department: live.department,
        designation: live.designation,
        scopeType: live.scopeType,
        states: live.states,
        zones: live.zones,
        mustChangePassword: live.mustChangePassword,
      };
      return next();
    } catch (err) {
      return next(err);
    }
  }

  req.user = { id: payload.sub, role: payload.role, brand: payload.brand, permissions: payload.permissions || [], mustChangePassword: Boolean(payload.mustChangePassword) };
  next();
}

/** Like requireAuth, but never rejects: a valid token attaches req.user, a
 * missing or invalid one leaves the request anonymous. For public endpoints
 * that do a little more for a signed-in user (e.g. the catalogue quote can
 * apply wallet coins). */
export function optionalAuth(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Bearer' && token) {
    try {
      const payload = verifyAccessToken(token);
      req.user = { id: payload.sub, role: payload.role, brand: payload.brand, permissions: payload.permissions || [] };
    } catch (_err) {
      // Anonymous instead — an expired token shouldn't stop a customer seeing prices.
    }
  }
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, 'Not authenticated'));
    if (!roles.includes(req.user.role)) return next(new ApiError(403, 'Insufficient role'));
    next();
  };
}

/** A super admin holds every permission; everyone else needs the key on a role. */
export function requirePermission(key) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, 'Not authenticated'));
    if (req.user.role === 'super_admin') return next();
    if (!req.user.permissions.includes(key)) return next(new ApiError(403, `Missing permission: ${key}`));
    next();
  };
}

/**
 * Like requirePermission, but only actually enforced for an ASM caller.
 * super_admin already reached this route through requireRole(SUPER_ADMIN,
 * ASM) and keeps full, unscoped access — the whole point of an ASM's
 * per-instance permission checkboxes (asm.service.js's createAsm/updateAsm)
 * is to narrow THEM, not to also require super-admin's own role to carry
 * these specific keys.
 */
/** For an area manager: any one of these permissions is enough. Other roles pass. */
export function requireAsmAnyPermission(...keys) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, 'Not authenticated'));
    if (req.user.role !== 'asm' || keys.some(k => req.user.permissions.includes(k))) return next();
    next(new ApiError(403, `Missing permission: ${keys.join(' or ')}`));
  };
}

export function requireAsmPermission(key) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, 'Not authenticated'));
    if (req.user.role !== 'asm') return next();
    if (!req.user.permissions.includes(key)) return next(new ApiError(403, `Missing permission: ${key}`));
    next();
  };
}

/**
 * Enforces sidebar-matched RBAC for internal staff (`sub_admin`) accounts.
 * - super_admin always passes unconditionally (zero risk to existing admins).
 * - Accepts either a single pageKey string or an array of pageKeys (any match passes).
 * - sub_admin needs `<pageKey>:view` or `<pageKey>:manage` for read methods
 *   (GET/HEAD/OPTIONS), and `<pageKey>:manage` for mutating methods (POST/PUT/PATCH/DELETE).
 * - Other roles (asm, onboarding_executive) keep their own existing guards.
 */
export function requireAdminAccess(pageKey, { action } = {}) {
  const pageKeys = Array.isArray(pageKey) ? pageKey : [pageKey];
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, 'Not authenticated'));
    if (req.user.role === 'super_admin') return next();
    if (req.user.role !== 'sub_admin') return next();
    const perms = req.user.permissions || [];
    const needsManage = action ? action === 'manage' : !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const allowed = pageKeys.some((k) => (
      needsManage
        ? perms.includes(`${k}:manage`)
        : perms.includes(`${k}:view`) || perms.includes(`${k}:manage`)
    ));
    if (!allowed) {
      const missing = pageKeys.map((k) => `${k}:${needsManage ? 'manage' : 'view'}`).join(' or ');
      return next(new ApiError(403, `Missing permission: ${missing}`));
    }
    next();
  };
}

/** Guards brand-admin routes: must be a brand_admin with an actual brand attached.
 * Route handlers still scope their own queries by req.user.brand — this only
 * rejects requests that shouldn't reach a brand-scoped route at all. */
export function requireBrandScope(req, res, next) {
  if (!req.user) return next(new ApiError(401, 'Not authenticated'));
  if (req.user.role !== 'brand_admin') return next(new ApiError(403, 'Brand-admin account required'));
  if (!req.user.brand) return next(new ApiError(403, 'Account is not linked to a brand'));
  if (req.user.mustChangePassword) return next(new ApiError(403, 'Password change required before accessing the brand panel'));
  const store = auditContext.getStore();
  if (store) store.brandScope = String(req.user.brand);
  next();
}
