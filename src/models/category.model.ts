/**
 * WealthOS - Category Model
 * Categorizes income and expense streams with support for hierarchy and system defaults.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { CategoryType } from '@/types/enums';
import { ICategory } from '@/types/models';

export interface CategoryDocument extends Omit<ICategory, '_id'>, Document { }

const CategorySchema = new Schema<CategoryDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null, // Null indicates a platform-wide default category
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Category name is required'],
      trim: true,
      maxlength: [100, 'Category name cannot exceed 100 characters'],
    },
    type: {
      type: String,
      enum: Object.values(CategoryType),
      required: [true, 'Category type is required'],
      index: true,
    },
    parentId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
      index: true,
    },
    icon: {
      type: String,
      default: 'tag',
      trim: true,
    },
    color: {
      type: String,
      default: '#64748B',
      trim: true,
      match: [/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Color must be a valid hex code'],
    },
    isDefault: {
      type: Boolean,
      default: false,
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
    collection: 'categories',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      virtuals: true,
    },
  }
);

// Indexes
CategorySchema.index({ userId: 1, type: 1 });
CategorySchema.index({ isDefault: 1, type: 1 });
CategorySchema.index({ userId: 1, name: 1, type: 1 });

export const Category: Model<CategoryDocument> =
  mongoose.models.Category || mongoose.model<CategoryDocument>('Category', CategorySchema);
