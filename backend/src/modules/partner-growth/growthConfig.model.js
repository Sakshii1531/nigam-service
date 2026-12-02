import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

// Career ranks, loyalty milestones and module settings for Partner Growth &
// Welfare (client brief, Nov 2026). One document, edited by the super admin.
// Ranks and milestones carry a stable `key`: benefits and history refer to
// that, so renaming one never breaks either.

const rankSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    abbr: { type: String, required: true },
    name: { type: String, required: true },
    minJobs: { type: Number, required: true, min: 0 },
    minRating: { type: Number, default: 0, min: 0, max: 5 },
    color: { type: String, default: '#0B2A6B' },
    icon: { type: String, default: 'shield' },
    description: { type: String, default: '' },
    perks: { type: [String], default: [] },
    requirements: { type: [String], default: [] },
    responsibilities: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
  },
  { _id: false },
);

const milestoneSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    years: { type: Number, required: true, min: 1 },
    title: { type: String, required: true },
    color: { type: String, default: '#D4A017' },
    description: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { _id: false },
);

const growthConfigSchema = new mongoose.Schema(
  {
    // Fixed value + unique index: only one configuration can ever exist.
    singleton: { type: String, default: 'partner-growth', unique: true },
    ranks: [rankSchema],
    milestones: [milestoneSchema],
    settings: {
      jobMilestones: { type: [Number], default: [1, 50, 100, 500, 1000, 5000, 10000, 20000] },
      expiryNoticeDays: { type: Number, default: 7, min: 1 },
      anniversaryReportDays: { type: Number, default: 30, min: 1 },
      // Optional: whoever approves a claim cannot also record its payout.
      separateFinanceApprover: { type: Boolean, default: false },
    },
    // Raised on each save, so two admins cannot overwrite each other unseen.
    revision: { type: Number, default: 1 },
  },
  { timestamps: true },
);

applyStandardPlugins(growthConfigSchema);

export const GrowthConfig = mongoose.models.GrowthConfig || mongoose.model('GrowthConfig', growthConfigSchema);

const rank = (abbr, name, minJobs, color, icon, description, perks = []) => ({
  key: abbr.toLowerCase().replace(/\s+/g, '-'),
  abbr,
  name,
  minJobs,
  minRating: 0,
  color,
  icon,
  description,
  perks,
  requirements: [`${minJobs.toLocaleString('en-IN')} eligible completed jobs`],
  responsibilities: ['Deliver safe, quality service', 'Follow NCC service standards'],
  isActive: true,
});

export const DEFAULT_RANKS = [
  rank('TSP', 'Trainee Service Partner', 0, '#5B7DB1', 'shield', 'The start of your NCC career.'),
  rank('SP', 'Service Partner', 100, '#2563EB', 'shield', 'A proven partner delivering reliable service.'),
  rank('SSP', 'Senior Service Partner', 1000, '#B8860B', 'crown', 'An experienced partner trusted by customers.', ['Special recognition']),
  rank('LSSP', 'Lead SSP', 2500, '#64748B', 'star', 'A senior partner who leads by example.', ['Special recognition']),
  rank('MSP', 'Master Service Partner', 5000, '#C2640C', 'medal', 'A master of the trade.', ['Special recognition']),
  rank('ESP', 'Elite Service Partner', 10000, '#7C3AED', 'crown', 'Among the most accomplished NCC partners.', ['Special recognition']),
  rank('NCP', 'NCC Principal Partner', 20000, '#0B5ED7', 'gem', 'The highest rank in the NCC partner network.', ['Special recognition']),
];

export const DEFAULT_MILESTONES = [
  [1, 'NCC Associate'],
  [3, 'Trusted Partner'],
  [5, 'Loyal Partner'],
  [10, 'Legacy Partner'],
  [15, 'Veteran Partner'],
  [20, 'Lifetime Legacy Partner'],
].map(([years, title]) => ({ key: `year-${years}`, years, title, color: '#D4A017', description: '', isActive: true }));

export async function getGrowthConfig() {
  const existing = await GrowthConfig.findOne({ singleton: 'partner-growth' });
  if (existing) return existing;
  try {
    return await GrowthConfig.create({ ranks: DEFAULT_RANKS, milestones: DEFAULT_MILESTONES });
  } catch (err) {
    // Another worker created it first.
    if (err.code === 11000) return GrowthConfig.findOne({ singleton: 'partner-growth' });
    throw err;
  }
}
