import { Role } from '../auth/role.model.js';
import { Permission } from '../auth/permission.model.js';
import { User } from '../auth/user.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { ADMIN_PERMISSION_SECTIONS, ADMIN_DEPARTMENTS, ADMIN_DESIGNATIONS, ADMIN_SCOPE_TYPES } from './adminPermissions.js';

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

export function getRoleMeta() {
  return {
    departments: ADMIN_DEPARTMENTS,
    designations: ADMIN_DESIGNATIONS,
    scopeTypes: ADMIN_SCOPE_TYPES,
  };
}

async function resolvePermissionIds(keys = []) {
  const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
  if (uniqueKeys.length === 0) return [];
  const permissions = await Permission.find({ key: { $in: uniqueKeys } });
  if (permissions.length !== uniqueKeys.length) {
    const found = new Set(permissions.map((p) => p.key));
    const missing = uniqueKeys.filter((k) => !found.has(k));
    throw new ApiError(400, `Unknown permission key(s): ${missing.join(', ')}`);
  }
  return permissions.map((p) => p._id);
}

export async function createRole({ name, permissionKeys = [], department = '', designation = '', description = '', icon, color }) {
  const cleanName = String(name || '').trim();
  const existing = await Role.findOne({ name: new RegExp(`^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), scope: 'platform', brand: null }).lean();
  if (existing) throw new ApiError(409, `A role named "${cleanName}" already exists.`);
  const permissions = await resolvePermissionIds(permissionKeys);
  const role = await Role.create({
    name: cleanName,
    scope: 'platform',
    brand: null,
    permissions,
    department: String(department || '').trim(),
    designation: String(designation || '').trim(),
    description: String(description || '').trim(),
    icon,
    color,
  });
  return role.populate('permissions');
}

async function findPlatformRole(id) {
  const role = await Role.findById(id);
  if (!role) throw new ApiError(404, 'Role not found');
  if (role.scope !== 'platform') throw new ApiError(403, 'Not a platform-scope role');
  return role;
}

export async function updateRole(id, { name, permissionKeys, department, designation, description, icon, color }) {
  const role = await findPlatformRole(id);
  if (name !== undefined) {
    const cleanName = String(name).trim();
    const dup = await Role.findOne({ _id: { $ne: role._id }, name: new RegExp(`^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), scope: 'platform', brand: null }).lean();
    if (dup) throw new ApiError(409, `A role named "${cleanName}" already exists.`);
    role.name = cleanName;
  }
  if (department !== undefined) role.department = String(department || '').trim();
  if (designation !== undefined) role.designation = String(designation || '').trim();
  if (description !== undefined) role.description = String(description || '').trim();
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
