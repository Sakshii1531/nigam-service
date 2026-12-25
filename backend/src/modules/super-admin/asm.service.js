import { ASM } from './asm.model.js';
import { User } from '../auth/user.model.js';
import { Role } from '../auth/role.model.js';
import { Permission } from '../auth/permission.model.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { hashPassword } from '../auth/password.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { ROLES } from '../../config/constants.js';
import { City } from './city.model.js';
import { asmForCity, cityIdsOf } from './asmArea.js';
import { LocationChangeLog, recordLocationChange } from './locationChangeLog.model.js';

// TODO(zone-based ASM): once verification/status actions are wired through
// adminServiceProvider for ROLES.ASM (city-scoped), consider an
// activeJobs-style workload rollup here too, derived the same way
// findAsmForCity resolves who owns a given service provider.
export async function listAsms({ city } = {}) {
  // A city is in a manager's area as their base city or as one of their zones.
  const query = city ? { $or: [{ city }, { zones: city }] } : {};
  const asms = await ASM.find(query).populate('city zones', 'name state district pinCodes').sort({ name: 1 });
  return Promise.all(asms.map(attachPermissions));
}

async function findOr404(id) {
  const asm = await ASM.findById(id).populate('city zones', 'name state district pinCodes');
  if (!asm) throw new ApiError(404, 'ASM not found');
  return asm;
}

export async function getAsm(id) {
  return attachPermissions(await findOr404(id));
}

/**
 * The zone <-> ASM relationship is 1:1 (ASM.city is unique) and never stored
 * on ServiceProvider — "which ASM owns this provider" is always this lookup,
 * so reassigning a city's ASM moves every provider in it instantly, with
 * nothing to migrate.
 */
export async function findAsmForCity(cityId) {
  return asmForCity(cityId);
}

/**
 * Resolves the ASM profile for a logged-in ASM user (req.user.id from the
 * JWT), the same way ServiceProvider routes resolve their own profile —
 * needed to scope every list/get/status call to just their own zone.
 */
export async function getAsmByUserId(userId) {
  const asm = await ASM.findOne({ user: userId }).populate('city zones', 'name');
  if (!asm) throw new ApiError(404, 'ASM profile not found for this account');
  return attachPermissions(asm);
}

/**
 * An ASM's permission checkboxes (super-admin console) are backed by the
 * same platform-scope Role/Permission RBAC brand-admin already uses, not a
 * bespoke ASM-only mechanism — one dedicated Role per ASM ("ASM — <name>"),
 * holding exactly the keys checked for that individual, assigned as their
 * sole assignedRoles entry. Resolving "what can this ASM do" is then just
 * the normal auth.service.js resolvePermissions() path every other role uses.
 */
async function syncAsmRole(userId, name, permissionKeys = []) {
  const validKeys = permissionKeys.filter((k) => typeof k === 'string' && k.trim());
  const permissionDocs = validKeys.length ? await Permission.find({ key: { $in: validKeys } }) : [];
  const roleName = `ASM — ${name}`;

  const user = await User.findById(userId).populate('assignedRoles');
  const existingRole = user.assignedRoles.find((r) => r.scope === 'platform' && r.name.startsWith('ASM — '));

  if (existingRole) {
    existingRole.name = roleName;
    existingRole.permissions = permissionDocs.map((p) => p._id);
    await existingRole.save();
  } else {
    let role = await Role.findOne({ name: roleName, scope: 'platform', brand: null });
    if (role) {
      role.permissions = permissionDocs.map((p) => p._id);
      await role.save();
    } else {
      role = await Role.create({
        name: roleName,
        scope: 'platform',
        permissions: permissionDocs.map((p) => p._id),
      });
    }
    const currentRoleIds = user.assignedRoles.map((r) => r._id ? r._id.toString() : r.toString());
    if (!currentRoleIds.includes(role._id.toString())) {
      user.assignedRoles.push(role._id);
      await user.save();
    }
  }
}

async function attachPermissions(asmDoc) {
  const obj = asmDoc.toJSON();
  // Same derived relationship as findAsmForCity, the other direction: how
  // many providers currently fall under this zone. Powers the detail page's
  // "N service providers" stat without a separate round-trip.
  const cityIds = cityIdsOf(asmDoc);
  const serviceProviderCount = cityIds.length ? await ServiceProvider.countDocuments({ city: { $in: cityIds } }) : 0;
  if (!asmDoc.user) return { ...obj, permissions: [], serviceProviderCount };
  const user = await User.findById(asmDoc.user).populate({ path: 'assignedRoles', populate: { path: 'permissions', select: 'key' } });
  const permissions = user ? [...new Set(user.assignedRoles.flatMap((r) => r.permissions.map((p) => p.key)))] : [];
  return { ...obj, permissions, serviceProviderCount };
}

/**
 * Creates the ASM profile and its login (User role: ASM) together. The
 * password set here is explicitly temporary — mustChangePassword forces a
 * real password of the ASM's own choosing on first login (see auth.service.js's
 * changePassword and asm/ChangePassword.jsx) before they reach anything else.
 * There is no separate "invite" flow in this app (OTP delivery itself is just
 * a console-logged stub outside a real SMS provider), so the super-admin
 * hands over this temporary credential directly.
 */
/**
 * Base city and zones, checked: each must be a real city and must not already
 * belong to another manager. Returns the zones without the base city.
 */
async function checkArea(city, zones = [], exceptId = null) {
  const zoneIds = [...new Set(zones.map(String))].filter(z => z !== String(city));
  const ids = [String(city), ...zoneIds];
  const found = await City.find({ _id: { $in: ids } }).select('name');
  if (found.length !== ids.length) throw new ApiError(400, 'Choose cities from the list');
  const taken = await ASM.findOne({ ...(exceptId ? { _id: { $ne: exceptId } } : {}), $or: [{ city: { $in: ids } }, { zones: { $in: ids } }] }).select('name city zones');
  if (taken) {
    const clash = found.find(c => cityIdsOf(taken).includes(String(c._id)));
    throw new ApiError(409, `${clash?.name || 'This city'} is already in ${taken.name}'s area. Remove it there first.`);
  }
  return zoneIds;
}

export async function createAsm({ name, email, phone, city, zones, rating, password, permissions }, actor = null) {
  if (!password || password.length < 6) {
    throw new ApiError(400, 'A temporary password of at least 6 characters is required to create the ASM\'s login');
  }
  const zoneIds = await checkArea(city, zones);

  const user = await User.create({
    role: ROLES.ASM,
    name,
    email: email || undefined,
    phone: phone || undefined,
    passwordHash: await hashPassword(password),
    status: 'Active',
    mustChangePassword: true,
  });

  let asm;
  try {
    asm = await ASM.create({ name, email, phone, city, zones: zoneIds, rating, user: user._id });
  } catch (err) {
    // Keep the two documents consistent — an ASM profile that failed to
    // create (e.g. the unique-city race) must not leave an orphaned login.
    await User.findByIdAndDelete(user._id);
    throw err;
  }

  await syncAsmRole(user._id, name, permissions);
  const created = await getAsm(asm.id);
  const zoneNames = (created.zones || []).map((z) => z.name).filter(Boolean);
  await recordLocationChange({
    entityType: 'asm_zone',
    entityId: asm.id,
    entityName: created.name,
    action: 'zone_assigned',
    summary: `Assigned base city ${created.city?.name || '—'}${zoneNames.length ? ` and zones: ${zoneNames.join(', ')}` : ''}`,
    meta: { baseCity: created.city?.name || null, zones: zoneNames },
    actor,
  });
  return created;
}

const EDITABLE_FIELDS = ['name', 'email', 'phone', 'city', 'rating'];

export async function updateAsm(id, updates, actor = null) {
  const asm = await findOr404(id);
  const prevBaseId = String(asm.city?._id || asm.city || '');
  const prevBaseName = asm.city?.name || '';
  const prevZoneMap = new Map((asm.zones || []).map((z) => [String(z._id || z), z.name || String(z._id || z)]));
  if (updates.city !== undefined || updates.zones !== undefined) {
    const city = updates.city || asm.city?._id || asm.city;
    asm.zones = await checkArea(city, updates.zones ?? (asm.zones || []).map(z => z._id || z), asm._id);
  }
  for (const field of EDITABLE_FIELDS) {
    if (updates[field] !== undefined) asm[field] = updates[field];
  }
  await asm.save();

  // Keep the linked login's own name/contact fields in step — the ASM signs
  // in with these, so a stale copy on User would let them keep using an
  // email/phone the super-admin just changed on their profile. The ASM
  // itself has no self-service edit path for phone/email at all — only this
  // one, super-admin-only, ever touches them.
  if (asm.user && (updates.name !== undefined || updates.email !== undefined || updates.phone !== undefined)) {
    const userUpdates = {};
    if (updates.name !== undefined) userUpdates.name = updates.name;
    if (updates.email !== undefined) userUpdates.email = updates.email || undefined;
    if (updates.phone !== undefined) userUpdates.phone = updates.phone || undefined;
    await User.findByIdAndUpdate(asm.user, userUpdates);
  }
  if (updates.password) {
    if (updates.password.length < 6) throw new ApiError(400, 'Password must be at least 6 characters');
    // A super-admin-issued replacement is just as temporary as the original
    // one — force the same first-login change rather than letting a
    // password only the super-admin has typed persist indefinitely.
    await User.findByIdAndUpdate(asm.user, { passwordHash: await hashPassword(updates.password), mustChangePassword: true });
  }
  if (updates.permissions !== undefined && asm.user) {
    await syncAsmRole(asm.user, updates.name ?? asm.name, updates.permissions);
  }

  const updated = await getAsm(asm.id);
  if (updates.city !== undefined || updates.zones !== undefined) {
    const newBaseId = String(updated.city?._id || updated.city?.id || '');
    const newBaseName = updated.city?.name || '';
    const newZoneMap = new Map((updated.zones || []).map((z) => [String(z._id || z.id), z.name || '']));
    const added = [...newZoneMap.entries()].filter(([zid]) => !prevZoneMap.has(zid)).map(([, zname]) => zname);
    const removed = [...prevZoneMap.entries()].filter(([zid]) => !newZoneMap.has(zid)).map(([, zname]) => zname);
    const parts = [];
    if (newBaseId !== prevBaseId) parts.push(`base city changed ${prevBaseName || '—'} → ${newBaseName || '—'}`);
    if (added.length) parts.push(`added zones: ${added.join(', ')}`);
    if (removed.length) parts.push(`removed zones: ${removed.join(', ')}`);
    if (parts.length) {
      await recordLocationChange({
        entityType: 'asm_zone',
        entityId: asm.id,
        entityName: updated.name,
        action: 'zone_updated',
        summary: parts.join(' • '),
        meta: { prevBaseName, newBaseName, added, removed },
        actor,
      });
    }
  }

  return updated;
}

/**
 * 1-click zone transfer: moves a non-base zone city from its current ASM
 * (if any) to `toAsmId`. Historical bookings, partners, and records are
 * never deleted or modified because ownership is resolved dynamically.
 */
export async function transferZone({ cityId, toAsmId }, actor = null) {
  const cityDoc = await City.findById(cityId).select('name state district');
  if (!cityDoc) throw new ApiError(404, 'Zone city not found');

  const toAsm = await ASM.findById(toAsmId).populate('city zones', 'name');
  if (!toAsm) throw new ApiError(404, 'Target ASM not found');

  if (String(toAsm.city?._id || toAsm.city) === String(cityDoc._id)) {
    throw new ApiError(400, `${cityDoc.name} is already ${toAsm.name}'s base city.`);
  }
  if ((toAsm.zones || []).some((z) => String(z._id || z) === String(cityDoc._id))) {
    throw new ApiError(400, `${cityDoc.name} is already assigned to ${toAsm.name}.`);
  }

  const fromAsm = await ASM.findOne({
    _id: { $ne: toAsm._id },
    $or: [{ city: cityDoc._id }, { zones: cityDoc._id }],
  }).populate('city zones', 'name');

  if (fromAsm && String(fromAsm.city?._id || fromAsm.city) === String(cityDoc._id)) {
    throw new ApiError(
      400,
      `${cityDoc.name} is currently ${fromAsm.name}'s base city. Change their base city first before transferring it.`,
    );
  }

  if (fromAsm) {
    fromAsm.zones = (fromAsm.zones || []).filter((z) => String(z._id || z) !== String(cityDoc._id));
    await fromAsm.save();
    await recordLocationChange({
      entityType: 'asm_zone',
      entityId: fromAsm.id,
      entityName: fromAsm.name,
      action: 'zone_transferred_out',
      summary: `Transferred ${cityDoc.name} out to ${toAsm.name}`,
      meta: { cityId: String(cityDoc._id), cityName: cityDoc.name, toAsmId: toAsm.id, toAsmName: toAsm.name },
      actor,
    });
  }

  toAsm.zones = [...(toAsm.zones || []).map((z) => z._id || z), cityDoc._id];
  await toAsm.save();

  await recordLocationChange({
    entityType: 'asm_zone',
    entityId: toAsm.id,
    entityName: toAsm.name,
    action: fromAsm ? 'zone_transferred_in' : 'zone_assigned',
    summary: fromAsm
      ? `Transferred ${cityDoc.name} from ${fromAsm.name} to ${toAsm.name}`
      : `Assigned unassigned zone ${cityDoc.name} to ${toAsm.name}`,
    meta: {
      cityId: String(cityDoc._id),
      cityName: cityDoc.name,
      fromAsmId: fromAsm?.id || null,
      fromAsmName: fromAsm?.name || null,
      toAsmId: toAsm.id,
      toAsmName: toAsm.name,
    },
    actor,
  });

  return {
    city: { id: String(cityDoc._id), name: cityDoc.name, state: cityDoc.state || '' },
    fromAsm: fromAsm ? { id: fromAsm.id, name: fromAsm.name } : null,
    toAsm: await getAsm(toAsm.id),
  };
}

export async function listAsmZoneHistory(asmId, limit = 30) {
  const query = { entityType: 'asm_zone' };
  if (asmId) query.entityId = String(asmId);
  return LocationChangeLog.find(query).sort({ createdAt: -1 }).limit(limit);
}

export async function deleteAsm(id) {
  const asm = await findOr404(id);

  // No reassignment needed: a zone with no ASM just falls back to
  // super-admin-only management (findAsmForCity returns null), same as any
  // newly-registered provider in a zone nobody has been assigned to yet.
  await asm.deleteOne();
  if (asm.user) {
    const user = await User.findById(asm.user);
    if (user) {
      // Clean up the dedicated per-ASM role along with the login itself —
      // it has no meaning once nothing references it.
      await Role.deleteMany({ _id: { $in: user.assignedRoles }, scope: 'platform', name: { $regex: '^ASM — ' } });
      await user.deleteOne();
    }
  }
  return { message: 'ASM deleted successfully' };
}
