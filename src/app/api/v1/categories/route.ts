/**
 * WealthOS - Categories API Route
 * GET /api/v1/categories - List categories (system defaults + user custom) with hierarchy tree
 * POST /api/v1/categories - Create a custom category
 */

import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { AuthService } from '@/lib/auth';
import { CreateCategorySchema } from '@/lib/validators';
import { DefaultCategoriesService } from '@/services/default-categories';
import { AuditService } from '@/services/audit-service';
import { connectToDatabase } from '@/lib/mongodb';
import { Category } from '@/models';
import { ConflictError, ValidationError } from '@/lib/errors/app-error';
import { HttpStatus } from '@/lib/constants/http-status';
import { ResponseMessages } from '@/lib/constants/messages';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { AuditAction, AuditEntityType, CategoryType } from '@/types/enums';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    // Ensure system default categories exist
    await DefaultCategoriesService.ensureDefaultCategories();

    const searchParams = request.nextUrl.searchParams;
    const type = searchParams.get('type') as CategoryType | null;
    const includeInactive = searchParams.get('includeInactive') === 'true';

    const filter: Record<string, unknown> = {
      $or: [{ userId: user._id }, { isDefault: true, userId: null }],
    };

    if (type) {
      filter.type = type;
    }

    if (!includeInactive) {
      filter.isActive = true;
    }

    const categories = await Category.find(filter)
      .sort({ isDefault: -1, name: 1 })
      .lean();

    // Build hierarchical tree
    const parentCategories = categories.filter((c) => !c.parentId);
    const childCategories = categories.filter((c) => Boolean(c.parentId));

    const tree = parentCategories.map((parent) => ({
      ...parent,
      subcategories: childCategories.filter(
        (child) => child.parentId && child.parentId.toString() === parent._id.toString()
      ),
    }));

    return ApiResponseHandler.success({
      categories,
      tree,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    const validated = CreateCategorySchema.parse(body);

    await connectToDatabase();

    // If parentId is provided, validate that the parent exists and has the same type
    if (validated.parentId) {
      const parent = await Category.findOne({
        _id: validated.parentId,
        $or: [{ userId: user._id }, { isDefault: true, userId: null }],
      }).lean();

      if (!parent) {
        throw new ValidationError('Parent category not found or access denied');
      }

      if (parent.type !== validated.type) {
        throw new ValidationError('Parent category must belong to the same category type (Income/Expense)');
      }
    }

    // Check duplicate name for this user within the same category type
    const duplicate = await Category.findOne({
      $or: [{ userId: user._id }, { isDefault: true, userId: null }],
      name: { $regex: new RegExp(`^${validated.name.trim()}$`, 'i') },
      type: validated.type,
      parentId: validated.parentId ? new mongoose.Types.ObjectId(validated.parentId) : null,
      isActive: true,
    }).lean();

    if (duplicate) {
      throw new ConflictError(ResponseMessages.CATEGORY_NAME_DUPLICATE);
    }

    const category = await Category.create({
      userId: user._id,
      name: validated.name.trim(),
      type: validated.type,
      parentId: validated.parentId ? new mongoose.Types.ObjectId(validated.parentId) : null,
      icon: validated.icon || 'tag',
      color: validated.color || '#64748B',
      isDefault: false,
      isActive: true,
    });

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    await AuditService.log({
      userId: user._id,
      entityType: AuditEntityType.CATEGORY,
      entityId: category._id,
      action: AuditAction.CREATE,
      newValues: { name: category.name, type: category.type, parentId: category.parentId },
      ipAddress,
      userAgent,
    });

    return ApiResponseHandler.success(category.toJSON(), HttpStatus.CREATED);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
