import { City } from '../super-admin/city.model.js';

const norm = (value) => String(value || '').trim().toLowerCase();
const normPin = (value) => {
  const digits = String(value || '').trim();
  return /^\d{6}$/.test(digits) ? digits : '';
};

/**
 * Shared availability matcher used by BOTH Master Catalogue (Services) and
 * Buy Section (Products).
 *
 * Modes:
 * - ALL (Pan India): always eligible
 * - STATES: eligible if customer's state matches any selected state
 * - CITIES: eligible if customer's city matches any selected city
 * - PINCODES: eligible if customer's 6-digit pincode matches any selected PIN
 */
export function isLocationCovered(coverage, { state = '', city = '', pincode = '' } = {}) {
  const mode = coverage?.mode || 'ALL';
  if (mode === 'ALL') return true;

  if (mode === 'STATES') {
    const s = norm(state);
    if (!s) return false;
    return (coverage.states || []).some((entry) => norm(entry) === s);
  }

  if (mode === 'CITIES') {
    const c = norm(city);
    if (!c) return false;
    return (coverage.cities || []).some((entry) => norm(entry) === c);
  }

  if (mode === 'PINCODES') {
    const p = normPin(pincode);
    if (!p) return false;
    return (coverage.pinCodes || []).some((entry) => normPin(entry) === p);
  }

  return true;
}

/**
 * Best-effort enrichment of `{ state, city, pincode }` from the centralized
 * Location Master (`City`), so a caller sending only `pincode` or only `city`
 * still resolves `state` cleanly for STATES / CITIES checks.
 */
export async function resolveLocationDetails({ state = '', city = '', pincode = '' } = {}) {
  let resolvedState = String(state || '').trim();
  let resolvedCity = String(city || '').trim();
  const resolvedPincode = normPin(pincode);

  if (resolvedPincode && (!resolvedState || !resolvedCity)) {
    const byPin = await City.findOne({ status: 'Active', pinCodes: resolvedPincode })
      .select('name state')
      .lean();
    if (byPin) {
      if (!resolvedCity) resolvedCity = byPin.name || '';
      if (!resolvedState) resolvedState = byPin.state || '';
    }
  }

  if (resolvedCity && !resolvedState) {
    const esc = resolvedCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const byCity = await City.findOne({ status: 'Active', name: new RegExp(`^\\s*${esc}\\s*$`, 'i') })
      .select('name state')
      .lean();
    if (byCity?.state) {
      resolvedState = byCity.state;
    }
  }

  return {
    state: resolvedState || null,
    city: resolvedCity || null,
    pincode: resolvedPincode || null,
  };
}
