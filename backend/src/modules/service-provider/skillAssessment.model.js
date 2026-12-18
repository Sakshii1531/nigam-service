import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

export const ASSESSMENT_STATUSES = ['In Progress', 'Failed', 'Pending Approval', 'Approved', 'Rejected'];

// One partner's attempt at a category's MCQ test. The questions, pass mark and
// marks are copied in when the test starts, so later admin edits never change
// a test already being taken or the result it produced.
const skillAssessmentSchema = new mongoose.Schema(
  {
    provider: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProvider', required: true, index: true },
    skill: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceProviderSkill', required: true, index: true },
    skillName: { type: String, required: true },
    // Set while this attempt is open, waiting for approval or certified, and
    // removed when it is failed or rejected. The unique index means a partner
    // can have only one of those per category, even with two requests at once.
    liveKey: { type: String },
    status: { type: String, enum: ASSESSMENT_STATUSES, default: 'In Progress', index: true },
    // Holds the correct answers, so it is never loaded unless asked for.
    questions: {
      type: [{
        _id: false,
        question: { type: mongoose.Schema.Types.ObjectId, ref: 'SkillQuestion' },
        text: String,
        options: [String],
        correctIndex: Number,
        selectedIndex: { type: Number, default: null },
      }],
      select: false,
    },
    totalQuestions: { type: Number, required: true },
    marksPerQuestion: { type: Number, required: true },
    passPercent: { type: Number, required: true },
    correctCount: Number,
    score: Number,
    totalMarks: Number,
    percentage: Number,
    submittedAt: Date,
    decidedAt: Date,
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    rejectionReason: String,
    // Fixed at approval: what the certificate shows.
    certificateId: String,
    certificateTitle: String,
    partnerName: String,
    partnerCode: String,
  },
  { timestamps: true },
);
skillAssessmentSchema.index({ liveKey: 1 }, { unique: true, sparse: true });
skillAssessmentSchema.index({ certificateId: 1 }, { unique: true, sparse: true });
skillAssessmentSchema.index({ provider: 1, skill: 1, createdAt: -1 });

applyStandardPlugins(skillAssessmentSchema);

export const SkillAssessment = mongoose.models.SkillAssessment || mongoose.model('SkillAssessment', skillAssessmentSchema);
