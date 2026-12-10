import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

export const GROWTH_EVENT_KINDS = [
  'rank', 'jobs', 'loyalty', 'benefit', 'claim', 'payment', 'award', 'certification', 'recognition', 'admin',
];

// A partner's permanent career and benefit history. Rows are only ever added.
// Titles and amounts are copied in, so history reads the same after a rank or
// scheme is renamed, edited or removed. `key` makes each event happen once;
// only the worker whose insert succeeds sends the notification.
const growthEventSchema = new mongoose.Schema(
  {
    partner: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProvider', required: true },
    kind: { type: String, enum: GROWTH_EVENT_KINDS, required: true, index: true },
    key: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    detail: { type: String, default: '' },
    meta: { type: mongoose.Schema.Types.Mixed, default: null },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

growthEventSchema.index({ partner: 1, createdAt: -1 });
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace']) {
  growthEventSchema.pre(op, function refuse() {
    throw new Error('Partner history is append-only');
  });
}
applyStandardPlugins(growthEventSchema);

export const GrowthEvent = mongoose.models.GrowthEvent || mongoose.model('GrowthEvent', growthEventSchema);
