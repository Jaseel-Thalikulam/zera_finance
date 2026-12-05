/**
 * WealthOS - Physical & Alternative Asset Management Service
 * Manages real estate, physical/digital gold, retirement funds (EPF/PPF/NPS),
 * and valuation history snapshots without creating artificial bank transactions.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import { AssetStatus, AuditAction, AuditEntityType } from '@/types/enums';
import { AssetItem } from '@/types/investment';
import { Asset } from '@/models';
import { MoneyUtil } from '@/lib/utils/money';
import { AuditService } from './audit-service';
import { NotFoundError, ValidationError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  CreateAssetInput,
  CreateAssetSchema,
  UpdateAssetInput,
  UpdateAssetSchema,
  UpdateAssetValuationInput,
  UpdateAssetValuationSchema,
} from '@/lib/validators/investment.validator';

interface AuditContext {
  ipAddress?: string;
  userAgent?: string;
}

export class AssetService {
  private static toAssetItem(doc: {
    _id: mongoose.Types.ObjectId;
    name: string;
    assetType: AssetItem['assetType'];
    institutionName?: string;
    acquisitionDate: Date;
    acquisitionCost: mongoose.Types.Decimal128;
    currentValuation: mongoose.Types.Decimal128;
    currency: AssetItem['currency'];
    valuationDate: Date;
    ownershipPercentage: number;
    maturityDate?: Date | null;
    isLiquid: boolean;
    valuationHistory: Array<{
      valuationDate: Date;
      valuation: mongoose.Types.Decimal128;
      notes?: string;
    }>;
    notes?: string;
    status: AssetStatus;
    version: number;
  }): AssetItem {
    const cost = MoneyUtil.toDecimal(doc.acquisitionCost);
    const val = MoneyUtil.toDecimal(doc.currentValuation);
    return {
      id: doc._id.toString(),
      name: doc.name,
      assetType: doc.assetType,
      institutionName: doc.institutionName,
      acquisitionDate: doc.acquisitionDate.toISOString(),
      acquisitionCost: cost.toFixed(2),
      currentValuation: val.toFixed(2),
      unrealizedGainLoss: val.minus(cost).toFixed(2),
      currency: doc.currency,
      valuationDate: doc.valuationDate.toISOString(),
      ownershipPercentage: doc.ownershipPercentage,
      maturityDate: doc.maturityDate ? doc.maturityDate.toISOString() : null,
      isLiquid: doc.isLiquid,
      valuationHistory: (doc.valuationHistory || []).map((h) => ({
        valuationDate: h.valuationDate.toISOString(),
        valuation: MoneyUtil.toDecimal(h.valuation).toFixed(2),
        notes: h.notes,
      })),
      notes: doc.notes,
      status: doc.status,
      version: doc.version,
    };
  }

  public static async createAsset(
    userId: string | mongoose.Types.ObjectId,
    rawInput: CreateAssetInput,
    auditContext?: AuditContext
  ): Promise<AssetItem> {
    const parsed = CreateAssetSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;
    const valDate = input.valuationDate
      ? new Date(input.valuationDate)
      : new Date(input.acquisitionDate);

    const created = await Asset.create({
      userId: new mongoose.Types.ObjectId(userId.toString()),
      name: input.name,
      assetType: input.assetType,
      institutionName: input.institutionName,
      acquisitionDate: new Date(input.acquisitionDate),
      acquisitionCost: MoneyUtil.toDecimal128(input.acquisitionCost),
      currentValuation: MoneyUtil.toDecimal128(input.currentValuation),
      currency: input.currency,
      valuationDate: valDate,
      ownershipPercentage: input.ownershipPercentage,
      maturityDate: input.maturityDate ? new Date(input.maturityDate) : null,
      isLiquid: input.isLiquid,
      valuationHistory: [
        {
          valuationDate: valDate,
          valuation: MoneyUtil.toDecimal128(input.currentValuation),
          notes: 'Initial valuation',
        },
      ],
      notes: input.notes,
      status: AssetStatus.ACTIVE,
      version: 1,
    });

    await AuditService.log({
      userId,
      entityType: AuditEntityType.ASSET,
      entityId: created._id,
      action: AuditAction.CREATE,
      newValues: {
        name: created.name,
        assetType: created.assetType,
        currentValuation: new Decimal(input.currentValuation).toFixed(2),
      },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return this.toAssetItem(created.toObject());
  }

  public static async listAssets(
    userId: string | mongoose.Types.ObjectId,
    includeArchived: boolean = false
  ): Promise<AssetItem[]> {
    const filter: Record<string, unknown> = { userId };
    if (!includeArchived) {
      filter.status = { $ne: AssetStatus.ARCHIVED };
    }
    const docs = await Asset.find(filter).sort({ currentValuation: -1, createdAt: -1 }).lean();
    return docs.map((d) => this.toAssetItem(d));
  }

  public static async getAsset(
    userId: string | mongoose.Types.ObjectId,
    assetId: string
  ): Promise<AssetItem> {
    if (!mongoose.Types.ObjectId.isValid(assetId)) {
      throw new ValidationError('Invalid asset ID.');
    }
    const doc = await Asset.findOne({ _id: assetId, userId }).lean();
    if (!doc) throw new NotFoundError(ResponseMessages.ASSET_NOT_FOUND);
    return this.toAssetItem(doc);
  }

  public static async updateAsset(
    userId: string | mongoose.Types.ObjectId,
    assetId: string,
    rawInput: UpdateAssetInput,
    auditContext?: AuditContext
  ): Promise<AssetItem> {
    if (!mongoose.Types.ObjectId.isValid(assetId)) {
      throw new ValidationError('Invalid asset ID.');
    }
    const parsed = UpdateAssetSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const doc = await Asset.findOne({ _id: assetId, userId });
    if (!doc) throw new NotFoundError(ResponseMessages.ASSET_NOT_FOUND);

    if (input.name !== undefined) doc.name = input.name;
    if (input.institutionName !== undefined) doc.institutionName = input.institutionName;
    if (input.ownershipPercentage !== undefined) {
      doc.ownershipPercentage = input.ownershipPercentage;
    }
    if (input.maturityDate !== undefined) {
      doc.maturityDate = input.maturityDate ? new Date(input.maturityDate) : null;
    }
    if (input.notes !== undefined) doc.notes = input.notes;
    if (input.status !== undefined) doc.status = input.status;
    doc.version += 1;
    await doc.save();

    await AuditService.log({
      userId,
      entityType: AuditEntityType.ASSET,
      entityId: doc._id,
      action: AuditAction.UPDATE,
      newValues: { status: doc.status, version: doc.version },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return this.toAssetItem(doc.toObject());
  }

  public static async archiveAsset(
    userId: string | mongoose.Types.ObjectId,
    assetId: string,
    auditContext?: AuditContext
  ): Promise<AssetItem> {
    return this.updateAsset(userId, assetId, { status: AssetStatus.ARCHIVED }, auditContext);
  }

  /**
   * Appends a new manual valuation entry to valuationHistory without overwriting prior entries.
   */
  public static async updateValuation(
    userId: string | mongoose.Types.ObjectId,
    assetId: string,
    rawInput: UpdateAssetValuationInput,
    auditContext?: AuditContext
  ): Promise<AssetItem> {
    if (!mongoose.Types.ObjectId.isValid(assetId)) {
      throw new ValidationError('Invalid asset ID.');
    }
    const parsed = UpdateAssetValuationSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const doc = await Asset.findOne({ _id: assetId, userId });
    if (!doc) throw new NotFoundError(ResponseMessages.ASSET_NOT_FOUND);

    const valDate = input.valuationDate ? new Date(input.valuationDate) : new Date();
    const valDec = MoneyUtil.toDecimal128(input.currentValuation);

    doc.currentValuation = valDec;
    doc.valuationDate = valDate;
    doc.valuationHistory.push({
      valuationDate: valDate,
      valuation: valDec,
      notes: input.notes || 'Manual valuation update',
    });
    doc.version += 1;
    await doc.save();

    await AuditService.log({
      userId,
      entityType: AuditEntityType.ASSET,
      entityId: doc._id,
      action: AuditAction.UPDATE,
      newValues: {
        currentValuation: new Decimal(input.currentValuation).toFixed(2),
        valuationDate: valDate.toISOString(),
      },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return this.toAssetItem(doc.toObject());
  }
}
