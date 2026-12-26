import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';

// Subcategories under a main appliance category for the Spare Parts Catalogue
// hierarchy: Main Category (e.g. "AC") → Subcategory (e.g. "Split AC") → Part.
const sparePartSubcategorySchema = new mongoose.Schema(
  {
    category: { type: String, required: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true, index: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);

sparePartSubcategorySchema.index({ category: 1, name: 1 }, { unique: true });
applyStandardPlugins(sparePartSubcategorySchema);

export const SparePartSubcategory =
  mongoose.models.SparePartSubcategory || mongoose.model('SparePartSubcategory', sparePartSubcategorySchema);
