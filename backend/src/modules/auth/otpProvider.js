import { env, isSmsIndiaHubConfigured, isProd, isMockOtpEnabled } from '../../config/env.js';
import { ApiError } from '../../middleware/errorHandler.js';

// Behind an interface so a real SMS/email vendor drops in without touching
// auth.service.js — set OTP_PROVIDER=smsindiahub in .env once SMSINDIAHUB_*
// credentials are set (BACKEND_CONTEXT.md §9 — resolved: SMSIndiaHub chosen).
// The frontend's OTP screens are pure UI simulation for 3 of the 4 portals
// still (see frontend/docs/PHASE13_INTEGRATION.md); this only changes how the
// code reaches the user, not the verify flow itself.
// Set OTP_PROVIDER=test in the e2e webServer's env (playwright.config.js) so specs
// can read the real code back via GET /_dev/last-otp/:identifier (dev.routes.js) —
// that route only ever mounts under NODE_ENV=test, never dev/prod, so this in-memory
// store is not a real credential leak outside automated test runs.
const lastCodeByIdentifier = new Map();

// SMSIndiaHub's SendSMS is a plain GET with query-string auth (no HMAC/OAuth) —
// https://cloud.smsindiahub.in/api/mt/SendSMS?user=...&password=...&senderid=...
// &channel=2&DCS=0&flashsms=0&number=91XXXXXXXXXX&text=...&EntityId=...&dlttemplateid=...
// DLT (TRAI) rules require `text` to byte-match the entity's registered template
// exactly (only the {#var#} slot varies) — that's why the template itself lives in
// env (SMSINDIAHUB_OTP_TEMPLATE), not hardcoded here: a template mismatch is
// silently dropped by the carrier, not a clean API error, so it must be
// operator-configurable without a code change.
async function sendViaSmsIndiaHub({ identifier, code, purpose }) {
  if (!isSmsIndiaHubConfigured) {
    if (isProd) throw new ApiError(500, 'SMSIndiaHub is not configured — cannot send OTP in production');
    console.warn('[otp:smsindiahub] Not configured (SMSINDIAHUB_USERNAME/PASSWORD/SENDER_ID missing) — falling back to console log for local dev.');
    console.log(`[otp:smsindiahub:unconfigured] ${purpose} code for ${identifier}: ${code}`);
    return;
  }

  const number = identifier.replace(/\D/g, '');
  if (!number) throw new ApiError(400, 'OTP delivery requires a phone number, not an email, for the smsindiahub provider');

  const text = env.smsIndiaHub.otpTemplate.replace('{code}', code);
  const params = new URLSearchParams({
    user: env.smsIndiaHub.username,
    password: env.smsIndiaHub.password,
    senderid: env.smsIndiaHub.senderId,
    channel: env.smsIndiaHub.channel,
    DCS: '0',
    flashsms: '0',
    number,
    text,
    route: 'clickhere',
    EntityId: env.smsIndiaHub.entityId,
    dlttemplateid: env.smsIndiaHub.dltTemplateId,
  });

  const res = await fetch(`${env.smsIndiaHub.baseUrl}?${params.toString()}`);
  if (!res.ok) {
    throw new ApiError(502, `SMSIndiaHub request failed with HTTP ${res.status}`);
  }
  // SMSIndiaHub returns 200 with an error description in the body on
  // rejection (e.g. bad sender id, DLT mismatch) rather than a non-2xx
  // status — surface that instead of reporting a false success.
  const body = await res.text();
  if (/error|invalid|fail/i.test(body)) {
    throw new ApiError(502, `SMSIndiaHub rejected the SMS: ${body.slice(0, 300)}`);
  }
}

const providers = {
  stub: {
    async send({ identifier, code, purpose }) {
      console.log(`[otp:stub] ${purpose} code for ${identifier}: ${code}`);
    },
  },
  test: {
    async send({ identifier, lookupIdentifier, code, purpose }) {
      // Tests retrieve the OTP by the login identifier. Delivery may go to a
      // different channel (for example: email username, registered phone SMS).
      lastCodeByIdentifier.set(lookupIdentifier || identifier, { code, purpose });
    },
  },
  smsindiahub: {
    send: sendViaSmsIndiaHub,
  },
};

export function getLastOtpForTesting(identifier) {
  return lastCodeByIdentifier.get(identifier) || null;
}

export function generateOtpCode() {
  return String(Math.floor(100000 + Math.random() * 900000)); // 6 digits, never starts with 0
}

// Email codes (partner registration verifies an email address). Sent through an
// HTTPS email API so no mail library is needed: EMAIL_PROVIDER=resend or brevo,
// with EMAIL_API_KEY and EMAIL_FROM (e.g. "NCC <no-reply@nigamcarecompany.com>").
async function sendEmailOtp({ identifier, code, purpose }) {
  const provider = (process.env.EMAIL_PROVIDER || '').toLowerCase(), key = process.env.EMAIL_API_KEY, from = process.env.EMAIL_FROM;
  const subject = 'Your Nigam Care verification code';
  const text = `Your Nigam Care verification code is ${code}. It expires in 10 minutes. Do not share it with anyone.`;
  if (!provider || !key || !from) {
    // The fixed test code still works, so a demo server can carry on without email.
    if (isProd && !isMockOtpEnabled) throw new ApiError(503, 'Email verification is not set up yet. Please contact NCC support.');
    console.log(`[otp:email:unconfigured] ${purpose} code for ${identifier}: ${isProd ? '(hidden)' : code}`);
    return;
  }
  const name = from.match(/^(.*)<(.+)>$/);
  const request = provider === 'brevo'
    ? { url: 'https://api.brevo.com/v3/smtp/email', headers: { 'api-key': key }, body: { sender: name ? { name: name[1].trim(), email: name[2].trim() } : { email: from }, to: [{ email: identifier }], subject, textContent: text } }
    : { url: 'https://api.resend.com/emails', headers: { Authorization: `Bearer ${key}` }, body: { from, to: [identifier], subject, text } };
  const res = await fetch(request.url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...request.headers }, body: JSON.stringify(request.body) });
  if (!res.ok) throw new ApiError(502, `Could not send the email code (HTTP ${res.status}). Please try again.`);
}

export async function sendOtp({ identifier, lookupIdentifier, code, purpose }) {
  if (env.otpProvider !== 'test' && identifier.includes('@')) return sendEmailOtp({ identifier, code, purpose });
  const provider = providers[env.otpProvider] || providers.stub;
  await provider.send({ identifier, lookupIdentifier, code, purpose });
}

/** Masks a phone/email for display, matching what the frontend's OTP screen shows (e.g. "98******10", "j***@example.com"). */
export function maskIdentifier(identifier) {
  if (identifier.includes('@')) {
    const [user, domain] = identifier.split('@');
    return `${user.slice(0, 1)}${'*'.repeat(Math.max(user.length - 1, 1))}@${domain}`;
  }
  if (identifier.length <= 4) return '*'.repeat(identifier.length);
  return `${identifier.slice(0, 2)}${'*'.repeat(identifier.length - 4)}${identifier.slice(-2)}`;
}
