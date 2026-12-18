import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

// The catalogue of skills a service provider can be certified in, maintained by
// super-admin. ServiceProvider.specs holds free-text strings today; this gives the
// console a controlled vocabulary to pick from rather than inventing one per
// service provider.
const serviceProviderSkillSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    // Short operational code, e.g. 'AC-SPLIT-INST'.
    code: { type: String, required: true, unique: true, index: true },
    group: { type: String, index: true },
    isActive: { type: Boolean, default: true, index: true },
    // The category's MCQ test. The questions and answers are in SkillQuestion,
    // because this catalogue can be read publicly.
    assessment: {
      enabled: { type: Boolean, default: false },
      totalQuestions: { type: Number, default: 10, min: 1 },
      marksPerQuestion: { type: Number, default: 1, min: 1 },
      passPercent: { type: Number, default: 85, min: 1, max: 100 },
      retakeAllowed: { type: Boolean, default: true },
      retakeAfterHours: { type: Number, default: 24, min: 0 },
      maxAttempts: { type: Number, default: 0, min: 0 }, // 0 = no limit
    },
  },
  { timestamps: true },
);

applyStandardPlugins(serviceProviderSkillSchema);

export const ServiceProviderSkill =
  mongoose.models.ServiceProviderSkill || mongoose.model('ServiceProviderSkill', serviceProviderSkillSchema);
