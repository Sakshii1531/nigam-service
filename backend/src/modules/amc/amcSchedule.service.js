// AMC v2 — Automatic Service Schedule Generator, Duplicate-Safe Auto-Ticket
// Cron & Admin Reschedule.
//
// Design guarantees:
//   - Month-end date clamping (31 Jan + 1 mo → 28/29 Feb, never rolls into Mar).
//   - Idempotent schedule creation via unique partial index
//     { subscription: 1, itemKey: 1, visitNumber: 1 } on AMCVisit.
//   - Atomic claim lock (Scheduled → Ticket Pending) before creating a
//     ServiceRequest, so concurrent sweeps can never create duplicate tickets.
//   - Rollback to Scheduled if ServiceRequest creation fails, so the next sweep retries.
import mongoose from 'mongoose';
import { AMCSubscription } from '../warranty-amc-exchange/amcSubscription.model.js';
import { AMCVisit } from '../warranty-amc-exchange/amcVisit.model.js';
import { ServiceRequest } from '../service-requests/serviceRequest.model.js';
import { assignServiceProvider } from '../service-requests/serviceRequest.service.js';
import { emit as emitNotification } from '../notifications/notification.service.js';
import { logAudit } from '../shared/auditLog.js';
import { ApiError } from '../../middleware/errorHandler.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Safely add `months` while clamping day-of-month to the target month's length. */
export function addMonthsClamped(months, from = new Date()) {
  const end = new Date(from);
  const day = end.getDate();
  end.setDate(1);
  end.setMonth(end.getMonth() + Number(months || 0));
  const lastDay = new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
  end.setDate(Math.min(day, lastDay));
  return end;
}

/** Build visit schedule rows for a subscription (single, multi-visit, or combo). */
export function buildScheduleRows(sub, startDate = new Date()) {
  const snapshot = sub.planSnapshot || {};
  const durationMonths = Number(snapshot.durationMonths || 12);
  const items = Array.isArray(sub.appliances) && sub.appliances.length > 0
    ? sub.appliances
    : [{
        itemKey: 'main',
        categoryKey: sub.applianceCategory,
        label: sub.applianceCategory || 'Appliance',
        visitsTotal: Number(sub.visitsTotal || 0),
        frequencyMonths: snapshot.frequencyMonths ?? null,
        partnerPayoutPerVisit: snapshot.partnerPayoutPerVisit ?? null,
      }];

  const rows = [];
  for (const item of items) {
    const count = Number(item.visitsTotal || 0);
    if (count <= 0) continue;
    const freq = item.frequencyMonths && Number(item.frequencyMonths) > 0
      ? Number(item.frequencyMonths)
      : Math.max(1, Math.floor(durationMonths / count));
    const payout = item.partnerPayoutPerVisit != null
      ? Number(item.partnerPayoutPerVisit)
      : Number(snapshot.partnerPayoutPerVisit || 0);

    for (let n = 1; n <= count; n += 1) {
      rows.push({
        subscription: sub._id,
        itemKey: item.itemKey || 'main',
        categoryKey: item.categoryKey || sub.applianceCategory || null,
        visitNumber: n,
        visitType: 'scheduled',
        scheduledDate: addMonthsClamped(freq * n, startDate),
        status: 'Scheduled',
        partnerPayoutAmount: payout,
        payoutStatus: 'Not Due',
        notes: `${item.label || item.categoryKey || 'AMC'} — Scheduled visit #${n}`,
      });
    }
  }
  return rows;
}

/**
 * Idempotently creates scheduled AMCVisit documents once a subscription becomes
 * Active. Safe to call on webhook retries / duplicate triggers.
 */
export async function generateVisitsForSubscription(sub, startDate = sub?.startDate || new Date()) {
  if (!sub?._id) return { created: 0 };
  const snapshot = sub.planSnapshot || {};
  const isInstant = (sub.activationMode || snapshot.activationMode) === 'instant';
  const hasFrequency = Boolean(
    snapshot.frequencyMonths ||
    (Array.isArray(sub.appliances) && sub.appliances.some((a) => a.frequencyMonths)),
  );
  // Only auto-generate schedules for instant plans or plans with configured frequency.
  if (!isInstant && !hasFrequency) return { created: 0 };

  const rows = buildScheduleRows(sub, startDate);
  if (!rows.length) return { created: 0 };

  let created = 0;
  for (const row of rows) {
    try {
      const res = await AMCVisit.updateOne(
        { subscription: row.subscription, itemKey: row.itemKey, visitNumber: row.visitNumber, visitType: 'scheduled' },
        { $setOnInsert: row },
        { upsert: true },
      );
      if (res.upsertedCount > 0) created += 1;
    } catch (err) {
      // Ignore duplicate key races from concurrent webhook/verify calls.
      if (err?.code !== 11000) throw err;
    }
  }
  return { created };
}

/**
 * Hourly cron sweep: generates ServiceRequests for due scheduled AMC visits
 * whose parent subscription is Active and within `leadTimeDays` of scheduledDate.
 */
export async function runAmcScheduleSweep({ now = new Date() } = {}) {
  // Fetch candidates up to max lead time (60 days); filter each by its plan's exact leadTimeDays.
  const maxWindow = new Date(now.getTime() + 60 * DAY_MS);
  const candidates = await AMCVisit.find({
    visitType: 'scheduled',
    status: 'Scheduled',
    serviceRequest: null,
    scheduledDate: { $ne: null, $lte: maxWindow },
  })
    .populate('subscription')
    .sort({ scheduledDate: 1 })
    .limit(200);

  let generated = 0;
  let assigned = 0;
  let skipped = 0;

  for (const visit of candidates) {
    const sub = visit.subscription;
    if (!sub || !['Active', 'Expiring Soon'].includes(sub.status) || !sub.paid) {
      skipped += 1;
      continue;
    }
    const leadDays = Math.min(60, Math.max(0, Number(sub.planSnapshot?.leadTimeDays ?? 7)));
    const dueAt = new Date(visit.scheduledDate).getTime() - leadDays * DAY_MS;
    if (now.getTime() < dueAt) {
      skipped += 1;
      continue;
    }

    // Atomic lock: only one worker can claim this visit for ticket creation.
    const claimed = await AMCVisit.findOneAndUpdate(
      { _id: visit._id, status: 'Scheduled', serviceRequest: null },
      { $set: { status: 'Ticket Pending' } },
      { new: true },
    );
    if (!claimed) continue;

    let sr = null;
    try {
      const category = visit.categoryKey || sub.applianceCategory || 'Appliance';
      sr = await ServiceRequest.create({
        user: sub.user,
        appliance: sub.appliance || null,
        amcSubscription: sub._id,
        category,
        model: sub.model || undefined,
        serialNo: sub.inspection?.serialNumber || undefined,
        complaintType: 'Performance',
        description: `Scheduled AMC service (${sub.planSnapshot?.name || 'AMC'}) — ${visit.itemKey !== 'main' ? `${visit.itemKey} ` : ''}Visit #${visit.visitNumber} due ${new Date(visit.scheduledDate).toLocaleDateString('en-IN')}.`,
        priority: 'Medium',
        warranty: 'In Warranty',
        requestMode: 'B2C',
        status: 'New',
        zone: sub.address?.city || sub.serviceCity || undefined,
        pincode: sub.address?.pincode || sub.pincode || undefined,
        slaDueAt: new Date(visit.scheduledDate),
        timeline: [
          {
            stepLabel: 'AMC Visit Scheduled',
            done: true,
            timestamp: now,
            description: `Automatically created for AMC ${sub.humanId} (Visit #${visit.visitNumber}).`,
          },
        ],
      });

      await AMCVisit.updateOne(
        { _id: visit._id },
        { $set: { serviceRequest: sr._id } },
      );
      generated += 1;

      // Best-effort auto-allocation; if no partner is online, ticket stays safely in Job Assignment.
      try {
        await assignServiceProvider(sr._id);
        await AMCVisit.updateOne({ _id: visit._id }, { $set: { status: 'Assigned' } });
        assigned += 1;
      } catch {
        // Leave visit in 'Ticket Pending' — admin can manually assign from Job Assignment.
      }

      await emitNotification('amc.update', {
        user: sub.user,
        id: sub.id,
        title: `AMC service scheduled (${category})`,
        message: `Your scheduled ${category} visit #${visit.visitNumber} for ${sub.planSnapshot?.name || 'AMC'} is queued as ${sr.humanId}.`,
        dedupeKey: `amc_visit:${visit._id}:ticket`,
      }).catch(() => {});
    } catch (err) {
      // Roll back so the next hourly sweep retries cleanly.
      await AMCVisit.updateOne(
        { _id: visit._id, serviceRequest: null },
        { $set: { status: 'Scheduled' } },
      ).catch(() => {});
      if (sr?._id) {
        await ServiceRequest.deleteOne({ _id: sr._id }).catch(() => {});
      }
      console.warn(`[amc-schedule] failed to generate ticket for visit ${visit._id}:`, err.message);
    }
  }

  return { generated, assigned, skipped };
}

/** Admin reschedules a future Scheduled AMC visit (before its ticket is created). */
export async function rescheduleVisit(subscriptionId, visitId, { scheduledDate, note = '' }, actor) {
  if (!mongoose.isValidObjectId(subscriptionId) || !mongoose.isValidObjectId(visitId)) {
    throw new ApiError(400, 'Invalid subscription or visit id');
  }
  const nextDate = new Date(scheduledDate);
  if (Number.isNaN(nextDate.getTime())) throw new ApiError(400, 'Enter a valid scheduled date');

  const visit = await AMCVisit.findOne({ _id: visitId, subscription: subscriptionId });
  if (!visit) throw new ApiError(404, 'AMC visit not found');
  if (visit.status !== 'Scheduled' || visit.serviceRequest) {
    throw new ApiError(409, 'Only un-dispatched Scheduled visits can be rescheduled here. Reassign active tickets via Job Assignment.');
  }

  const prevDate = visit.scheduledDate;
  visit.scheduledDate = nextDate;
  if (note.trim()) visit.notes = note.trim();
  await visit.save();

  const sub = await AMCSubscription.findById(subscriptionId).select('user humanId planSnapshot');
  await logAudit({
    user: actor.id,
    action: `AMC ${sub?.humanId || subscriptionId}: rescheduled visit #${visit.visitNumber} (${visit.itemKey}) to ${nextDate.toLocaleDateString('en-IN')}`,
    type: 'System',
    entityType: 'AMCVisit',
    entityId: visit._id,
    meta: { previousDate: prevDate, scheduledDate: nextDate },
  });
  if (sub?.user) {
    await emitNotification('amc.update', {
      user: sub.user,
      id: String(sub._id),
      title: 'AMC visit rescheduled',
      message: `Visit #${visit.visitNumber} for ${sub.planSnapshot?.name || 'your AMC'} has been moved to ${nextDate.toLocaleDateString('en-IN')}.`,
    }).catch(() => {});
  }
  return visit;
}
