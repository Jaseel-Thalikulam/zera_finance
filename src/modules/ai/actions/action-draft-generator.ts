/**
 * WealthOS - Natural-Language Action Draft Generator (Phase 8.5)
 * Parses user action requests, queries user-scoped backend data to resolve entities,
 * asks clarifying questions when required parameters are missing or ambiguous,
 * and prepares immutable AIAction drafts without ever approving or executing them.
 */

import {
  Account,
  Category,
  FinancialGoal,
  RecurringTransaction,
  Transaction,
} from '@/models';
import {
  AIActionType,
  BudgetPeriodType,
  CategoryType,
  Currency,
  GoalStatus,
  RecurrenceFrequency,
  RecurringStatus,
  TransactionStatus,
  TransactionType,
} from '@/types/enums';
import type { AIActionItem } from '@/types/ai-action';
import { ActionAuthorizationService } from './action-authorization-service';

export type ActionDraftGenerationResult =
  | { matched: false }
  | {
      matched: true;
      needsClarification: true;
      clarificationMessage: string;
      missingFields: string[];
    }
  | {
      matched: true;
      needsClarification: false;
      action: AIActionItem;
      explanationMessage: string;
    };

function extractAmount(message: string): string | null {
  const match = /(?:₹|rs\.?|inr|\$|usd|eur|gbp)?\s*([\d,]+(?:\.\d{1,2})?)/i.exec(message);
  if (!match || !match[1]) return null;
  const cleaned = match[1].replace(/,/g, '');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return cleaned;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class ActionDraftGenerator {
  static async tryPrepareActionDraft(params: {
    userId: string;
    conversationId: string;
    message: string;
    defaultCurrency: string;
  }): Promise<ActionDraftGenerationResult> {
    const msg = params.message.trim();
    const lower = msg.toLowerCase();

    // Never treat conversational confirmations as approval or action triggers
    if (/^(yes|yeah|yep|ok|okay|confirm|approve|go ahead|do it|proceed)[.!]*$/i.test(msg)) {
      return { matched: false };
    }

    // Explicitly block disallowed action categories
    if (
      /\b(transfer|send money|buy stock|sell stock|trade|prepay loan|pay loan)\b/i.test(lower) &&
      /\b(create|record|make|execute|do|transfer|prepay|buy|sell)\b/i.test(lower)
    ) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['allowlistedAction'],
        clarificationMessage:
          'Inter-account transfers, investment trades, and loan prepayments are not allowlisted for AI-assisted action execution. Please perform those operations directly in their dedicated WealthOS sections.',
      };
    }

    // 1. Pause / Resume Recurring Rule
    if (/\bpause\b/i.test(lower) && /\brecurring\b/i.test(lower)) {
      return this.prepareRecurringStatusChange(params, AIActionType.PAUSE_RECURRING_RULE);
    }
    if (/\bresume\b/i.test(lower) && /\brecurring\b/i.test(lower)) {
      return this.prepareRecurringStatusChange(params, AIActionType.RESUME_RECURRING_RULE);
    }

    // 2. Create Budget
    if (/\b(create|set|add|make)\b/i.test(lower) && /\bbudget\b/i.test(lower)) {
      return this.prepareCreateBudgetDraft(params);
    }

    // 3. Update Goal Contribution
    if (
      /\b(increase|update|change|set)\b/i.test(lower) &&
      /\b(goal|savings)\b/i.test(lower) &&
      /\bcontribution\b/i.test(lower)
    ) {
      return this.prepareUpdateGoalContributionDraft(params);
    }

    // 4. Create Recurring Rule
    if (/\b(create|add|set up)\b/i.test(lower) && /\brecurring\b/i.test(lower)) {
      return this.prepareCreateRecurringDraft(params);
    }

    // 5. Record Refund
    if (/\b(record|create|log|add)\b/i.test(lower) && /\brefund\b/i.test(lower)) {
      return this.prepareCreateRefundDraft(params);
    }

    // 6. Record Expense
    if (/\b(record|log|add)\b/i.test(lower) && /\bexpense\b/i.test(lower)) {
      return this.prepareTransactionDraft(params, AIActionType.RECORD_EXPENSE);
    }

    // 7. Record Income
    if (/\b(record|log|add)\b/i.test(lower) && /\bincome\b/i.test(lower)) {
      return this.prepareTransactionDraft(params, AIActionType.RECORD_INCOME);
    }

    return { matched: false };
  }

  private static async resolveSingleAccount(userId: string, message: string) {
    const accounts = await Account.find({ userId, isArchived: false })
      .select('_id name currency accountType')
      .lean();

    if (accounts.length === 0) {
      return {
        error: 'You do not have an active account yet. Please create an account first.',
        missingField: 'accountId',
      };
    }

    const matched = accounts.filter((a) =>
      new RegExp(`\\b${escapeRegex(a.name)}\\b`, 'i').test(message)
    );
    if (matched.length === 1) {
      return { account: matched[0] };
    }
    if (accounts.length === 1) {
      return { account: accounts[0] };
    }

    return {
      error: `Please specify which account to use (${accounts.map((a) => a.name).join(', ')}).`,
      missingField: 'accountId',
    };
  }

  private static async resolveCategory(
    userId: string,
    message: string,
    categoryType: CategoryType
  ) {
    const categories = await Category.find({ userId, type: categoryType })
      .select('_id name type')
      .lean();

    const matched = categories.filter((c) =>
      new RegExp(`\\b${escapeRegex(c.name)}\\b`, 'i').test(message)
    );
    if (matched.length === 1) {
      return { category: matched[0] };
    }
    if (matched.length > 1) {
      return {
        error: `Multiple categories matched (${matched.map((c) => c.name).join(', ')}). Please specify one.`,
        missingField: 'categoryId',
      };
    }
    return { category: null, availableNames: categories.map((c) => c.name) };
  }

  private static async prepareCreateBudgetDraft(params: {
    userId: string;
    conversationId: string;
    message: string;
    defaultCurrency: string;
  }): Promise<ActionDraftGenerationResult> {
    const amount = extractAmount(params.message);
    if (!amount) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['overallLimit'],
        clarificationMessage:
          'What monthly budget amount would you like to set? Please specify an exact amount.',
      };
    }

    const catRes = await this.resolveCategory(
      params.userId,
      params.message,
      CategoryType.EXPENSE
    );
    if ('error' in catRes && catRes.error) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: [catRes.missingField],
        clarificationMessage: catRes.error,
      };
    }

    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    const currency = (params.defaultCurrency || Currency.INR) as Currency;
    const cat = catRes.category;
    const budgetName = cat ? `${cat.name} Monthly Budget` : `Monthly Budget ${year}-${String(month).padStart(2, '0')}`;

    const action = await ActionAuthorizationService.createActionProposal(params.userId, {
      conversationId: params.conversationId,
      actionType: AIActionType.CREATE_BUDGET,
      title: `Create ${budgetName}`,
      summary: `Create a ${currency} ${amount} monthly budget${cat ? ` allocated to ${cat.name}` : ''}.`,
      beforeSummary: `No AI-proposed budget draft for ${year}-${String(month).padStart(2, '0')}.`,
      afterSummary: `Monthly budget "${budgetName}" with limit ${currency} ${amount}.`,
      riskDescription: 'Creates a monthly tracking budget only; no account balances or transactions are modified.',
      payload: {
        name: budgetName,
        year,
        month,
        currency,
        periodType: BudgetPeriodType.MONTHLY,
        overallLimit: Number(amount),
        allocations: cat ? [{ categoryId: cat._id.toString(), limit: Number(amount) }] : [],
      },
      expiresInHours: 24,
      submitForApproval: true,
    });

    return {
      matched: true,
      needsClarification: false,
      action,
      explanationMessage: `I have prepared an action draft to create "${budgetName}" with a limit of ${currency} ${amount}. Review the before/after details in the Action Proposal card below and explicitly click **Approve Action** followed by **Execute Approved Action** if you want to apply it.`,
    };
  }

  private static async prepareUpdateGoalContributionDraft(params: {
    userId: string;
    conversationId: string;
    message: string;
  }): Promise<ActionDraftGenerationResult> {
    const amount = extractAmount(params.message);
    if (!amount) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['plannedMonthlyContribution'],
        clarificationMessage:
          'What new monthly contribution amount should I propose for your financial goal?',
      };
    }

    const goals = await FinancialGoal.find({
      userId: params.userId,
      status: { $in: [GoalStatus.ACTIVE, GoalStatus.PAUSED] },
    })
      .select('_id name monthlyContributionTarget currency version')
      .lean();

    if (goals.length === 0) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['goalId'],
        clarificationMessage:
          'You do not have an active financial goal to update. Would you like to create a goal first?',
      };
    }

    const matchedGoals = goals.filter((g) =>
      new RegExp(`\\b${escapeRegex(g.name)}\\b`, 'i').test(params.message)
    );
    const targetGoal =
      matchedGoals.length === 1 ? matchedGoals[0] : goals.length === 1 ? goals[0] : null;

    if (!targetGoal) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['goalId'],
        clarificationMessage: `Please specify which financial goal to update: ${goals
          .map((g) => g.name)
          .join(', ')}.`,
      };
    }

    const currentPlan = targetGoal.monthlyContributionTarget
      ? targetGoal.monthlyContributionTarget.toString()
      : '0';

    const action = await ActionAuthorizationService.createActionProposal(params.userId, {
      conversationId: params.conversationId,
      actionType: AIActionType.UPDATE_GOAL_CONTRIBUTION,
      title: `Update ${targetGoal.name} Monthly Contribution`,
      summary: `Update planned monthly contribution for "${targetGoal.name}" to ${targetGoal.currency} ${amount}.`,
      beforeSummary: `Planned contribution: ${targetGoal.currency} ${currentPlan}/mo`,
      afterSummary: `Planned contribution: ${targetGoal.currency} ${amount}/mo`,
      riskDescription: 'Updates the goal savings plan target only; no funds are transferred.',
      payload: {
        goalId: targetGoal._id.toString(),
        updates: {
          plannedMonthlyContribution: Number(amount),
          expectedVersion: targetGoal.version,
        },
      },
      expiresInHours: 24,
      submitForApproval: true,
    });

    return {
      matched: true,
      needsClarification: false,
      action,
      explanationMessage: `I prepared an action draft to update the planned monthly contribution for "${targetGoal.name}" from ${targetGoal.currency} ${currentPlan} to ${targetGoal.currency} ${amount}. Please review, approve, and execute it below if you wish to proceed.`,
    };
  }

  private static async prepareCreateRecurringDraft(params: {
    userId: string;
    conversationId: string;
    message: string;
  }): Promise<ActionDraftGenerationResult> {
    const amount = extractAmount(params.message);
    if (!amount) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['amount'],
        clarificationMessage:
          'What exact amount should I set for this recurring transaction rule?',
      };
    }

    const accRes = await this.resolveSingleAccount(params.userId, params.message);
    if ('error' in accRes && accRes.error) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: [accRes.missingField],
        clarificationMessage: accRes.error,
      };
    }
    if (!accRes.account) {
      return { matched: false };
    }

    const isIncome = /\bincome\b/i.test(params.message);
    const txType = isIncome ? TransactionType.INCOME : TransactionType.EXPENSE;
    const catRes = await this.resolveCategory(
      params.userId,
      params.message,
      isIncome ? CategoryType.INCOME : CategoryType.EXPENSE
    );
    if ('error' in catRes && catRes.error) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: [catRes.missingField],
        clarificationMessage: catRes.error,
      };
    }

    const frequency = /\bweekly\b/i.test(params.message)
      ? RecurrenceFrequency.WEEKLY
      : /\byearly|annual\b/i.test(params.message)
        ? RecurrenceFrequency.YEARLY
        : RecurrenceFrequency.MONTHLY;

    const nameMatch = /\bfor\s+([A-Za-z0-9 &_-]{2,40})/i.exec(params.message);
    const ruleName = nameMatch?.[1]?.trim() || (catRes.category ? catRes.category.name : 'Recurring Transaction');

    const action = await ActionAuthorizationService.createActionProposal(params.userId, {
      conversationId: params.conversationId,
      actionType: AIActionType.CREATE_RECURRING_RULE,
      title: `Create Recurring Rule: ${ruleName}`,
      summary: `Create a ${frequency.toLowerCase()} recurring ${txType.toLowerCase()} rule for ${accRes.account.currency} ${amount} on ${accRes.account.name}.`,
      beforeSummary: `No recurring rule drafted for "${ruleName}".`,
      afterSummary: `${frequency} ${txType} rule "${ruleName}" (${accRes.account.currency} ${amount}) on ${accRes.account.name}.`,
      riskDescription: 'Creates a recurring schedule rule only; no immediate ledger transaction is posted.',
      payload: {
        name: ruleName,
        description: `AI-proposed recurring rule: ${ruleName}`,
        type: txType,
        amount,
        currency: accRes.account.currency,
        accountId: accRes.account._id.toString(),
        ...(catRes.category ? { categoryId: catRes.category._id.toString() } : {}),
        frequency,
        startDate: new Date().toISOString(),
      },
      expiresInHours: 24,
      submitForApproval: true,
    });

    return {
      matched: true,
      needsClarification: false,
      action,
      explanationMessage: `I prepared a recurring rule draft for "${ruleName}" (${accRes.account.currency} ${amount}, ${frequency.toLowerCase()}) using ${accRes.account.name}. Please review, approve, and execute it below.`,
    };
  }

  private static async prepareRecurringStatusChange(
    params: {
      userId: string;
      conversationId: string;
      message: string;
    },
    actionType: AIActionType.PAUSE_RECURRING_RULE | AIActionType.RESUME_RECURRING_RULE
  ): Promise<ActionDraftGenerationResult> {
    const expectedCurrentStatus =
      actionType === AIActionType.PAUSE_RECURRING_RULE
        ? RecurringStatus.ACTIVE
        : RecurringStatus.PAUSED;

    const rules = await RecurringTransaction.find({
      userId: params.userId,
      status: expectedCurrentStatus,
    })
      .select('_id name status amount currency')
      .lean();

    if (rules.length === 0) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['recurringId'],
        clarificationMessage: `You have no ${expectedCurrentStatus.toLowerCase()} recurring rules to ${
          actionType === AIActionType.PAUSE_RECURRING_RULE ? 'pause' : 'resume'
        }.`,
      };
    }

    const matched = rules.filter((r) =>
      new RegExp(`\\b${escapeRegex(r.name)}\\b`, 'i').test(params.message)
    );
    const targetRule = matched.length === 1 ? matched[0] : rules.length === 1 ? rules[0] : null;
    if (!targetRule) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['recurringId'],
        clarificationMessage: `Please specify which recurring rule to ${
          actionType === AIActionType.PAUSE_RECURRING_RULE ? 'pause' : 'resume'
        }: ${rules.map((r) => r.name).join(', ')}.`,
      };
    }

    const nextStatus =
      actionType === AIActionType.PAUSE_RECURRING_RULE
        ? RecurringStatus.PAUSED
        : RecurringStatus.ACTIVE;

    const action = await ActionAuthorizationService.createActionProposal(params.userId, {
      conversationId: params.conversationId,
      actionType,
      title: `${actionType === AIActionType.PAUSE_RECURRING_RULE ? 'Pause' : 'Resume'} ${targetRule.name}`,
      summary: `Change recurring rule "${targetRule.name}" status from ${targetRule.status} to ${nextStatus}.`,
      beforeSummary: `Status: ${targetRule.status}`,
      afterSummary: `Status: ${nextStatus}`,
      riskDescription: 'Reversible schedule status update; historical transactions remain untouched.',
      payload: {
        recurringId: targetRule._id.toString(),
      },
      expiresInHours: 24,
      submitForApproval: true,
    });

    return {
      matched: true,
      needsClarification: false,
      action,
      explanationMessage: `I prepared an action draft to ${
        actionType === AIActionType.PAUSE_RECURRING_RULE ? 'pause' : 'resume'
      } "${targetRule.name}". Please review and explicitly approve it below.`,
    };
  }

  private static async prepareTransactionDraft(
    params: {
      userId: string;
      conversationId: string;
      message: string;
    },
    actionType: AIActionType.RECORD_EXPENSE | AIActionType.RECORD_INCOME
  ): Promise<ActionDraftGenerationResult> {
    const amount = extractAmount(params.message);
    if (!amount) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['amount'],
        clarificationMessage:
          'What exact amount should I record for this transaction? I cannot infer missing monetary amounts.',
      };
    }

    const accRes = await this.resolveSingleAccount(params.userId, params.message);
    if ('error' in accRes && accRes.error) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: [accRes.missingField],
        clarificationMessage: accRes.error,
      };
    }
    if (!accRes.account) {
      return { matched: false };
    }

    const catType =
      actionType === AIActionType.RECORD_EXPENSE
        ? CategoryType.EXPENSE
        : CategoryType.INCOME;
    const catRes = await this.resolveCategory(params.userId, params.message, catType);
    if ('error' in catRes && catRes.error) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: [catRes.missingField],
        clarificationMessage: catRes.error,
      };
    }
    if (!catRes.category) {
      const avail = catRes.availableNames ?? [];
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['categoryId'],
        clarificationMessage: `Please specify a valid ${catType.toLowerCase()} category${
          avail.length > 0
            ? ` (for example: ${avail.slice(0, 6).join(', ')})`
            : ''
        }.`,
      };
    }

    const isExpense = actionType === AIActionType.RECORD_EXPENSE;
    const descMatch = /\b(?:for|on|from)\s+([A-Za-z0-9 &_-]{2,50})/i.exec(params.message);
    const description = descMatch?.[1]?.trim() || catRes.category.name;

    const action = await ActionAuthorizationService.createActionProposal(params.userId, {
      conversationId: params.conversationId,
      actionType,
      title: `Record ${isExpense ? 'Expense' : 'Income'}: ${accRes.account.currency} ${amount}`,
      summary: `Record ${isExpense ? 'an expense' : 'income'} of ${accRes.account.currency} ${amount} in "${catRes.category.name}" on ${accRes.account.name}.`,
      beforeSummary: `Account ${accRes.account.name} (${accRes.account.currency}) prior to transaction.`,
      afterSummary: `${isExpense ? '-' : '+'}${accRes.account.currency} ${amount} posted to ${accRes.account.name} (${catRes.category.name}).`,
      riskDescription: `Modifies the ${accRes.account.name} ledger balance once explicitly approved and executed.`,
      payload: {
        accountId: accRes.account._id.toString(),
        categoryId: catRes.category._id.toString(),
        amount,
        currency: accRes.account.currency,
        description,
        transactionDate: new Date().toISOString(),
      },
      expiresInHours: 24,
      submitForApproval: true,
    });

    return {
      matched: true,
      needsClarification: false,
      action,
      explanationMessage: `I prepared an action draft to record ${
        isExpense ? 'an expense' : 'income'
      } of ${accRes.account.currency} ${amount} under "${catRes.category.name}" on ${accRes.account.name}. Review the before/after impact below and click **Approve Action** then **Execute Approved Action** to post it.`,
    };
  }

  private static async prepareCreateRefundDraft(params: {
    userId: string;
    conversationId: string;
    message: string;
  }): Promise<ActionDraftGenerationResult> {
    const amount = extractAmount(params.message);
    if (!amount) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['amount'],
        clarificationMessage: 'What exact refund amount would you like to record?',
      };
    }

    const recentExpenses = await Transaction.find({
      userId: params.userId,
      type: TransactionType.EXPENSE,
      status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
    })
      .sort({ transactionDate: -1 })
      .limit(10)
      .select('_id accountId categoryId amount currency description')
      .lean();

    if (recentExpenses.length === 0) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['originalTransactionId'],
        clarificationMessage:
          'No eligible original expense transactions were found to link this refund.',
      };
    }

    const matched = recentExpenses.filter((tx) =>
      tx.description && new RegExp(escapeRegex(tx.description), 'i').test(params.message)
    );
    const originalTx =
      matched.length === 1 ? matched[0] : recentExpenses.length === 1 ? recentExpenses[0] : null;

    if (!originalTx) {
      return {
        matched: true,
        needsClarification: true,
        missingFields: ['originalTransactionId'],
        clarificationMessage: `Please specify which original expense this refund applies to (recent expenses: ${recentExpenses
          .slice(0, 4)
          .map((t) => `${t.description} (${t.currency} ${t.amount.toString()})`)
          .join('; ')}).`,
      };
    }

    const action = await ActionAuthorizationService.createActionProposal(params.userId, {
      conversationId: params.conversationId,
      actionType: AIActionType.CREATE_REFUND,
      title: `Record Refund for "${originalTx.description}"`,
      summary: `Record a ${originalTx.currency} ${amount} refund linked to "${originalTx.description}".`,
      beforeSummary: `Original expense: ${originalTx.currency} ${originalTx.amount.toString()}`,
      afterSummary: `Linked refund +${originalTx.currency} ${amount} credited back to account.`,
      riskDescription: 'Credits the account ledger and updates refundable remaining amount on the original expense.',
      payload: {
        accountId: originalTx.accountId.toString(),
        ...(originalTx.categoryId ? { categoryId: originalTx.categoryId.toString() } : {}),
        amount,
        currency: originalTx.currency,
        description: `Refund: ${originalTx.description}`,
        transactionDate: new Date().toISOString(),
        originalTransactionId: originalTx._id.toString(),
      },
      expiresInHours: 24,
      submitForApproval: true,
    });

    return {
      matched: true,
      needsClarification: false,
      action,
      explanationMessage: `I prepared a refund action draft of ${originalTx.currency} ${amount} linked to your original expense "${originalTx.description}". Please review, approve, and execute it below.`,
    };
  }
}
