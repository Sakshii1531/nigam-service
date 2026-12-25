import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

// Reusable change history trail for Super Admin location amendments:
// - ASM Base City / Assigned Zone changes & transfers (entityType: 'asm_zone')
// - Service Catalogue availability changes (entityType: 'service_availability')
// - Buy Product availability changes (entityType: 'product_availability')
const locationChangeLogSchema = new mongoose.Schema(
  {
    entityType: {
      type: String,
      enum: ['asm_zone', 'service_availability', 'product_availability'],
      required: true,
      index: true,
    },
    entityId: { type: String, required: true, index: true },
    entityName: { type: String, default: '' },
    action: { type: String, required: true },
    summary: { type: String, required: true },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    changedByName: { type: String, default: 'Super Admin' },
  },
  { timestamps: true },
);

locationChangeLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });

applyStandardPlugins(locationChangeLogSchema);

export const LocationChangeLog =
  mongoose.models.LocationChangeLog || mongoose.model('LocationChangeLog', locationChangeLogSchema);

export async function recordLocationChange({
  entityType,
  entityId,
  entityName = '',
  action,
  summary,
  meta = {},
  actor = null,
}) {
  try {
    await LocationChangeLog.create({
      entityType,
      entityId: String(entityId),
      entityName,
      action,
      summary,
      meta,
      changedBy: actor?.id || actor?._id || null,
      changedByName: actor?.name || actor?.email || 'Super Admin',
    });
  } catch (err) {
    console.warn('[LocationChangeLog] failed to write audit record:', err.message);
  }
}
