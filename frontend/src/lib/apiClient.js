// Phase 13 — thin fetch wrapper around the real backend, matching its
// { data, error, meta } envelope (backend/src/utils/respond.js,
// backend/src/middleware/errorHandler.js). Deliberately no axios dependency —
// native fetch covers everything this needs.
import { getDeviceId } from './deviceId';

function getBaseUrl() {
  let url = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1').trim();
  url = url.replace(/\/+$/, '');
  if (!url.endsWith('/api/v1')) {
    url += '/api/v1';
  }
  return url;
}

const BASE_URL = getBaseUrl();

/**
 * Resolves a media/image URL.
 * Full http(s), blob, and data URLs are returned as-is.
 * Relative URLs like `/uploads/xyz.webp` are prefixed with the backend server origin.
 */
export function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }
  const origin = BASE_URL.replace(/\/api\/v1\/?$/, '');
  const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${origin}${cleanPath}`;
}

/**
 * Determine the active portal context based on route pathname.
 * Enables simultaneous multi-role sessions across separate browser tabs.
 */
export function getCurrentPortal(pathname = typeof window !== 'undefined' ? window.location.pathname : '') {
  // ASM has no separate portal — it's role-scoped access inside the
  // super-admin panel (Sidebar.jsx's role-aware nav, App.jsx's route guard),
  // so it shares that same '/super-admin' -> 'super_admin' mapping.
  if (pathname.startsWith('/super-admin')) return 'super_admin';
  if (pathname.startsWith('/brand-admin')) return 'brand_admin';
  if (pathname.startsWith('/service-provider')) return 'service_provider';
  return 'customer';
}

export class ApiError extends Error {
  constructor(status, message, details, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
    // Machine-readable reason from the backend envelope (error.code), e.g.
    // PRICE_CHANGED, OFFERING_NOT_BOOKABLE — lets screens react without
    // parsing the message.
    this.code = code;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export function getStoredTokens(portal = getCurrentPortal()) {
  if (typeof window === 'undefined') return { accessToken: null, refreshToken: null };
  const specificAccess = localStorage.getItem(`ncc_access_token_${portal}`);
  const specificRefresh = localStorage.getItem(`ncc_refresh_token_${portal}`);

  if (specificAccess || specificRefresh) {
    return {
      accessToken: specificAccess,
      refreshToken: specificRefresh,
    };
  }

  // Fallback to legacy single key for backwards compatibility
  const legacyAccess = localStorage.getItem('ncc_access_token');
  const legacyRefresh = localStorage.getItem('ncc_refresh_token');
  if (legacyAccess || legacyRefresh) {
    return {
      accessToken: legacyAccess,
      refreshToken: legacyRefresh,
    };
  }

  return { accessToken: null, refreshToken: null };
}

export function storeTokens({ accessToken, refreshToken }, portal = getCurrentPortal()) {
  if (typeof window === 'undefined') return;
  if (accessToken) localStorage.setItem(`ncc_access_token_${portal}`, accessToken);
  if (refreshToken) localStorage.setItem(`ncc_refresh_token_${portal}`, refreshToken);

  // Maintain legacy keys when working in customer portal
  if (portal === 'customer') {
    if (accessToken) localStorage.setItem('ncc_access_token', accessToken);
    if (refreshToken) localStorage.setItem('ncc_refresh_token', refreshToken);
  }
}

export function clearTokens(portal = getCurrentPortal()) {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(`ncc_access_token_${portal}`);
  localStorage.removeItem(`ncc_refresh_token_${portal}`);

  if (portal === 'customer') {
    localStorage.removeItem('ncc_access_token');
    localStorage.removeItem('ncc_refresh_token');
  }
}

/**
 * Surfaces a failure to the global toast provider (context/ToastContext.jsx),
 * which listens for this event. Deliberately not every error:
 *
 *  - a network failure or a 5xx is always worth showing — something is broken
 *    and the screen has no better information than we do;
 *  - a 4xx on a mutating request is a user action that visibly didn't happen
 *    ("couldn't add to cart"), so it needs saying;
 *  - a 4xx on a GET is usually an optional resource the caller already handles
 *    with a fallback (LogoContext's catch, an empty list), and toasting it
 *    would fire noise on ordinary screens;
 *  - a 401 is the session-expiry path, already handled by refresh + the
 *    `auth:unauthorized` redirect — a toast on top of that is just confusing.
 */
function reportError(err, { method, silentError }) {
  if (silentError || typeof window === 'undefined') return;
  if (!(err instanceof ApiError)) return;
  if (err.status === 401) return;

  const isNetwork = err.status === 0;
  const isServer = err.status >= 500;
  const isFailedMutation = err.status >= 400 && err.status < 500 && method !== 'GET';
  if (!isNetwork && !isServer && !isFailedMutation) return;

  window.dispatchEvent(new CustomEvent('api:error', { detail: { message: err.message, status: err.status } }));
}

async function rawRequest(path, { method = 'GET', body, accessToken, envelope = false, responseType = 'json' } = {}) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  let res;
  try {
    const deviceId = getDeviceId();
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        // Only the OTP resend / forgot-password rate limiter reads this
        // (backend/src/middleware/otpRateLimit.js) — harmless on every other
        // route, so it's simplest to just always send it.
        ...(deviceId ? { 'X-Device-Id': deviceId } : {}),
      },
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }

  if (res.ok && responseType === 'text') return res.text();
  // File downloads (e.g. the partner export): the file plus the name the server gave it.
  if (res.ok && responseType === 'blob') return { blob: await res.blob(), filename: (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'download', count: Number(res.headers.get('X-Record-Count') || 0) };

  let json;
  try {
    json = await res.json();
  } catch {
    throw new ApiError(res.status, 'Malformed response from server');
  }

  if (!res.ok) {
    throw new ApiError(res.status, json?.error?.message || 'Request failed', json?.error?.details, json?.error?.code);
  }
  return envelope ? json : json.data;
}

const refreshInFlightByPortal = {};

async function refreshAccessToken(portal = getCurrentPortal()) {
  const { refreshToken } = getStoredTokens(portal);
  if (!refreshToken) throw new ApiError(401, 'No refresh token available');

  if (!refreshInFlightByPortal[portal]) {
    refreshInFlightByPortal[portal] = rawRequest('/auth/refresh', { method: 'POST', body: { refreshToken } })
      .then((data) => {
        storeTokens(data, portal);
        return data;
      })
      .finally(() => {
        delete refreshInFlightByPortal[portal];
      });
  }
  return refreshInFlightByPortal[portal];
}

/**
 * apiRequest('/catalog/categories') — public GET.
 * apiRequest('/bookings', { method: 'POST', body: {...}, auth: true }) — attaches
 * the stored access token for the active portal and retries once via /auth/refresh on a 401.
 */
export async function apiRequest(
  path, 
  { 
    method = 'GET', 
    body, 
    auth = false, 
    accessToken: explicitToken, 
    portal: explicitPortal, 
    envelope = false, 
    responseType = 'json',
    silentError = false 
  } = {}
) {
  if (!auth) {
    try {
      return await rawRequest(path, { method, body, envelope, responseType });
    } catch (err) {
      reportError(err, { method, silentError });
      throw err;
    }
  }

  const portal = explicitPortal || getCurrentPortal();
  const accessToken = explicitToken || getStoredTokens(portal).accessToken;

  try {
    return await rawRequest(path, { method, body, accessToken, envelope, responseType });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && accessToken) {
      try {
        const refreshed = await refreshAccessToken(portal);
        return await rawRequest(path, { method, body, accessToken: refreshed.accessToken, envelope, responseType });
      } catch (refreshErr) {
        if (refreshErr instanceof ApiError && refreshErr.status === 401) {
          clearTokens(portal);
          localStorage.removeItem(`ncc_user_${portal}`);
          if (portal === 'customer') {
            localStorage.removeItem('ncc_user');
          }
          window.dispatchEvent(new CustomEvent('auth:unauthorized', { detail: { portal } }));
        }
        reportError(refreshErr, { method, silentError });
        throw refreshErr;
      }
    }
    reportError(err, { method, silentError });
    throw err;
  }
}

/** Authenticated file download, with the same portal/token refresh as JSON calls. */
export async function apiDownload(path) {
  const portal = getCurrentPortal();
  let token = getStoredTokens(portal).accessToken;
  const request = () => fetch(`${BASE_URL}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  let response;
  try {
    response = await request();
    if (response.status === 401 && token) {
      token = (await refreshAccessToken(portal)).accessToken;
      response = await request();
    }
    if (!response.ok) {
      const json = await response.json();
      throw new ApiError(response.status, json?.error?.message || 'Download failed', json?.error?.details);
    }
    return await response.blob();
  } catch (err) {
    const error = err instanceof ApiError ? err : new ApiError(0, 'Cannot download the file. Check your connection');
    reportError(error, { method: 'GET' });
    throw error;
  }
}

/** Multipart upload with real byte progress and the portal's refresh path. */
export async function apiUpload(path, body, onProgress = () => {}) {
  const portal = getCurrentPortal();
  const send = token => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE_URL}${path}`);
    if(token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = e => { if(e.lengthComputable) onProgress(Math.round(e.loaded/e.total*100)); };
    xhr.onerror = () => reject(new ApiError(0, 'Cannot upload the file. Check your connection.'));
    xhr.onload = () => {
      let json;
      try {json=JSON.parse(xhr.responseText);} catch {reject(new ApiError(xhr.status,'Malformed upload response'));return;}
      if(xhr.status<200||xhr.status>=300) reject(new ApiError(xhr.status,json?.error?.message||'Upload failed',json?.error?.details));
      else resolve(json.data);
    };
    xhr.send(body);
  });
  const token=getStoredTokens(portal).accessToken;
  try {return await send(token);} catch(err) {
    if(err.status===401&&token) return send((await refreshAccessToken(portal)).accessToken);
    throw err;
  }
}
