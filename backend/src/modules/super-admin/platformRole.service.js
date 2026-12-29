import { Role } from '../auth/role.model.js';
import { Permission } from '../auth/permission.model.js';
import { User } from '../auth/user.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { ADMIN_PERMISSION_SECTIONS } from './adminPermissions.js';

// Mirrors brand-admin/brandRole.service.js's shape, scope: 'platform' instead
// of 'brand' (Roles.jsx's platform-wide permission matrix).

export async function listRoles() {
  const [roles, counts] = await Promise.all([
    Role.find({ scope: 'platform' }).populate('permissions').sort({ name: 1 }),
    User.aggregate([
      { $match: { assignedRoles: { $exists: true, $ne: [] } } },
      { $unwind: '$assignedRoles' },
      { $group: { _id: '$assignedRoles', count: { $sum: 1 } } },
    ]),
  ]);
  const countMap = new Map(counts.map((c) => [String(c._id), c.count]));
  return roles.map((r) => {
    const obj = r.toJSON();
    obj.assignedCount = countMap.get(String(r._id)) || 0;
    obj.isAsmRole = String(r.name || '').startsWith('ASM — ');
    return obj;
  });
}

export function getPermissionCatalog() {
  return ADMIN_PERMISSION_SECTIONS;
}

async function resolvePermissionIds(keys = []) {
  if (keys.length === 0) return [];
  const permissions = await Permission.find({ key: { $in: keys } });
  if (permissions.length !== keys.length) {
    const found = new Set(permissions.map((p) => p.key));
    const missing = keys.filter((k) => !found.has(k));
    throw new ApiError(400, `Unknown permission key(s): ${missing.join(', ')}`);
  }
  return permissions.map((p) => p._id);
}

export async function createRole({ name, permissionKeys = [], icon, color }) {
  const permissions = await resolvePermissionIds(permissionKeys);
  const role = await Role.create({ name, scope: 'platform', brand: null, permissions, icon, color });
  return role.populate('permissions');
}

async function findPlatformRole(id) {
  const role = await Role.findById(id);
  if (!role) throw new ApiError(404, 'Role not found');
  if (role.scope !== 'platform') throw new ApiError(403, 'Not a platform-scope role');
  return role;
}

export async function updateRole(id, { name, permissionKeys, icon, color }) {
  const role = await findPlatformRole(id);
  if (name !== undefined) role.name = name;
  if (icon !== undefined) role.icon = icon;
  if (color !== undefined) role.color = color;
  if (permissionKeys !== undefined) role.permissions = await resolvePermissionIds(permissionKeys);
  await role.save();
  return role.populate('permissions');
}

export async function deleteRole(id) {
  const role = await findPlatformRole(id);
  const assignedUsers = await User.countDocuments({ assignedRoles: role._id });
  if (assignedUsers > 0) {
    throw new ApiError(409, `Cannot delete role "${role.name}" because ${assignedUsers} user(s) are still assigned to it.`);
  }
  await role.deleteOne();
}

export async function listPermissions() {
  return Permission.find().sort({ domain: 1, key: 1 });
}
