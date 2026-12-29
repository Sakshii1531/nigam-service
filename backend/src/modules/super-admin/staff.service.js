import bcrypt from 'bcryptjs';
import { User } from '../auth/user.model.js';
import { Role } from '../auth/role.model.js';
import { ROLES } from '../../config/constants.js';
import { ApiError } from '../../middleware/errorHandler.js';

function shapeStaff(user) {
  const roleDoc = Array.isArray(user.assignedRoles)
    ? user.assignedRoles.find((r) => r && r.scope === 'platform' && !String(r.name || '').startsWith('ASM — ')) || user.assignedRoles[0]
    : null;
  return {
    id: String(user._id),
    name: user.name || '',
    email: user.email || '',
    phone: user.phone || '',
    status: user.status || 'Active',
    mustChangePassword: Boolean(user.mustChangePassword),
    role: roleDoc ? { id: String(roleDoc._id), name: roleDoc.name } : null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function resolveNonAsmPlatformRole(roleId) {
  const role = await Role.findById(roleId);
  if (!role || role.scope !== 'platform') {
    throw new ApiError(400, 'Please select a valid platform role.');
  }
  if (String(role.name || '').startsWith('ASM — ')) {
    throw new ApiError(400, 'ASM auto-generated roles cannot be assigned to staff users.');
  }
  if (String(role.name || '').trim().toLowerCase() === 'super admin') {
    throw new ApiError(400, 'The Super Admin role cannot be assigned to staff users.');
  }
  return role;
}

export async function listStaff({ search = '' } = {}) {
  const query = { role: ROLES.SUB_ADMIN };
  const q = String(search || '').trim();
  if (q) {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    query.$or = [{ name: regex }, { email: regex }, { phone: regex }];
  }
  const users = await User.find(query)
    .select('name email phone status mustChangePassword assignedRoles createdAt updatedAt')
    .populate('assignedRoles', 'name scope')
    .sort({ createdAt: -1 });
  return users.map(shapeStaff);
}

export async function createStaff({ name, email, phone, password, roleId }) {
  const role = await resolveNonAsmPlatformRole(roleId);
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
    assignedRoles: [role._id],
    status: 'Active',
  });
  await user.populate('assignedRoles', 'name scope');
  return shapeStaff(user);
}

export async function updateStaff(id, { name, phone, status, roleId }) {
  const user = await User.findOne({ _id: id, role: ROLES.SUB_ADMIN });
  if (!user) throw new ApiError(404, 'Staff user not found.');
  if (name !== undefined) user.name = String(name).trim();
  if (phone !== undefined) user.phone = String(phone).trim() || undefined;
  if (status !== undefined) user.status = status;
  if (roleId !== undefined) {
    const role = await resolveNonAsmPlatformRole(roleId);
    user.assignedRoles = [role._id];
  }
  await user.save();
  await user.populate('assignedRoles', 'name scope');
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
