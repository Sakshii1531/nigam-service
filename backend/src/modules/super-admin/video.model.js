import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

const videoSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    url: String,
    description: String,
    thumbnailUrl: String,
    category: String,
    language: { type: String, enum: ['Hindi', 'English'], default: 'Hindi' },
    tags: { type: [String], default: [] },
    duration: String,
    sizeBytes: Number,
    views: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true }, // published
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true },
);

applyStandardPlugins(videoSchema);

export const Video = mongoose.models.Video || mongoose.model('Video', videoSchema);
