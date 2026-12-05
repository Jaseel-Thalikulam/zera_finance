/**
 * WealthOS - Guided Financial Decision Proposal Service (Phase 8.3)
 * Manages persisted read-only decision proposals and explicit user confirmation/rejection/cancellation.
 * Strict Non-Mutation Guarantee: Confirming a proposal records user intent & audit trail ONLY.
 * It NEVER mutates transactions, accounts, budgets, loans, investments, or goals.
 */

import Decimal from 'decimal.js';
import mongoose from 'mongoose';
import { AIConversation, AIProposal, User } from '@/models';
import {
  AIProposalStatus,
  AuditAction,
  AuditEntityType,
} from '@/types/enums';
import type {
  AIProposalEvidenceSnapshot,
  AIProposalItem,
} from '@/types/ai-proposal';
import type {
  AIProposalDecisionInput,
  AIProposalListQueryInput,
  CreateAIProposalInput,
} from '@/lib/validators/ai.validator';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { BalanceService } from '@/services/balance-service';
import { AuditService } from '@/services/audit-service';

const NON_MUTATION_NOTICE =
  'Confirming this proposal records your decision only. No transactions, accounts, budgets, loans, investments, or goals are automatically modified.';

export class AIProposalService {
  static toDTO(doc: {
    _id: mongoose.Types.ObjectId;
    conversationId: mongoose.Types.ObjectId;
    messageId?: mongoose.Types.ObjectId;
    type: AIProposalItem['type'];
    status: AIProposalItem['status'];
    title: string;
    summary: string;
    rationale: string;
    proposedParameters?: Record<string, unknown>;
    impactEstimates?: AIProposalItem['impactEstimates'];
    evidenceSnapshot: AIProposalEvidenceSnapshot;
    nonMutationNotice: string;
    expiresAt: Date;
    confirmedAt?: Date;
    rejectedAt?: Date;
    cancelledAt?: Date;
    decisionNote?: string;
    staleWarning?: string;
    createdAt: Date;
    updatedAt: Date;
  }): AIProposalItem {
    return {
      id: doc._id.toString(),
      conversationId: doc.conversationId.toString(),
      messageId: doc.messageId ? doc.messageId.toString() : null,
      type: doc.type,
      status: doc.status,
      title: doc.title,
      summary: doc.summary,
      rationale: doc.rationale,
      proposedParameters: doc.proposedParameters ?? {},
      impactEstimates: doc.impactEstimates ?? [],
      evidenceSnapshot: doc.evidenceSnapshot,
      nonMutationNotice: doc.nonMutationNotice,
      expiresAt: doc.expiresAt.toISOString(),
      confirmedAt: doc.confirmedAt ? doc.confirmedAt.toISOString() : null,
      rejectedAt: doc.rejectedAt ? doc.rejectedAt.toISOString() : null,
      cancelledAt: doc.cancelledAt ? doc.cancelledAt.toISOString() : null,
      decisionNote: doc.decisionNote ?? null,
      staleWarning: doc.staleWarning ?? null,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  private static async captureEvidenceSnapshot(
    userId: string,
    sourceTools: string[]
  ): Promise<AIProposalEvidenceSnapshot> {
    const [user, balances] = await Promise.all([
      User.findById(userId).select('currency').lean(),
      BalanceService.getUserAccountsWithBalances(userId),
    ]);

    return {
      capturedAt: new Date().toISOString(),
      currency: user?.currency || 'INR',
      liquidBalance: balances.summary.netLiquidBalance,
      sourceTools,
    };
  }

  static async createProposal(
    userId: string,
    input: CreateAIProposalInput
  ): Promise<AIProposalItem> {
    const conversation = await AIConversation.findOne({
      _id: input.conversationId,
      userId,
    }).lean();

    if (!conversation) {
      throw new NotFoundError(ResponseMessages.AI_CONVERSATION_NOT_FOUND);
    }

    if (input.idempotencyKey) {
      const existing = await AIProposal.findOne({
        userId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (existing) {
        return this.toDTO(existing);
      }
    }

    const evidenceSnapshot = await this.captureEvidenceSnapshot(
      userId,
      input.sourceTools ?? []
    );

    const hours = Number(input.expiresInHours ?? 24);
    const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);

    const created = await AIProposal.create({
      userId,
      conversationId: input.conversationId,
      ...(input.messageId ? { messageId: input.messageId } : {}),
      type: input.type,
      status: AIProposalStatus.AWAITING_CONFIRMATION,
      title: input.title,
      summary: input.summary,
      rationale: input.rationale,
      proposedParameters: input.proposedParameters ?? {},
      impactEstimates: input.impactEstimates ?? [],
      evidenceSnapshot,
      nonMutationNotice: NON_MUTATION_NOTICE,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      expiresAt,
    });

    await AuditService.log({
      userId,
      entityType: AuditEntityType.AI_PROPOSAL,
      entityId: created._id.toString(),
      action: AuditAction.CREATE,
      newValues: {
        type: created.type,
        conversationId: input.conversationId,
        nonMutation: true,
      },
    });

    return this.toDTO(created);
  }

  static async listProposals(
    userId: string,
    query: AIProposalListQueryInput
  ): Promise<{
    proposals: AIProposalItem[];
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
      AIProposal.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AIProposal.countDocuments(filter),
    ]);

    return {
      proposals: docs.map((d) => this.toDTO(d)),
      total,
      page,
      limit,
    };
  }

  static async getProposalById(
    userId: string,
    proposalId: string
  ): Promise<AIProposalItem> {
    if (!mongoose.Types.ObjectId.isValid(proposalId)) {
      throw new NotFoundError(ResponseMessages.AI_PROPOSAL_NOT_FOUND);
    }

    const doc = await AIProposal.findOne({ _id: proposalId, userId }).lean();
    if (!doc) {
      throw new NotFoundError(ResponseMessages.AI_PROPOSAL_NOT_FOUND);
    }

    return this.toDTO(doc);
  }

  static async confirmProposal(
    userId: string,
    proposalId: string,
    input: AIProposalDecisionInput = {}
  ): Promise<AIProposalItem> {
    if (!mongoose.Types.ObjectId.isValid(proposalId)) {
      throw new NotFoundError(ResponseMessages.AI_PROPOSAL_NOT_FOUND);
    }

    const doc = await AIProposal.findOne({ _id: proposalId, userId });
    if (!doc) {
      throw new NotFoundError(ResponseMessages.AI_PROPOSAL_NOT_FOUND);
    }

    // Idempotent replay when already confirmed
    if (doc.status === AIProposalStatus.CONFIRMED) {
      return this.toDTO(doc);
    }

    if (
      doc.status !== AIProposalStatus.AWAITING_CONFIRMATION &&
      doc.status !== AIProposalStatus.DRAFT
    ) {
      throw new ConflictError(ResponseMessages.AI_PROPOSAL_INVALID_TRANSITION);
    }

    if (doc.expiresAt.getTime() < Date.now()) {
      doc.status = AIProposalStatus.EXPIRED;
      await doc.save();
      throw new BadRequestError(ResponseMessages.AI_PROPOSAL_EXPIRED);
    }

    // Freshness check against current live liquid balance
    let staleWarning: string | undefined;
    if (doc.evidenceSnapshot?.liquidBalance) {
      const prevLiquid = new Decimal(doc.evidenceSnapshot.liquidBalance);
      const currentBalances = await BalanceService.getUserAccountsWithBalances(userId);
      const currentLiquid = new Decimal(currentBalances.summary.netLiquidBalance);
      const delta = currentLiquid.minus(prevLiquid).abs();
      const threshold = Decimal.max(prevLiquid.abs().mul(0.15), new Decimal(10000));
      if (delta.gt(threshold)) {
        staleWarning = `${ResponseMessages.AI_PROPOSAL_STALE_EVIDENCE} Snapshot: ${prevLiquid.toFixed(
          2
        )}, Current: ${currentLiquid.toFixed(2)}.`;
        if (!input.acknowledgeStaleWarning) {
          throw new ConflictError(staleWarning);
        }
      }
    }

    doc.status = AIProposalStatus.CONFIRMED;
    doc.confirmedAt = new Date();
    if (input.decisionNote) {
      doc.decisionNote = input.decisionNote;
    }
    if (staleWarning) {
      doc.staleWarning = staleWarning;
    }
    await doc.save();

    await AuditService.log({
      userId,
      entityType: AuditEntityType.AI_PROPOSAL,
      entityId: doc._id.toString(),
      action: AuditAction.UPDATE,
      newValues: {
        decision: AIProposalStatus.CONFIRMED,
        nonMutation: true,
        staleWarning: staleWarning ?? null,
      },
    });

    return this.toDTO(doc);
  }

  static async rejectProposal(
    userId: string,
    proposalId: string,
    input: AIProposalDecisionInput = {}
  ): Promise<AIProposalItem> {
    if (!mongoose.Types.ObjectId.isValid(proposalId)) {
      throw new NotFoundError(ResponseMessages.AI_PROPOSAL_NOT_FOUND);
    }

    const doc = await AIProposal.findOne({ _id: proposalId, userId });
    if (!doc) {
      throw new NotFoundError(ResponseMessages.AI_PROPOSAL_NOT_FOUND);
    }

    if (doc.status === AIProposalStatus.REJECTED) {
      return this.toDTO(doc);
    }

    if (
      doc.status !== AIProposalStatus.AWAITING_CONFIRMATION &&
      doc.status !== AIProposalStatus.DRAFT
    ) {
      throw new ConflictError(ResponseMessages.AI_PROPOSAL_INVALID_TRANSITION);
    }

    doc.status = AIProposalStatus.REJECTED;
    doc.rejectedAt = new Date();
    if (input.decisionNote) {
      doc.decisionNote = input.decisionNote;
    }
    await doc.save();

    await AuditService.log({
      userId,
      entityType: AuditEntityType.AI_PROPOSAL,
      entityId: doc._id.toString(),
      action: AuditAction.UPDATE,
      newValues: {
        decision: AIProposalStatus.REJECTED,
        nonMutation: true,
      },
    });

    return this.toDTO(doc);
  }

  static async cancelProposal(
    userId: string,
    proposalId: string,
    input: AIProposalDecisionInput = {}
  ): Promise<AIProposalItem> {
    if (!mongoose.Types.ObjectId.isValid(proposalId)) {
      throw new NotFoundError(ResponseMessages.AI_PROPOSAL_NOT_FOUND);
    }

    const doc = await AIProposal.findOne({ _id: proposalId, userId });
    if (!doc) {
      throw new NotFoundError(ResponseMessages.AI_PROPOSAL_NOT_FOUND);
    }

    if (doc.status === AIProposalStatus.CANCELLED) {
      return this.toDTO(doc);
    }

    if (
      doc.status !== AIProposalStatus.AWAITING_CONFIRMATION &&
      doc.status !== AIProposalStatus.DRAFT
    ) {
      throw new ConflictError(ResponseMessages.AI_PROPOSAL_INVALID_TRANSITION);
    }

    doc.status = AIProposalStatus.CANCELLED;
    doc.cancelledAt = new Date();
    if (input.decisionNote) {
      doc.decisionNote = input.decisionNote;
    }
    await doc.save();

    await AuditService.log({
      userId,
      entityType: AuditEntityType.AI_PROPOSAL,
      entityId: doc._id.toString(),
      action: AuditAction.UPDATE,
      newValues: {
        decision: AIProposalStatus.CANCELLED,
        nonMutation: true,
      },
    });

    return this.toDTO(doc);
  }
}
