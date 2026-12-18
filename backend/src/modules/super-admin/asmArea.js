// An Area Service Manager's area and permissions. The area is a base city plus
// any number of zones (nearby cities NCC serves); each city belongs to at most
// one manager, so a busy zone can later be given its own manager. Every
// zone-scoped screen and API reads the area from here.
import mongoose from 'mongoose';
import { ASM } from './asm.model.js';
import { Permission } from '../auth/permission.model.js';
import { Role } from '../auth/role.model.js';

/** What an area manager can be allowed to do, module by module. */
export const ASM_PERMISSIONS = [
  { key: 'techs:view', module: 'Service partners', level: 'View', description: 'See partners and applicants in their area, with their documents.', domain: 'techs' },
  { key: 'techs:manage', module: 'Service partners', level: 'Manage', description: 'Verify documents, recommend for approval, suspend, review city changes, categories and police verification.', domain: 'techs' },
  { key: 'bookings:view', module: 'Bookings and brand jobs', level: 'View', description: 'See bookings and brand (B2B) jobs in their area.', domain: 'bookings' },
  { key: 'bookings:assign', module: 'Bookings and brand jobs', level: 'Assign', description: 'Assign a partner to a booking or brand job in their area.', domain: 'bookings' },
  { key: 'tracking:view', module: 'Live tracking', level: 'View', description: 'Follow partners on jobs in their area.', domain: 'tracking' },
];
// Managers created before module permissions could already do these.
const EARLIER_ACCESS = ['bookings:view', 'bookings:assign', 'tracking:view'];

const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const cityIdsOf = asm => [asm.city, ...(asm.zones || [])].filter(Boolean).map(c => String(c._id || c));
/** The manager whose area includes this city (as base or zone), if any. */
export const asmForCity = (cityId, session = null) => (cityId ? ASM.findOne({ $or: [{ city: cityId }, { zones: cityId }] }).session(session) : null);

/** A signed-in manager's area: city ids and names. null when they have no profile. */
export async function areaOfUser(userId, session = null) {
  const asm = await ASM.findOne({ user: userId }).populate('city zones', 'name').session(session);
  if (!asm) return null;
  const cities = [asm.city, ...(asm.zones || [])].filter(c => c?._id);
  return { asm, ids: cities.map(c => String(c._id)), names: cities.map(c => c.name) };
}
/** Matches a city name typed anywhere (bookings, partner records) to the area's cities. */
export const nameMatchers = names => names.map(n => new RegExp(`^\\s*${esc(n.trim())}\\s*$`, 'i'));
/** A partner record "in" the area: their city, or (if it never resolved) their typed city name. */
// Real ids, not text: this also runs inside aggregations, which do not convert them.
export const partnerInArea = area => ({ $or: [{ city: { $in: area.ids.map(id => new mongoose.Types.ObjectId(id)) } }, { city: null, serviceCityName: { $in: nameMatchers(area.names) } }] });

/** cityId → the manager responsible for it, for lists that show "Assigned ASM". */
export async function asmsByCity(cityIds) {
  const ids = [...new Set(cityIds.map(String).filter(Boolean))];
  if (!ids.length) return new Map();
  const asms = await ASM.find({ $or: [{ city: { $in: ids } }, { zones: { $in: ids } }] }).select('name city zones').lean();
  const map = new Map();
  for (const a of asms) for (const c of cityIdsOf(a)) if (ids.includes(c)) map.set(c, { id: String(a._id), name: a.name });
  return map;
}

/**
 * Makes sure the permission keys exist. The first time the new module
 * permissions appear, every existing manager keeps what they could already do.
 */
export async function ensureAsmPermissions() {
  const existing = new Set(await Permission.find({ key: { $in: ASM_PERMISSIONS.map(p => p.key) } }).distinct('key'));
  for (const p of ASM_PERMISSIONS.filter(p => !existing.has(p.key))) {
    await Permission.updateOne({ key: p.key }, { $setOnInsert: { key: p.key, description: p.description, domain: p.domain, scope: 'platform' } }, { upsert: true });
  }
  if (existing.has('bookings:view')) return { granted: 0 };
  const grant = await Permission.find({ key: { $in: EARLIER_ACCESS } }).distinct('_id');
  const result = await Role.updateMany({ scope: 'platform', name: /^ASM — / }, { $addToSet: { permissions: { $each: grant } } });
  return { granted: result.modifiedCount };
}
