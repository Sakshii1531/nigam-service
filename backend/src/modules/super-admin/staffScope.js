import mongoose from 'mongoose';
import { User } from '../auth/user.model.js';
import { City } from './city.model.js';
import { ROLES } from '../../config/constants.js';

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const normState = (s) => String(s || '').trim().toLowerCase();

/**
 * Loads live RBAC permissions & geo-scope for a `sub_admin` user straight from MongoDB.
 * Mirrors `loadBrandAccess()` so role/permission/suspension changes apply immediately
 * without waiting for the 15-minute JWT expiry.
 * Returns null if the user no longer exists, is not Active, or is no longer a sub_admin.
 */
export async function loadStaffAccess(userId) {
  if (!userId || !mongoose.isValidObjectId(userId)) return null;
  const user = await User.findById(userId)
    .select('role status department designation scopeType states zones assignedRoles mustChangePassword')
    .populate({ path: 'assignedRoles', select: 'name scope permissions', populate: { path: 'permissions', select: 'key' } })
    .lean();

  if (!user || user.role !== ROLES.SUB_ADMIN || user.status !== 'Active') return null;

  const permSet = new Set();
  const roles = [];
  for (const r of user.assignedRoles || []) {
    if (!r || r.scope !== 'platform') continue;
    roles.push({ id: String(r._id), name: r.name });
    for (const p of r.permissions || []) {
      if (p?.key) permSet.add(p.key);
    }
  }

  return {
    permissions: Array.from(permSet),
    roles,
    department: user.department || '',
    designation: user.designation || '',
    scopeType: user.scopeType || 'all',
    states: Array.isArray(user.states) ? user.states.filter(Boolean) : [],
    zones: Array.isArray(user.zones) ? user.zones.map(String).filter(Boolean) : [],
    mustChangePassword: Boolean(user.mustChangePassword),
  };
}

/**
 * Resolves city IDs & names for a geo-scoped `sub_admin` user.
 * - Returns `null` when unrestricted (`role !== 'sub_admin'` or `scopeType === 'all'`).
 * - Returns `{ ids: string[], names: string[], states: string[] }` when scoped to
 *   states or cities (empty arrays mean "sees nothing", never "sees everything").
 */
export async function resolveStaffArea(reqUser) {
  if (!reqUser || reqUser.role !== ROLES.SUB_ADMIN) return null;
  const scopeType = reqUser.scopeType || 'all';
  if (scopeType === 'all') return null;

  if (scopeType === 'state') {
    const states = (reqUser.states || []).map((s) => String(s || '').trim()).filter(Boolean);
    if (!states.length) return { ids: [], names: [], states: [] };
    const stateMatchers = states.map((s) => new RegExp(`^\\s*${esc(s)}\\s*$`, 'i'));
    const cities = await City.find({ state: { $in: stateMatchers } }).select('_id name state').lean();
    return {
      ids: cities.map((c) => String(c._id)),
      names: cities.map((c) => c.name),
      states,
    };
  }

  if (scopeType === 'city') {
    const zoneIds = (reqUser.zones || []).filter((id) => mongoose.isValidObjectId(id));
    if (!zoneIds.length) return { ids: [], names: [], states: [] };
    const cities = await City.find({ _id: { $in: zoneIds } }).select('_id name state').lean();
    const states = Array.from(new Set(cities.map((c) => c.state).filter(Boolean)));
    return {
      ids: cities.map((c) => String(c._id)),
      names: cities.map((c) => c.name),
      states,
    };
  }

  return null;
}

export function staffZoneMatches(requestZone, area) {
  if (!area) return true;
  if (!requestZone) return false;
  const a = String(requestZone).trim().toLowerCase();
  if (area.names.some((z) => {
    const b = String(z).trim().toLowerCase();
    return a === b || a.includes(b) || b.includes(a);
  })) return true;
  // Also allow matching when ServiceRequest.zone stores a state name (e.g. "Uttar Pradesh")
  return (area.states || []).some((st) => normState(st) === a);
}
