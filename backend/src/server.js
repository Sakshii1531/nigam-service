import { migrateLegacyProviders } from './modules/provider-onboarding/eligibility.service.js';
import { migrateApplications, sweepExpiredLicences, runEkycReminders } from './modules/provider-onboarding/partnerApplication.service.js';
import { ensureAsmPermissions } from './modules/super-admin/asmArea.js';
import { runPoliceReminders } from './modules/provider-onboarding/policeVerification.service.js';
import { expireKitCheckouts } from './modules/provider-onboarding/kit.service.js';
import { billingSweep } from './modules/brand-crm/billing.service.js';
import http from 'node:http';
import { runCallbackSweep } from './modules/brand-crm/ticketComm.service.js';
import { createApp } from './app.js';
import { connectDB, ensureIndexes } from './config/db.js';
import { registerAllModels } from './config/registerModels.js';
import { env } from './config/env.js';
import { initSockets } from './sockets/index.js';
import { expireStaleServiceRequests, sweepExpiredAssignments } from './modules/service-requests/serviceRequest.service.js';
import { expireStaleSearches, expireUnpaidBookings, reconcileCancelledBookings } from './modules/booking/booking.service.js';
import { reconcilePendingPayments } from './modules/payments-wallet/paymentSettlement.service.js';
import { autoCloseCompletedClaims } from './modules/partner-warranty/partnerWarrantyJob.service.js';
import { runSlaSweep } from './modules/partner-warranty/claimSla.service.js';
import { runWebhookSweep } from './modules/partner-warranty/claimWebhooks.service.js';
import { runGrowthSweep } from './modules/partner-growth/progress.service.js';
import { runAmcScheduleSweep } from './modules/amc/amcSchedule.service.js';
import { runAmcExpirySweep } from './modules/amc/amcLifecycle.service.js';

async function main() {
  const modelCount = await registerAllModels();
  console.log(`[server] registered ${modelCount} models`);

  // Two things that silently lock everyone out of a hosted deployment if they
  // go unnoticed: the stub OTP provider only writes codes to this log, and the
  // fixed demo code is off unless explicitly configured.
  if (env.nodeEnv === 'production') {
    if (env.mockOtpCode) {
      console.warn('[server] WARNING: MOCK_OTP_CODE is set — a fixed OTP will be accepted for every login. Unset it once a real SMS provider is configured.');
    }
    if (env.otpProvider === 'stub' && !env.mockOtpCode) {
      console.warn('[server] WARNING: OTP_PROVIDER=stub in production and no MOCK_OTP_CODE — codes are only written to this log, so nobody can complete a login. Configure OTP_PROVIDER=smsindiahub (with SMSINDIAHUB_* credentials) or set MOCK_OTP_CODE for a demo deployment.');
    }
  }
  await connectDB();
  await ensureIndexes();
  await migrateLegacyProviders();
  await migrateApplications();
  await ensureAsmPermissions();
  await reconcileCancelledBookings();
  await expireStaleServiceRequests();

  const app = createApp();
  const httpServer = http.createServer(app);
  initSockets(httpServer);

  const server = httpServer.listen(env.port, () => {
    console.log(`[server] listening on :${env.port} (${env.nodeEnv}), Socket.IO attached`);
  });

  // Backstop for the per-assignment 60s dispatch timers, which don't survive a
  // restart, plus the 30-minute search cut-off. Runs once at boot (anything
  // that expired while we were down) and then every 15s.
  let sweeping = false;
  const runDispatchSweep = async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      // Give up on searches past their window first, so the assignment sweep
      // doesn't pass those bookings on to yet another provider.
      await expireKitCheckouts();
      // Money first: settle anything Razorpay captured that the customer's browser
      // never reported, then cancel advances that were never paid.
      await reconcilePendingPayments();
      const unpaid = await expireUnpaidBookings();
      if (unpaid.expired) console.log(`[payment-expiry] cancelled ${unpaid.expired} booking(s) whose advance was never paid`);
      await expireStaleServiceRequests();
      const { expired } = await expireStaleSearches();
      if (expired) console.log(`[search-expiry] stopped searching for ${expired} booking(s) after 30 minutes`);
      const { passedOn } = await sweepExpiredAssignments();
      if (passedOn) console.log(`[dispatch-sweep] passed on ${passedOn} unanswered assignment(s)`);
    } catch (err) {
      console.warn('[dispatch-sweep] failed:', err.message);
    } finally {
      sweeping = false;
    }
  };
  runDispatchSweep();
  const sweepTimer = setInterval(runDispatchSweep, 15000);

  // Partner warranty: close claims whose service was completed but never
  // confirmed by the customer (docs/partner-warranty Phase 7). Hourly is plenty
  // for a 72-hour window.
  const runWarrantyAutoClose = () =>
    autoCloseCompletedClaims()
      .then(({ closed }) => closed && console.log(`[partner-warranty] auto-closed ${closed} completed claim(s)`))
      .catch((err) => console.warn('[partner-warranty] auto-close failed:', err.message));
  runWarrantyAutoClose();
  const warrantyTimer = setInterval(runWarrantyAutoClose, 60 * 60 * 1000);

  // Service partners: a verified driving licence past its expiry date must be uploaded again.
  const runLicenceExpiry = () =>
    sweepExpiredLicences()
      .then(({ expired }) => expired && console.log(`[service-partners] ${expired} driving licence(s) expired; renewal requested`))
      .catch((err) => console.warn('[service-partners] licence expiry check failed:', err.message));
  runLicenceExpiry();
  const licenceTimer = setInterval(runLicenceExpiry, 60 * 60 * 1000);
  // E-KYC reminders to registered partners on day 3 and day 7, then a call.
  const runEkycReminderSweep = () =>
    runEkycReminders()
      .then(({ sent, flagged }) => sent && console.log(`[service-partners] ${sent} E-KYC reminder(s) sent, ${flagged} flagged for a call`))
      .catch((err) => console.warn('[service-partners] E-KYC reminders failed:', err.message));
  runEkycReminderSweep();
  const ekycTimer = setInterval(runEkycReminderSweep, 60 * 60 * 1000);
  // Police verification every 2 months: reminders before, on and after the due date.
  const runPoliceReminderSweep = () =>
    runPoliceReminders()
      .then(({ sent }) => sent && console.log(`[service-partners] ${sent} police verification reminder(s) sent`))
      .catch((err) => console.warn('[service-partners] police verification reminders failed:', err.message));
  runPoliceReminderSweep();
  const policeTimer = setInterval(runPoliceReminderSweep, 60 * 60 * 1000);

  // Partner warranty SLA: warnings at 80 %, breaches at 100 % (Phase 9).
  let slaRunning = false;
  const runWarrantySla = async () => {
    if (slaRunning) return;
    slaRunning = true;
    try {
      const { warnings, breaches } = await runSlaSweep();
      if (warnings || breaches) console.log(`[partner-warranty] SLA sweep: ${warnings} warning(s), ${breaches} breach(es)`);
    } catch (err) {
      console.warn('[partner-warranty] SLA sweep failed:', err.message);
    } finally {
      slaRunning = false;
    }
  };
  runWarrantySla();
  const slaTimer = setInterval(runWarrantySla, 5 * 60 * 1000);

  // Brand CRM webhooks: deliver due events every minute (Phase 10).
  let webhooksRunning = false;
  const runWarrantyWebhooks = async () => {
    if (webhooksRunning) return;
    webhooksRunning = true;
    try {
      const { delivered, failed } = await runWebhookSweep();
      if (delivered || failed) console.log(`[partner-warranty] webhooks: ${delivered} delivered, ${failed} failed`);
    } catch (err) {
      console.warn('[partner-warranty] webhook sweep failed:', err.message);
    } finally {
      webhooksRunning = false;
    }
  };
  const webhookTimer = setInterval(runWarrantyWebhooks, 60 * 1000);

  let callbacksRunning=false;
  const callbackTimer=setInterval(async()=>{if(callbacksRunning)return;callbacksRunning=true;try{await runCallbackSweep();}catch(e){console.warn('[callbacks] sweep failed:',e.message);}finally{callbacksRunning=false;}},60000);

  let billingRunning = false;
  const runBillingSweep = async () => {
    if (billingRunning) return;
    billingRunning = true;
    try { await billingSweep(); } catch (err) { console.warn('[brand-billing] sweep failed:', err.message); }
    finally { billingRunning = false; }
  };
  runBillingSweep();
  const billingTimer = setInterval(runBillingSweep, 60 * 60 * 1000);

  // Partner Growth & Welfare: anniversaries, unlocks and ended schemes, hourly.
  let growthRunning = false;
  const runGrowth = async () => {
    if (growthRunning) return;
    growthRunning = true;
    try { await runGrowthSweep(); } catch (err) { console.warn('[partner-growth] sweep failed:', err.message); }
    finally { growthRunning = false; }
  };
  runGrowth();
  const growthTimer = setInterval(runGrowth, 60 * 60 * 1000);

  // AMC v2: auto-generate service tickets for due scheduled visits, hourly.
  let amcScheduleRunning = false;
  const runAmcSchedule = async () => {
    if (amcScheduleRunning) return;
    amcScheduleRunning = true;
    try {
      const { generated, assigned } = await runAmcScheduleSweep();
      if (generated) console.log(`[amc-schedule] generated ${generated} ticket(s), assigned ${assigned}`);
    } catch (err) {
      console.warn('[amc-schedule] sweep failed:', err.message);
    } finally {
      amcScheduleRunning = false;
    }
  };
  runAmcSchedule();
  const amcScheduleTimer = setInterval(runAmcSchedule, 60 * 60 * 1000);

  // AMC v2: automated expiry transitions & deduped 30/15/7-day reminders, hourly.
  let amcExpiryRunning = false;
  const runAmcExpiry = async () => {
    if (amcExpiryRunning) return;
    amcExpiryRunning = true;
    try {
      const { expired, expiringSoon, reminded } = await runAmcExpirySweep();
      if (expired || expiringSoon || reminded) {
        console.log(`[amc-expiry] ${expired} expired, ${expiringSoon} expiring soon, ${reminded} reminder(s) checked`);
      }
    } catch (err) {
      console.warn('[amc-expiry] sweep failed:', err.message);
    } finally {
      amcExpiryRunning = false;
    }
  };
  runAmcExpiry();
  const amcExpiryTimer = setInterval(runAmcExpiry, 60 * 60 * 1000);

  const shutdown = (signal) => {
    clearInterval(amcExpiryTimer);
    clearInterval(amcScheduleTimer);
    clearInterval(growthTimer);
    clearInterval(billingTimer);
    clearInterval(callbackTimer);
    console.log(`[server] ${signal} received, shutting down`);
    clearInterval(sweepTimer);
    clearInterval(warrantyTimer); clearInterval(licenceTimer); clearInterval(ekycTimer); clearInterval(policeTimer);
    clearInterval(slaTimer);
    clearInterval(webhookTimer);
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] failed to start:', err);
  process.exit(1);
});
