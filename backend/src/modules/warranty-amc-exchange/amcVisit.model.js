import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

const amcVisitSchema = new mongoose.Schema(
  {
    subscription: { type: mongoose.Schema.Types.ObjectId, ref: 'AMCSubscription', required: true, index: true },
    itemKey: { type: String, default: 'main', trim: true }, // 'AC', 'Chimney', 'RO' for combos
    categoryKey: { type: String, default: null, trim: true },
    visitNumber: { type: Number, required: true },
    visitType: { type: String, enum: ['scheduled', 'breakdown'], default: 'scheduled' },
    scheduledDate: { type: Date, index: true },
    serviceRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceRequest', default: null, index: true },
    job: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', default: null },
    serviceProvider: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProvider', default: null },
    status: {
      type: String,
      enum: ['Scheduled', 'Ticket Pending', 'Assigned', 'Pending Approval', 'Completed', 'Missed', 'Cancelled'],
      default: 'Scheduled',
      index: true,
    },
    // Partner payout lifecycle (decoupled from customer revenue).
    partnerPayoutAmount: { type: Number, default: 0, min: 0 },
    payoutStatus: {
      type: String,
      enum: ['Not Due', 'Pending Approval', 'Approved', 'Paid', 'On Hold'],
      default: 'Not Due',
      index: true,
    },
    payoutApprovedAt: Date,
    payoutApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    payoutPaidAt: Date,
    payoutReference: String,
    payoutNote: String,
    beforePhotos: { type: [String], default: [] },
    afterPhotos: { type: [String], default: [] },
    tasks: [{ label: String, done: Boolean, note: String, urgent: Boolean }],
    notes: String,
  },
  { timestamps: true },
);

// Prevent duplicate scheduled visits for the same subscription + appliance item + visit number.
amcVisitSchema.index(
  { subscription: 1, itemKey: 1, visitNumber: 1 },
  { unique: true, partialFilterExpression: { visitType: 'scheduled' } },
);

applyStandardPlugins(amcVisitSchema);

export const AMCVisit = mongoose.models.AMCVisit || mongoose.model('AMCVisit', amcVisitSchema);
