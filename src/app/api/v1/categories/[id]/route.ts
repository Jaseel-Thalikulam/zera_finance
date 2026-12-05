/**
 * WealthOS - Category Detail, Update & Delete API Route
 * GET /api/v1/categories/[id]
 * PATCH /api/v1/categories/[id]
 * DELETE /api/v1/categories/[id]
 */

import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { AuthService } from '@/lib/auth';
import { UpdateCategorySchema } from '@/lib/validators';
import { AuditService } from '@/services/audit-service';
import { connectToDatabase } from '@/lib/mongodb';
import { Category, Transaction } from '@/models';
import {
  ConflictError,
  FinancialIntegrityError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { AuditAction, AuditEntityType } from '@/types/enums';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Checks whether assigning proposedParentId to categoryId would produce a circular hierarchy.
 */
async function wouldCreateCycle(categoryId: string, proposedParentId: string): Promise<boolean> {
  let currentParentId: string | null = proposedParentId;
  const visited = new Set<string>();

  while (currentParentId) {
    if (currentParentId === categoryId) {
      return true;
    }
    if (visited.has(currentParentId)) {
      break;
    }
    visited.add(currentParentId);

    const parentDoc: { parentId?: mongoose.Types.ObjectId | null } | null =
      await Category.findById(currentParentId).select('parentId').lean();
    currentParentId = parentDoc?.parentId ? parentDoc.parentId.toString() : null;
  }

  return false;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new NotFoundError(ResponseMessages.CATEGORY_NOT_FOUND);
    }

    await connectToDatabase();

    const category = await Category.findOne({
      _id: id,
      $or: [{ userId: user._id }, { isDefault: true, userId: null }],
    }).lean();

    if (!category) {
      throw new NotFoundError(ResponseMessages.CATEGORY_NOT_FOUND);
    }

    const subcategories = await Category.find({ parentId: id }).lean();

    return ApiResponseHandler.success({
      category,
      subcategories,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new NotFoundError(ResponseMessages.CATEGORY_NOT_FOUND);
    }

    const body = await request.json();
    const validated = UpdateCategorySchema.parse(body);

    await connectToDatabase();

    const category = await Category.findOne({
      _id: id,
      $or: [{ userId: user._id }, { isDefault: true, userId: null }],
    });

    if (!category) {
      throw new NotFoundError(ResponseMessages.CATEGORY_NOT_FOUND);
    }

    // Default categories cannot be modified by users
    if (category.isDefault || !category.userId) {
      throw new ForbiddenError(ResponseMessages.CATEGORY_CANNOT_DELETE_DEFAULT);
    }

    // Check duplicate name if name is updated
    if (validated.name && validated.name.trim().toLowerCase() !== category.name.toLowerCase()) {
      const duplicate = await Category.findOne({
        $or: [{ userId: user._id }, { isDefault: true, userId: null }],
        name: { $regex: new RegExp(`^${validated.name.trim()}$`, 'i') },
        type: category.type,
        _id: { $ne: id },
        parentId: validated.parentId !== undefined ? validated.parentId : category.parentId,
        isActive: true,
      }).lean();

      if (duplicate) {
        throw new ConflictError(ResponseMessages.CATEGORY_NAME_DUPLICATE);
      }
      category.name = validated.name.trim();
    }

    // Check parentId changes & cycle detection
    if (validated.parentId !== undefined) {
      if (validated.parentId === id) {
        throw new ValidationError('A category cannot be its own parent');
      }

      if (validated.parentId) {
        const isCycle = await wouldCreateCycle(id, validated.parentId);
        if (isCycle) {
          throw new ValidationError('Circular category hierarchy detected');
        }

        const parent = await Category.findOne({
          _id: validated.parentId,
          $or: [{ userId: user._id }, { isDefault: true, userId: null }],
        }).lean();

        if (!parent) {
          throw new ValidationError('Proposed parent category not found');
        }

        if (parent.type !== category.type) {
          throw new ValidationError('Parent category must have the same category type');
        }

        category.parentId = new mongoose.Types.ObjectId(validated.parentId);
      } else {
        category.parentId = null;
      }
    }

    const previousValues = {
      name: category.name,
      color: category.color,
      icon: category.icon,
      parentId: category.parentId,
      isActive: category.isActive,
    };

    if (validated.color) category.color = validated.color;
    if (validated.icon) category.icon = validated.icon;
    if (validated.isActive !== undefined) category.isActive = validated.isActive;

    await category.save();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    await AuditService.log({
      userId: user._id,
      entityType: AuditEntityType.CATEGORY,
      entityId: category._id,
      action: AuditAction.UPDATE,
      previousValues,
      newValues: {
        name: category.name,
        color: category.color,
        icon: category.icon,
        parentId: category.parentId,
        isActive: category.isActive,
      },
      ipAddress,
      userAgent,
    });

    return ApiResponseHandler.success(category.toJSON());
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new NotFoundError(ResponseMessages.CATEGORY_NOT_FOUND);
    }

    await connectToDatabase();

    const category = await Category.findOne({
      _id: id,
      $or: [{ userId: user._id }, { isDefault: true, userId: null }],
    });

    if (!category) {
      throw new NotFoundError(ResponseMessages.CATEGORY_NOT_FOUND);
    }

    if (category.isDefault || !category.userId) {
      throw new ForbiddenError(ResponseMessages.CATEGORY_CANNOT_DELETE_DEFAULT);
    }

    // Check if subcategories exist
    const subcategoryCount = await Category.countDocuments({ parentId: id });
    if (subcategoryCount > 0) {
      throw new FinancialIntegrityError(
        'Cannot delete category with existing subcategories. Please reassign or delete child subcategories first.',
        { subcategoryCount }
      );
    }

    // Check if transactions exist referencing this category
    const transactionCount = await Transaction.countDocuments({
      categoryId: id,
      userId: user._id,
    });

    if (transactionCount > 0) {
      throw new FinancialIntegrityError(
        'Cannot delete category referenced by existing transactions. Please archive or reassign transactions first.',
        { transactionCount }
      );
    }

    await Category.deleteOne({ _id: id, userId: user._id });

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    await AuditService.log({
      userId: user._id,
      entityType: AuditEntityType.CATEGORY,
      entityId: new mongoose.Types.ObjectId(id),
      action: AuditAction.DELETE,
      previousValues: { name: category.name, type: category.type },
      ipAddress,
      userAgent,
    });

    return ApiResponseHandler.success({
      message: ResponseMessages.CATEGORY_DELETED,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
