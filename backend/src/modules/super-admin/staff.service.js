import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from '../auth/user.model.js';
import { Role } from '../auth/role.model.js';
import { City } from './city.model.js';
import { ROLES } from '../../config/constants.js';
import { ApiError } from '../../middleware/errorHandler.js';

function shapeStaff(user) {
  const platformRoles = Array.isArray(user.assignedRoles)
    ? user.assignedRoles
        .filter((r) => r && r.scope === 'platform' && !String(r.name || '').startsWith('ASM — '))
        .map((r) => ({ id: String(r._id), name: r.name, department: r.department || '', designation: r.designation || '' }))
    : [];
  const zones = Array.isArray(user.zones)
    ? user.zones.map((z) => (z && typeof z === 'object' && z._id ? { id: String(z._id), name: z.name, state: z.state || '' } : { id: String(z), name: '' }))
    : [];
  return {
    id: String(user._id),
    name: user.name || '',
    email: user.email || '',
    phone: user.phone || '',
    status: user.status || 'Active',
    mustChangePassword: Boolean(user.mustChangePassword),
    department: user.department || '',
    designation: user.designation || '',
    scopeType: user.scopeType || 'all',
    states: Array.isArray(user.states) ? user.states : [],
    zones,
    // Keep `role` for backward compatibility with existing UI / callers.
    role: platformRoles[0] ? { id: platformRoles[0].id, name: platformRoles[0].name } : null,
    roles: platformRoles,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function resolveNonAsmPlatformRoles(roleIdsInput) {
  const ids = Array.from(new Set((Array.isArray(roleIdsInput) ? roleIdsInput : [roleIdsInput]).filter(Boolean).map(String)));
  if (ids.length === 0) {
    throw new ApiError(400, 'Please assign at least one valid platform role.');
  }
  const invalidId = ids.find((id) => !mongoose.isValidObjectId(id));
  if (invalidId) throw new ApiError(400, 'Invalid role ID.');
  const roles = await Role.find({ _id: { $in: ids }, scope: 'platform' });
  if (roles.length !== ids.length) {
    throw new ApiError(400, 'Please select valid platform role(s).');
  }
  for (const role of roles) {
    if (String(role.name || '').startsWith('ASM — ')) {
      throw new ApiError(400, 'ASM auto-generated roles cannot be assigned to staff users.');
    }
    if (String(role.name || '').trim().toLowerCase() === 'super admin') {
      throw new ApiError(400, 'The Super Admin role cannot be assigned to staff users.');
    }
  }
  return roles;
}

function normalizeScope({ scopeType, states, zones }) {
  const type = scopeType === 'state' || scopeType === 'city' ? scopeType : 'all';
  if (type === 'state') {
    const cleanStates = Array.from(new Set((states || []).map((s) => String(s || '').trim()).filter(Boolean)));
    if (cleanStates.length === 0) throw new ApiError(400, 'Select at least one state for State-wise access.');
    return { scopeType: 'state', states: cleanStates, zones: [] };
  }
  if (type === 'city') {
    const cleanZones = Array.from(new Set((zones || []).map(String).filter((id) => mongoose.isValidObjectId(id))));
    if (cleanZones.length === 0) throw new ApiError(400, 'Select at least one city for City / Zone-wise access.');
    return { scopeType: 'city', states: [], zones: cleanZones };
  }
  return { scopeType: 'all', states: [], zones: [] };
}

export async function listGeoOptions() {
  const cities = await City.find({ status: 'Active' }).select('_id name state district').sort({ state: 1, name: 1 }).lean();
  const states = Array.from(new Set(cities.map((c) => String(c.state || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  return {
    states,
    cities: cities.map((c) => ({ id: String(c._id), name: c.name, state: c.state || '', district: c.district || '' })),
  };
}

export async function listStaff({ search = '', department = '' } = {}) {
  const query = { role: ROLES.SUB_ADMIN };
  const q = String(search || '').trim();
  if (q) {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    query.$or = [{ name: regex }, { email: regex }, { phone: regex }, { department: regex }, { designation: regex }];
  }
  if (department && String(department).trim()) {
    query.department = String(department).trim();
  }
  const users = await User.find(query)
    .select('name email phone status mustChangePassword department designation scopeType states zones assignedRoles createdAt updatedAt')
    .populate('assignedRoles', 'name scope department designation')
    .populate('zones', 'name state')
    .sort({ createdAt: -1 });
  return users.map(shapeStaff);
}

export async function createStaff({ name, email, phone, password, roleId, roleIds, department = '', designation = '', scopeType = 'all', states = [], zones = [] }) {
  const roles = await resolveNonAsmPlatformRoles(roleIds?.length ? roleIds : roleId);
  const scope = normalizeScope({ scopeType, states, zones });
  const cleanEmail = String(email).trim().toLowerCase();
  const cleanPhone = phone ? String(phone).trim() : undefined;

  const existingEmail = await User.findOne({ email: cleanEmail, role: ROLES.SUB_ADMIN }).lean();
  if (existingEmail) {
    throw new ApiError(409, 'A staff user with this email already exists.');
  }
  if (cleanPhone) {
    const existingPhone = await User.findOne({ phone: cleanPhone, role: ROLES.SUB_ADMIN }).lean();
    if (existingPhone) {
      throw new ApiError(409, 'A staff user with this phone number already exists.');
    }
  }

  const passwordHash = await bcrypt.hash(String(password), 10);
  const user = await User.create({
    role: ROLES.SUB_ADMIN,
    name: String(name).trim(),
    email: cleanEmail,
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    passwordHash,
    mustChangePassword: true,
    department: String(department || '').trim(),
    designation: String(designation || '').trim(),
    ...scope,
    assignedRoles: roles.map((r) => r._id),
    status: 'Active',
  });
  await user.populate([
    { path: 'assignedRoles', select: 'name scope department designation' },
    { path: 'zones', select: 'name state' },
  ]);
  return shapeStaff(user);
}

export async function updateStaff(id, { name, phone, status, roleId, roleIds, department, designation, scopeType, states, zones }) {
  const user = await User.findOne({ _id: id, role: ROLES.SUB_ADMIN });
  if (!user) throw new ApiError(404, 'Staff user not found.');
  if (name !== undefined) user.name = String(name).trim();
  if (phone !== undefined) user.phone = String(phone).trim() || undefined;
  if (status !== undefined) user.status = status;
  if (department !== undefined) user.department = String(department || '').trim();
  if (designation !== undefined) user.designation = String(designation || '').trim();
  if (scopeType !== undefined || states !== undefined || zones !== undefined) {
    const nextScope = normalizeScope({
      scopeType: scopeType !== undefined ? scopeType : user.scopeType,
      states: states !== undefined ? states : user.states,
      zones: zones !== undefined ? zones : user.zones,
    });
    user.scopeType = nextScope.scopeType;
    user.states = nextScope.states;
    user.zones = nextScope.zones;
  }
  if (roleIds !== undefined || roleId !== undefined) {
    const roles = await resolveNonAsmPlatformRoles(roleIds !== undefined ? roleIds : roleId);
    user.assignedRoles = roles.map((r) => r._id);
  }
  await user.save();
  await user.populate([
    { path: 'assignedRoles', select: 'name scope department designation' },
    { path: 'zones', select: 'name state' },
  ]);
  return shapeStaff(user);
}

export async function resetStaffPassword(id, { password }) {
  const user = await User.findOne({ _id: id, role: ROLES.SUB_ADMIN });
  if (!user) throw new ApiError(404, 'Staff user not found.');
  user.passwordHash = await bcrypt.hash(String(password), 10);
  user.mustChangePassword = true;
  await user.save();
  return { reset: true };
}

export async function deleteStaff(id) {
  const user = await User.findOneAndDelete({ _id: id, role: ROLES.SUB_ADMIN });
  if (!user) throw new ApiError(404, 'Staff user not found.');
  return { deleted: true };
}
