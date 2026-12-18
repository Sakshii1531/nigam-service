// Police verification, repeated every 2 months. It is not part of registration:
// the first copy is due 2 months after a partner joins, and each new one 2
// months after the last accepted copy was uploaded. Kept free of database calls
// so the partner app, the lists and the reminders all read the same rules.
const DAY = 864e5;
export const POLICE_VALID_DAYS = 60;
/** How long before the due date a partner is first asked, and shown as "Due soon". */
export const POLICE_SOON_DAYS = 10;

/** The due date counts from this: the last accepted copy, else the day they joined. */
export const policeBase = provider => provider.policeVerification?.validFrom || provider.joinedAt || provider.createdAt;
/** The same rule for MongoDB aggregations and $expr. */
export const POLICE_BASE_EXPR = { $ifNull: ['$policeVerification.validFrom', { $ifNull: ['$joinedAt', '$createdAt'] }] };
/** A partner whose base date is on or before this is due within `days` days (0 = overdue). */
export const policeCutoff = (days = 0, now = new Date()) => new Date(now.getTime() - (POLICE_VALID_DAYS - days) * DAY);

export function policeView(provider, now = new Date()) {
  const p = provider.policeVerification || {};
  const dueAt = new Date(new Date(policeBase(provider)).getTime() + POLICE_VALID_DAYS * DAY);
  const overdue = dueAt <= now;
  const status = p.status === 'Submitted' ? 'Waiting for check'
    : overdue ? 'Overdue'
    : p.status === 'Rejected' ? 'Upload again'
    : dueAt.getTime() - POLICE_SOON_DAYS * DAY <= now.getTime() ? 'Due soon'
    : p.validFrom ? 'Up to date' : 'Not due yet';
  return {
    status, dueAt, daysLeft: Math.ceil((dueAt - now) / DAY), canUpload: p.status !== 'Submitted',
    lastUploadedAt: p.uploadedAt || null, message: p.status === 'Rejected' ? p.message || '' : '',
    remindersSent: p.remindersSent || 0, lastReminderAt: p.lastReminderAt || null, lastReminderBy: p.lastReminderBy || null,
  };
}

/** Which automatic reminder a partner should have had by now: 10 days before, on the due date, a week after. */
export function policeReminderStage(provider, now = new Date()) {
  const late = (now - (new Date(policeBase(provider)).getTime() + POLICE_VALID_DAYS * DAY)) / DAY;
  return late >= 7 ? 3 : late >= 0 ? 2 : late >= -POLICE_SOON_DAYS ? 1 : 0;
}

/** Filters for the Super Admin list, applied to active partners only. */
export function policeMatch(filter, now = new Date()) {
  const status = 'policeVerification.status', open = { [status]: { $ne: 'Submitted' } };
  if (filter === 'check') return { [status]: 'Submitted' };
  if (filter === 'overdue') return { ...open, policeBase: { $lte: policeCutoff(0, now) } };
  if (filter === 'soon') return { ...open, policeBase: { $gt: policeCutoff(0, now) }, $or: [{ policeBase: { $lte: policeCutoff(POLICE_SOON_DAYS, now) } }, { [status]: 'Rejected' }] };
  return {};
}
