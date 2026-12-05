/**
 * WealthOS - AI Action Authorization & Lifecycle Service (Phase 8.4)
 * Manages proposal creation, immutable payload hashing, expiration, live-state revalidation,
 * atomic approval transitions, rejection, cancellation, and audit logging.
 */

import Decimal from 'decimal.js';
import mongoose from 'mongoose';
import { AIAction, AIConversation, User } from '@/models';
import {
  AIActionStatus,
  AuditAction,
  AuditEntityType,
} from '@/types/enums';
import type {
  AIActionEvidenceSnapshot,
  AIActionItem,
  AIActionStateTransition,
} from '@/types/ai-action';
import type {
  AIActionApproveInput,
  AIActionDecisionInput,
  AIActionListQueryInput,
  CreateAIActionInput,
} from '@/lib/validators/ai.validator';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { BalanceService } from '@/services/balance-service';
import { AuditService } from '@/services/audit-service';
import { ActionRegistry } from './action-registry';
import { ActionValidator } from './action-validator';
import { ActionIntegrity } from './action-integrity';
import { ActionRevalidationService } from './action-revalidation';

export class ActionAuthorizationService {
  static toDTO(doc: {
    _id: mongoose.Types.ObjectId;
    conversationId?: mongoose.Types.ObjectId;
    proposalId?: mongoose.Types.ObjectId;
    actionType: AIActionItem['actionType'];
    status: AIActionItem['status'];
    riskTier: AIActionItem['riskTier'];
    version: number;
    title: string;
    summary: string;
    beforeSummary: string;
    afterSummary: string;
    riskDescription: string;
    payload: Record<string, unknown>;
    payloadHash: string;
    evidenceSnapshot: AIActionEvidenceSnapshot;
    idempotencyKey?: string;
    executionIdempotencyKey: string;
    expiresAt: Date;
    approvedAt?: Date;
    executedAt?: Date;
    rejectedAt?: Date;
    cancelledAt?: Date;
    executionResult?: Record<string, unknown>;
    affectedResources?: AIActionItem['affectedResources'];
    failureReason?: string;
    reconfirmationReason?: string;
    decisionNote?: string;
    stateTransitions?: AIActionStateTransition[];
    createdAt: Date;
    updatedAt: Date;
  }): AIActionItem {
    return {
      id: doc._id.toString(),
      conversationId: doc.conversationId ? doc.conversationId.toString() : null,
      proposalId: doc.proposalId ? doc.proposalId.toString() : null,
      actionType: doc.actionType,
      status: doc.status,
      riskTier: doc.riskTier,
      version: doc.version,
      title: doc.title,
      summary: doc.summary,
      beforeSummary: doc.beforeSummary,
      afterSummary: doc.afterSummary,
      riskDescription: doc.riskDescription,
      payload: doc.payload,
      payloadHash: doc.payloadHash,
      evidenceSnapshot: doc.evidenceSnapshot,
      idempotencyKey: doc.idempotencyKey ?? null,
      executionIdempotencyKey: doc.executionIdempotencyKey,
      expiresAt: new Date(doc.expiresAt).toISOString(),
      approvedAt: doc.approvedAt ? new Date(doc.approvedAt).toISOString() : null,
      executedAt: doc.executedAt ? new Date(doc.executedAt).toISOString() : null,
      rejectedAt: doc.rejectedAt ? new Date(doc.rejectedAt).toISOString() : null,
      cancelledAt: doc.cancelledAt ? new Date(doc.cancelledAt).toISOString() : null,
      executionResult: doc.executionResult ?? null,
      affectedResources: doc.affectedResources ?? [],
      failureReason: doc.failureReason ?? null,
      reconfirmationReason: doc.reconfirmationReason ?? null,
      decisionNote: doc.decisionNote ?? null,
      stateTransitions: doc.stateTransitions ?? [],
      createdAt: new Date(doc.createdAt).toISOString(),
      updatedAt: new Date(doc.updatedAt).toISOString(),
    };
  }

  private static async captureEvidenceSnapshot(
    userId: string,
    actionType: AIActionItem['actionType'],
    payload: Record<string, unknown>
  ): Promise<AIActionEvidenceSnapshot> {
    const [user, balances, resource] = await Promise.all([
      User.findById(userId).select('currency').lean(),
      BalanceService.getUserAccountsWithBalances(userId),
      ActionRevalidationService.captureResourceSnapshot(userId, actionType, payload),
    ]);

    return {
      capturedAt: new Date().toISOString(),
      currency: user?.currency || 'INR',
      netLiquidBalance: balances.summary.netLiquidBalance,
      ...(resource.entityId ? { resource } : {}),
    };
  }

  static async createActionProposal(
    userId: string,
    input: CreateAIActionInput
  ): Promise<AIActionItem> {
    const definition = ActionRegistry.getDefinition(input.actionType);
    const validatedPayload = ActionValidator.validatePayload(input.actionType, input.payload);

    if (input.conversationId) {
      const conv = await AIConversation.findOne({
        _id: input.conversationId,
        userId,
      })
        .select('_id')
        .lean();
      if (!conv) {
        throw new NotFoundError(ResponseMessages.AI_CONVERSATION_NOT_FOUND);
      }
    }

    if (input.idempotencyKey) {
      const existing = await AIAction.findOne({
        userId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (existing) {
        return this.toDTO(existing);
      }
    }

    const evidenceSnapshot = await this.captureEvidenceSnapshot(
      userId,
      input.actionType,
      validatedPayload
    );
    const version = 1;
    const payloadHash = ActionIntegrity.computePayloadHash({
      actionType: input.actionType,
      version,
      payload: validatedPayload,
    });

    const now = new Date();
    const hours = Number(input.expiresInHours ?? 24);
    const expiresAt = new Date(now.getTime() + hours * 60 * 60 * 1000);
    const submitForApproval = input.submitForApproval !== false;
    const initialStatus = submitForApproval
      ? AIActionStatus.AWAITING_APPROVAL
      : AIActionStatus.DRAFT;

    const transitions: AIActionStateTransition[] = [
      {
        from: 'NONE',
        to: AIActionStatus.DRAFT,
        timestamp: now.toISOString(),
        actor: 'AI_SUGGESTION',
        reason: 'Action proposal created',
      },
    ];
    if (submitForApproval) {
      transitions.push({
        from: AIActionStatus.DRAFT,
        to: AIActionStatus.AWAITING_APPROVAL,
        timestamp: now.toISOString(),
        actor: 'SYSTEM',
        reason: 'Submitted for explicit user approval',
      });
    }

    const created = await AIAction.create({
      userId,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      ...(input.proposalId ? { proposalId: input.proposalId } : {}),
      actionType: input.actionType,
      status: initialStatus,
      riskTier: definition.riskTier,
      version,
      title: input.title,
      summary: input.summary,
      beforeSummary: input.beforeSummary,
      afterSummary: input.afterSummary,
      riskDescription: input.riskDescription,
      payload: validatedPayload,
      payloadHash,
      evidenceSnapshot,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      executionIdempotencyKey: `ai_exec_${new mongoose.Types.ObjectId().toString()}`,
      expiresAt,
      stateTransitions: transitions,
    });

    await AuditService.log({
      userId,
      entityType: AuditEntityType.AI_ACTION,
      entityId: created._id.toString(),
      action: AuditAction.CREATE,
      newValues: {
        actionType: created.actionType,
        status: created.status,
        version: created.version,
        payloadHash: created.payloadHash,
      },
    });

    return this.toDTO(created);
  }

  static async listActions(
    userId: string,
    query: AIActionListQueryInput
  ): Promise<{
    actions: AIActionItem[];
    total: number;
    page: number;
    limit: number;
  }> {
    const filter: Record<string, unknown> = { userId };
    if (query.conversationId) {
      filter.conversationId = query.conversationId;
    }
    if (query.status) {
      filter.status = query.status;
    }

    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 20);
    const skip = (page - 1) * limit;

    const [docs, total] = await Promise.all([
      AIAction.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      AIAction.countDocuments(filter),
    ]);

    return {
      actions: docs.map((d) => this.toDTO(d)),
      total,
      page,
      limit,
    };
  }

  static async getActionById(userId: string, actionId: string): Promise<AIActionItem> {
    if (!mongoose.Types.ObjectId.isValid(actionId)) {
      throw new NotFoundError(ResponseMessages.AI_ACTION_NOT_FOUND);
    }
    const doc = await AIAction.findOne({ _id: actionId, userId }).lean();
    if (!doc) {
      throw new NotFoundError(ResponseMessages.AI_ACTION_NOT_FOUND);
    }
    return this.toDTO(doc);
  }

  static async approveAction(
    userId: string,
    actionId: string,
    input: AIActionApproveInput
  ): Promise<AIActionItem> {
    if (!mongoose.Types.ObjectId.isValid(actionId)) {
      throw new NotFoundError(ResponseMessages.AI_ACTION_NOT_FOUND);
    }

    const doc = await AIAction.findOne({ _id: actionId, userId }).lean();
    if (!doc) {
      throw new NotFoundError(ResponseMessages.AI_ACTION_NOT_FOUND);
    }

    // Idempotent replay for the same approvalIdempotencyKey
    if (
      input.approvalIdempotencyKey &&
      doc.approvalIdempotencyKey === input.approvalIdempotencyKey &&
      (doc.status === AIActionStatus.APPROVED ||
        doc.status === AIActionStatus.EXECUTING ||
        doc.status === AIActionStatus.EXECUTED)
    ) {
      return this.toDTO(doc);
    }

    if (
      doc.status !== AIActionStatus.AWAITING_APPROVAL &&
      doc.status !== AIActionStatus.REQUIRES_RECONFIRMATION &&
      doc.status !== AIActionStatus.DRAFT
    ) {
      throw new ConflictError(ResponseMessages.AI_ACTION_INVALID_TRANSITION);
    }

    ActionIntegrity.assertIntegrity({
      actionType: doc.actionType,
      version: doc.version,
      expectedVersion: Number(input.expectedVersion),
      payload: doc.payload,
      storedHash: doc.payloadHash,
    });

    const now = new Date();
    if (new Date(doc.expiresAt).getTime() < now.getTime()) {
      await AIAction.updateOne(
        { _id: doc._id, userId, status: doc.status },
        {
          $set: { status: AIActionStatus.EXPIRED },
          $push: {
            stateTransitions: {
              from: doc.status,
              to: AIActionStatus.EXPIRED,
              timestamp: now.toISOString(),
              actor: 'SYSTEM',
              reason: 'Action proposal expired before approval',
            },
          },
        }
      );
      throw new BadRequestError(ResponseMessages.AI_ACTION_EXPIRED);
    }

    // Revalidate live financial state for material balance drift
    if (doc.evidenceSnapshot?.netLiquidBalance) {
      const prevLiquid = new Decimal(doc.evidenceSnapshot.netLiquidBalance);
      const currentBalances = await BalanceService.getUserAccountsWithBalances(userId);
      const currentLiquid = new Decimal(currentBalances.summary.netLiquidBalance);
      const delta = currentLiquid.minus(prevLiquid).abs();
      const threshold = Decimal.max(prevLiquid.abs().mul(0.15), new Decimal(10000));

      if (delta.gt(threshold) && !input.acknowledgeReconfirmation) {
        const reason = `Net liquid balance shifted from ${prevLiquid.toFixed(2)} to ${currentLiquid.toFixed(2)}.`;
        await AIAction.updateOne(
          {
            _id: doc._id,
            userId,
            status: {
              $in: [
                AIActionStatus.AWAITING_APPROVAL,
                AIActionStatus.DRAFT,
                AIActionStatus.REQUIRES_RECONFIRMATION,
              ],
            },
          },
          {
            $set: {
              status: AIActionStatus.REQUIRES_RECONFIRMATION,
              reconfirmationReason: reason,
            },
            $push: {
              stateTransitions: {
                from: doc.status,
                to: AIActionStatus.REQUIRES_RECONFIRMATION,
                timestamp: now.toISOString(),
                actor: 'SYSTEM',
                reason,
              },
            },
          }
        );
        throw new ConflictError(
          `${ResponseMessages.AI_ACTION_RECONFIRMATION_REQUIRED} ${reason}`
        );
      }
    }

    // Revalidate target resource state (budgets, goals, recurring rules, refundable balances)
    if (!input.acknowledgeReconfirmation) {
      const resourceCheck = await ActionRevalidationService.revalidateResourceState({
        userId,
        actionType: doc.actionType,
        payload: doc.payload,
        evidenceSnapshot: doc.evidenceSnapshot,
      });
      if (!resourceCheck.valid && resourceCheck.requiresReconfirmation) {
        const reason = resourceCheck.reason || 'Target financial resource changed.';
        await AIAction.updateOne(
          {
            _id: doc._id,
            userId,
            status: {
              $in: [
                AIActionStatus.AWAITING_APPROVAL,
                AIActionStatus.DRAFT,
                AIActionStatus.REQUIRES_RECONFIRMATION,
              ],
            },
          },
          {
            $set: {
              status: AIActionStatus.REQUIRES_RECONFIRMATION,
              reconfirmationReason: reason,
            },
            $push: {
              stateTransitions: {
                from: doc.status,
                to: AIActionStatus.REQUIRES_RECONFIRMATION,
                timestamp: now.toISOString(),
                actor: 'SYSTEM',
                reason,
              },
            },
          }
        );
        throw new ConflictError(
          `${ResponseMessages.AI_ACTION_RECONFIRMATION_REQUIRED} ${reason}`
        );
      }
    }

    const refreshedSnapshot = input.acknowledgeReconfirmation
      ? await this.captureEvidenceSnapshot(userId, doc.actionType, doc.payload)
      : null;

    const updated = await AIAction.findOneAndUpdate(
      {
        _id: doc._id,
        userId,
        status: {
          $in: [
            AIActionStatus.AWAITING_APPROVAL,
            AIActionStatus.REQUIRES_RECONFIRMATION,
            AIActionStatus.DRAFT,
          ],
        },
        version: Number(input.expectedVersion),
      },
      {
        $set: {
          status: AIActionStatus.APPROVED,
          approvedAt: now,
          ...(refreshedSnapshot ? { evidenceSnapshot: refreshedSnapshot } : {}),
          ...(input.approvalIdempotencyKey
            ? { approvalIdempotencyKey: input.approvalIdempotencyKey }
            : {}),
          ...(input.decisionNote ? { decisionNote: input.decisionNote } : {}),
        },
        $push: {
          stateTransitions: {
            from: doc.status,
            to: AIActionStatus.APPROVED,
            timestamp: now.toISOString(),
            actor: 'USER',
            reason: input.acknowledgeReconfirmation
              ? 'Explicitly approved with stale-balance reconfirmation'
              : 'Explicitly approved by authenticated user',
          },
        },
      },
      { new: true }
    ).lean();

    if (!updated) {
      throw new ConflictError(ResponseMessages.AI_ACTION_CONCURRENT_CONFLICT);
    }

    await AuditService.log({
      userId,
      entityType: AuditEntityType.AI_ACTION,
      entityId: updated._id.toString(),
      action: AuditAction.UPDATE,
      previousValues: { status: doc.status },
      newValues: {
        status: AIActionStatus.APPROVED,
        version: updated.version,
        approvedAt: now.toISOString(),
      },
    });

    return this.toDTO(updated);
  }

  static async rejectAction(
    userId: string,
    actionId: string,
    input: AIActionDecisionInput = {}
  ): Promise<AIActionItem> {
    if (!mongoose.Types.ObjectId.isValid(actionId)) {
      throw new NotFoundError(ResponseMessages.AI_ACTION_NOT_FOUND);
    }

    const doc = await AIAction.findOne({ _id: actionId, userId }).lean();
    if (!doc) {
      throw new NotFoundError(ResponseMessages.AI_ACTION_NOT_FOUND);
    }
    if (doc.status === AIActionStatus.REJECTED) {
      return this.toDTO(doc);
    }

    const now = new Date();
    const updated = await AIAction.findOneAndUpdate(
      {
        _id: doc._id,
        userId,
        status: {
          $in: [
            AIActionStatus.DRAFT,
            AIActionStatus.AWAITING_APPROVAL,
            AIActionStatus.REQUIRES_RECONFIRMATION,
            AIActionStatus.APPROVED,
          ],
        },
      },
      {
        $set: {
          status: AIActionStatus.REJECTED,
          rejectedAt: now,
          ...(input.decisionNote ? { decisionNote: input.decisionNote } : {}),
        },
        $push: {
          stateTransitions: {
            from: doc.status,
            to: AIActionStatus.REJECTED,
            timestamp: now.toISOString(),
            actor: 'USER',
            reason: input.decisionNote || 'Rejected by user',
          },
        },
      },
      { new: true }
    ).lean();

    if (!updated) {
      throw new ConflictError(ResponseMessages.AI_ACTION_INVALID_TRANSITION);
    }

    await AuditService.log({
      userId,
      entityType: AuditEntityType.AI_ACTION,
      entityId: updated._id.toString(),
      action: AuditAction.UPDATE,
      previousValues: { status: doc.status },
      newValues: { status: AIActionStatus.REJECTED },
    });

    return this.toDTO(updated);
  }

  static async cancelAction(
    userId: string,
    actionId: string,
    input: AIActionDecisionInput = {}
  ): Promise<AIActionItem> {
    if (!mongoose.Types.ObjectId.isValid(actionId)) {
      throw new NotFoundError(ResponseMessages.AI_ACTION_NOT_FOUND);
    }

    const doc = await AIAction.findOne({ _id: actionId, userId }).lean();
    if (!doc) {
      throw new NotFoundError(ResponseMessages.AI_ACTION_NOT_FOUND);
    }
    if (doc.status === AIActionStatus.CANCELLED) {
      return this.toDTO(doc);
    }

    const now = new Date();
    const updated = await AIAction.findOneAndUpdate(
      {
        _id: doc._id,
        userId,
        status: {
          $in: [
            AIActionStatus.DRAFT,
            AIActionStatus.AWAITING_APPROVAL,
            AIActionStatus.REQUIRES_RECONFIRMATION,
            AIActionStatus.APPROVED,
          ],
        },
      },
      {
        $set: {
          status: AIActionStatus.CANCELLED,
          cancelledAt: now,
          ...(input.decisionNote ? { decisionNote: input.decisionNote } : {}),
        },
        $push: {
          stateTransitions: {
            from: doc.status,
            to: AIActionStatus.CANCELLED,
            timestamp: now.toISOString(),
            actor: 'USER',
            reason: input.decisionNote || 'Cancelled by user',
          },
        },
      },
      { new: true }
    ).lean();

    if (!updated) {
      throw new ConflictError(ResponseMessages.AI_ACTION_INVALID_TRANSITION);
    }

    await AuditService.log({
      userId,
      entityType: AuditEntityType.AI_ACTION,
      entityId: updated._id.toString(),
      action: AuditAction.UPDATE,
      previousValues: { status: doc.status },
      newValues: { status: AIActionStatus.CANCELLED },
    });

    return this.toDTO(updated);
  }
}
