import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

// An MCQ in a certification category's question bank. Kept apart from
// ServiceProviderSkill because GET /cms/skills is public: an answer stored on
// the category could be read by anyone. Only super admins read this collection.
const skillQuestionSchema = new mongoose.Schema(
  {
    skill: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProviderSkill', required: true, index: true },
    text: { type: String, required: true },
    options: { type: [String], required: true },
    correctIndex: { type: Number, required: true, min: 0 },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true },
);
skillQuestionSchema.index({ skill: 1, isArchived: 1 });

applyStandardPlugins(skillQuestionSchema);

export const SkillQuestion = mongoose.models.SkillQuestion || mongoose.model('SkillQuestion', skillQuestionSchema);
