import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
const O = mongoose.Schema.Types.ObjectId;

// One row per uploaded police verification document, so NCC keeps every past
// copy. Where the partner stands now is on ServiceProvider.policeVerification.
const schema = new mongoose.Schema({
  serviceProvider: { type: O, ref: 'ServiceProvider', required: true, index: true },
  file: { ref: { type: String, required: true }, contentType: String },
  status: { type: String, enum: ['Submitted', 'Verified', 'Rejected'], default: 'Submitted' },
  uploadedAt: { type: Date, default: Date.now },
  reviewedAt: Date,
  reviewedBy: { type: O, ref: 'User' },
  reviewedByName: String,
  message: String, // why a new copy was needed (shown to the partner)
}, { timestamps: true });
applyStandardPlugins(schema);
export const PoliceVerification = mongoose.models.PoliceVerification || mongoose.model('PoliceVerification', schema);
