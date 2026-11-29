import { Permission } from '../auth/permission.model.js';

export const WELFARE_PERMISSIONS = [
  { key: 'welfare:manage', description: 'Manage partner ranks, loyalty, benefits, recognition and job eligibility', domain: 'welfare' },
  { key: 'welfare:review', description: 'Review and approve partner benefit claims', domain: 'welfare' },
  { key: 'welfare:finance', description: 'Record payouts for approved partner benefit claims', domain: 'welfare' },
];

/**
 * Makes the three permissions selectable on the Roles & Permissions page. It
 * does not give them to anyone: an admin decides which roles hold them.
 */
export async function ensureWelfarePermissions() {
  for (const p of WELFARE_PERMISSIONS) {
    await Permission.updateOne({ key: p.key }, { $setOnInsert: { ...p, scope: 'platform' } }, { upsert: true });
  }
}
