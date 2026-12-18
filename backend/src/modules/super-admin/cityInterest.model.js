import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

// Someone who wants NCC in a city it does not serve yet: a partner who lives there
// or a customer whose address is there. One record per person and kind; asking
// again for another city moves the record. `launchedAt` is set when NCC starts
// in that city and the person has been told.
const schema = new mongoose.Schema({
  kind: { type: String, enum: ['partner', 'customer'], required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  serviceProvider: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProvider' },
  name: String,
  phone: String,
  city: { type: String, required: true },
  district: String,
  state: String,
  pincode: String,
  askedAt: { type: Date, default: Date.now },
  launchedAt: { type: Date, default: null, index: true },
}, { timestamps: true });

schema.index({ user: 1, kind: 1 }, { unique: true });
applyStandardPlugins(schema);

export const CityInterest = mongoose.models.CityInterest || mongoose.model('CityInterest', schema);
