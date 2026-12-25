import { City } from './city.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { announceCity } from './cityInterest.service.js';

function normalizePinCodes(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  for (const raw of list) {
    const pin = String(raw || '').trim();
    if (/^\d{6}$/.test(pin)) seen.add(pin);
  }
  return [...seen].sort();
}

export async function listCities() {
  return City.find().sort({ createdAt: -1 });
}

export async function listActiveCities() {
  return City.find({ status: 'Active' })
    .sort({ name: 1 })
    .select('cityId country name state district pinCodes coverageAreaSqkm status');
}

/**
 * Centralized Location Master hierarchy: India → State → District → City → PIN Codes.
 * Reused by ASM assignment, Service Catalogue availability, and Buy Product coverage.
 */
export async function getLocationMaster() {
  const cities = await City.find({ status: 'Active' })
    .sort({ state: 1, district: 1, name: 1 })
    .select('cityId country name state district pinCodes coverageAreaSqkm status')
    .lean();

  const stateMap = new Map();
  for (const c of cities) {
    const state = (c.state || 'Other').trim();
    const district = (c.district || c.name || '').trim();
    if (!stateMap.has(state)) stateMap.set(state, new Map());
    const distMap = stateMap.get(state);
    if (!distMap.has(district)) distMap.set(district, []);
    distMap.get(district).push({
      id: String(c._id),
      cityId: c.cityId || null,
      name: c.name,
      state,
      district,
      pinCodes: normalizePinCodes(c.pinCodes),
    });
  }

  const states = [...stateMap.entries()].map(([state, distMap]) => ({
    state,
    districts: [...distMap.entries()].map(([district, distCities]) => ({
      district,
      cities: distCities,
      pinCodes: [...new Set(distCities.flatMap((x) => x.pinCodes))].sort(),
    })),
  }));

  return {
    country: 'India',
    states,
    cities: cities.map((c) => ({
      id: String(c._id),
      cityId: c.cityId || null,
      name: c.name,
      state: (c.state || '').trim(),
      district: (c.district || c.name || '').trim(),
      pinCodes: normalizePinCodes(c.pinCodes),
    })),
  };
}

export async function lookupByPincode(pincode) {
  const clean = String(pincode || '').trim();
  if (!/^\d{6}$/.test(clean)) return null;
  const city = await City.findOne({ status: 'Active', pinCodes: clean })
    .select('cityId country name state district pinCodes')
    .lean();
  if (!city) return null;
  return {
    id: String(city._id),
    cityId: city.cityId || null,
    country: city.country || 'India',
    name: city.name,
    state: city.state || '',
    district: city.district || city.name,
    pincode: clean,
  };
}

async function findOr404(id) {
  const city = await City.findById(id);
  if (!city) throw new ApiError(404, 'City not found');
  return city;
}

export async function getCity(id) {
  return findOr404(id);
}

export async function createCity(data) {
  const nameClean = (data.name || '').trim();
  const stateClean = (data.state || '').trim();
  
  if (!nameClean) {
    throw new ApiError(400, 'City name is required.');
  }

  // Case-insensitive duplicate check for city name
  const existing = await City.findOne({
    name: { $regex: new RegExp(`^${nameClean.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')}$`, 'i') }
  });
  if (existing) {
    throw new ApiError(409, `City "${nameClean}" already exists in operational cities (${existing.state || 'Active'}).`);
  }

  const city = await City.create({
    ...data,
    country: (data.country || 'India').trim(),
    name: nameClean,
    state: stateClean,
    district: (data.district || nameClean).trim(),
    pinCodes: normalizePinCodes(data.pinCodes),
  });
  await announceCity(city);
  return city;
}

const EDITABLE_FIELDS = ['country', 'name', 'state', 'district', 'pinCodes', 'coverageAreaSqkm', 'status'];

export async function updateCity(id, updates) {
  const city = await findOr404(id);

  if (updates.name && updates.name.trim().toLowerCase() !== city.name.toLowerCase()) {
    const nameClean = updates.name.trim();
    const existing = await City.findOne({
      _id: { $ne: id },
      name: { $regex: new RegExp(`^${nameClean.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')}$`, 'i') }
    });
    if (existing) {
      throw new ApiError(409, `City "${nameClean}" already exists in operational cities.`);
    }
  }

  for (const field of EDITABLE_FIELDS) {
    if (updates[field] !== undefined) {
      if (field === 'pinCodes') {
        city.pinCodes = normalizePinCodes(updates.pinCodes);
      } else {
        city[field] = typeof updates[field] === 'string' ? updates[field].trim() : updates[field];
      }
    }
  }
  await city.save();
  // Starting (or renaming) a city tells the people who asked for it.
  if (city.status === 'Active') await announceCity(city);
  return city;
}

export async function deleteCity(id) {
  const city = await findOr404(id);
  await city.deleteOne();
  return { deleted: true, cityId: city.cityId, name: city.name };
}
