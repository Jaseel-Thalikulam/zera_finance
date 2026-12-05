/**
 * WealthOS - Phase 8.3 Conversational Context Manager
 * Resolves multi-turn follow-up references, detects ambiguous queries requiring clarification,
 * maintains bounded conversational state, and produces contextual follow-up suggestions.
 */

import type { AIToolExecutionRecord } from '@/types/ai';
import type { AIConversationalState, ClarificationCheckResult } from '@/types/ai-proposal';
import type { FinancialContextDomain } from './financial-context-engine';

export interface ResolvedFollowUpContext {
  isFollowUp: boolean;
  resolvedInstructionBlock: string;
  inheritedDomains: FinancialContextDomain[];
  inferredPeriodLabel?: string;
  inferredCategoryName?: string;
}

const ANAPHORIC_REFERENCE_PATTERNS = [
  /\b(it|that|this|those|them|same|above|previous)\b/i,
  /\b(that category|the category|this category)\b/i,
  /\b(last month|previous month|prior month|month before)\b/i,
  /\b(previous scenario|that scenario|that loan|that goal|that budget|that investment)\b/i,
  /\b(what if|instead|compared to|compare with|versus|vs\.?)\b/i,
  /\b(more every month|extra per month|per month instead)\b/i,
];

const VAGUE_STANDALONE_PATTERNS = [
  /^(compare|what about|how about|and|why|explain|check|show)\s+(it|that|this|them|more)\b[?.!]*$/i,
  /^(what if i (pay|save|spend|invest|add)\s+[\d,.₹$]+\s*(more|less)?(\s+every month|\s+per month)?)[?.!]*$/i,
  /^(compare it to last month|how does it compare|is that good|should i do it)[?.!]*$/i,
];

const CATEGORY_HINT_REGEX =
  /\b(?:on|for|in|category)\s+([A-Za-z][A-Za-z &/-]{2,28})(?:\s+(?:this|last|budget|spending|expenses|month|year)|[?.!]|$)/i;

const YEAR_MONTH_REGEX = /\b(20\d{2})-(0[1-9]|1[0-2])\b/;

function getMonthRange(offsetMonths: number, now = new Date()): {
  label: string;
  startDate: string;
  endDate: string;
} {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + offsetMonths;
  const start = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));
  const yyyy = start.getUTCFullYear();
  const mm = String(start.getUTCMonth() + 1).padStart(2, '0');
  return {
    label: `${yyyy}-${mm}`,
    startDate: start.toISOString(),
    endDate: end.toISOString(),
  };
}

export class ConversationalContextManager {
  /**
   * Checks whether an incoming follow-up message is too ambiguous to answer accurately
   * without first asking the user a concise clarifying question.
   */
  static detectClarificationNeeded(
    message: string,
    previousState?: AIConversationalState | null
  ): ClarificationCheckResult {
    const trimmed = message.trim();
    if (!trimmed) {
      return { needsClarification: false };
    }

    const hasActiveContext = Boolean(
      previousState &&
        (previousState.activeEntityLabel ||
          previousState.activeCategoryName ||
          previousState.activePeriodLabel ||
          previousState.lastDomains.length > 0)
    );

    const matchesVague = VAGUE_STANDALONE_PATTERNS.some((p) => p.test(trimmed));
    if (matchesVague && !hasActiveContext) {
      return {
        needsClarification: true,
        reason: 'Follow-up reference has no prior conversational anchor.',
        clarifyingQuestion:
          'Could you clarify which account, category, loan, goal, or scenario you would like me to analyze?',
        candidateInterpretations: [
          'Compare this month vs. last month spending',
          'Simulate extra monthly loan prepayment',
          'Simulate extra monthly goal contribution',
        ],
      };
    }

    // Ambiguous "what if I pay X more" when user previously discussed both a loan and a goal
    if (
      /\bwhat if i (pay|contribute|put)\s+[\d,.₹$]+\s*(more|extra)/i.test(trimmed) &&
      previousState &&
      previousState.lastDomains.includes('LOANS') &&
      previousState.lastDomains.includes('GOALS') &&
      !previousState.activeEntityType &&
      !/\b(loan|emi|debt|goal|savings)\b/i.test(trimmed)
    ) {
      return {
        needsClarification: true,
        reason: 'Both loans and goals were discussed previously without an explicit target.',
        clarifyingQuestion:
          'Would you like to apply that extra monthly amount toward a loan prepayment or a financial goal?',
        candidateInterpretations: [
          'Apply extra monthly payment to an active loan',
          'Apply extra monthly contribution to a financial goal',
        ],
      };
    }

    return { needsClarification: false };
  }

  /**
   * Resolves multi-turn follow-up references using persisted conversational state.
   */
  static resolveFollowUpContext(
    message: string,
    previousState?: AIConversationalState | null
  ): ResolvedFollowUpContext {
    const isFollowUp = ANAPHORIC_REFERENCE_PATTERNS.some((p) => p.test(message));
    if (!previousState) {
      return {
        isFollowUp,
        resolvedInstructionBlock: '',
        inheritedDomains: [],
      };
    }

    const hints: string[] = [];
    const inheritedDomains: FinancialContextDomain[] = [];

    if (isFollowUp && previousState.lastDomains.length > 0) {
      inheritedDomains.push(...previousState.lastDomains);
    }

    if (previousState.activePeriodLabel) {
      hints.push(
        `Active period in conversation: ${previousState.activePeriodLabel}` +
          (previousState.activeStartDate && previousState.activeEndDate
            ? ` (${previousState.activeStartDate.slice(0, 10)} to ${previousState.activeEndDate.slice(0, 10)})`
            : '')
      );
    }

    if (previousState.comparisonPeriodLabel) {
      hints.push(
        `Comparison period: ${previousState.comparisonPeriodLabel}` +
          (previousState.comparisonStartDate && previousState.comparisonEndDate
            ? ` (${previousState.comparisonStartDate.slice(0, 10)} to ${previousState.comparisonEndDate.slice(0, 10)})`
            : '')
      );
    }

    if (previousState.activeCategoryName) {
      hints.push(`Active category referenced previously: "${previousState.activeCategoryName}"`);
    }

    if (previousState.activeEntityType && previousState.activeEntityLabel) {
      hints.push(
        `Active ${previousState.activeEntityType} referenced previously: "${previousState.activeEntityLabel}"` +
          (previousState.activeEntityId ? ` (id: ${previousState.activeEntityId})` : '')
      );
    }

    if (previousState.activeCurrency) {
      hints.push(`Active currency: ${previousState.activeCurrency}`);
    }

    if (previousState.turnSummary) {
      hints.push(`Prior turn summary: ${previousState.turnSummary}`);
    }

    if (isFollowUp) {
      hints.push(
        'Resolve pronouns/references ("it", "that category", "last month", "previous scenario") against the active context above and ALWAYS re-query read-only tools for fresh authoritative numbers.'
      );
    }

    return {
      isFollowUp,
      resolvedInstructionBlock:
        hints.length > 0
          ? `CONVERSATIONAL CONTEXT STATE:\n- ${hints.join('\n- ')}`
          : '',
      inheritedDomains,
      inferredPeriodLabel: previousState.activePeriodLabel,
      inferredCategoryName: previousState.activeCategoryName,
    };
  }

  /**
   * Extracts updated bounded conversational state after a completed turn.
   */
  static extractConversationalState(params: {
    previousState?: AIConversationalState | null;
    userMessage: string;
    assistantContent: string;
    toolResults: AIToolExecutionRecord[];
    domains: FinancialContextDomain[];
    defaultCurrency: string;
    now?: Date;
  }): AIConversationalState {
    const now = params.now ?? new Date();
    const prev = params.previousState;
    const msg = params.userMessage;

    let activePeriodLabel = prev?.activePeriodLabel;
    let activeStartDate = prev?.activeStartDate;
    let activeEndDate = prev?.activeEndDate;
    let comparisonPeriodLabel = prev?.comparisonPeriodLabel;
    let comparisonStartDate = prev?.comparisonStartDate;
    let comparisonEndDate = prev?.comparisonEndDate;

    const ymMatch = YEAR_MONTH_REGEX.exec(msg);
    if (ymMatch) {
      const y = Number(ymMatch[1]);
      const m = Number(ymMatch[2]) - 1;
      const start = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
      const end = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
      activePeriodLabel = `${ymMatch[1]}-${ymMatch[2]}`;
      activeStartDate = start.toISOString();
      activeEndDate = end.toISOString();
    } else if (/\bthis month\b/i.test(msg)) {
      const current = getMonthRange(0, now);
      activePeriodLabel = current.label;
      activeStartDate = current.startDate;
      activeEndDate = current.endDate;
    } else if (/\b(last month|previous month|prior month)\b/i.test(msg)) {
      const previous = getMonthRange(-1, now);
      if (/\b(compare|vs\.?|versus|than)\b/i.test(msg)) {
        const current = getMonthRange(0, now);
        activePeriodLabel = current.label;
        activeStartDate = current.startDate;
        activeEndDate = current.endDate;
        comparisonPeriodLabel = previous.label;
        comparisonStartDate = previous.startDate;
        comparisonEndDate = previous.endDate;
      } else {
        activePeriodLabel = previous.label;
        activeStartDate = previous.startDate;
        activeEndDate = previous.endDate;
      }
    }

    // Category extraction from user message or tool arguments/results
    let activeCategoryName = prev?.activeCategoryName;
    const catMatch = CATEGORY_HINT_REGEX.exec(msg);
    if (catMatch && catMatch[1]) {
      const candidate = catMatch[1].trim();
      if (!/^(this|that|last|next|all|my|the)$/i.test(candidate)) {
        activeCategoryName = candidate;
      }
    }

    let activeEntityType = prev?.activeEntityType;
    let activeEntityId = prev?.activeEntityId;
    let activeEntityLabel = prev?.activeEntityLabel;

    for (const tr of params.toolResults) {
      if (!tr.success) continue;
      if (tr.name.includes('loan')) {
        activeEntityType = 'LOAN';
        const loans = tr.summary.loans as Array<{ id?: string; name?: string }> | undefined;
        if (loans?.[0]?.name) {
          activeEntityId = loans[0].id;
          activeEntityLabel = loans[0].name;
        }
      } else if (tr.name.includes('goal')) {
        activeEntityType = 'GOAL';
        const goals = tr.summary.goals as Array<{ id?: string; name?: string }> | undefined;
        if (goals?.[0]?.name) {
          activeEntityId = goals[0].id;
          activeEntityLabel = goals[0].name;
        }
      } else if (tr.name.includes('purchase_scenario')) {
        activeEntityType = 'SCENARIO';
        const scenarios = tr.summary.scenarios as Array<{ id?: string; title?: string }> | undefined;
        if (scenarios?.[0]?.title) {
          activeEntityId = scenarios[0].id;
          activeEntityLabel = scenarios[0].title;
        }
      } else if (tr.name.includes('investment')) {
        activeEntityType = 'INVESTMENT';
      } else if (tr.name.includes('budget')) {
        activeEntityType = 'BUDGET';
      } else if (tr.name.includes('subscription')) {
        activeEntityType = 'SUBSCRIPTION';
      }
    }

    const condensedAssistant = params.assistantContent
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 260);
    const condensedUser = msg.replace(/\s+/g, ' ').trim().slice(0, 120);
    const turnSummary = `User asked: "${condensedUser}". Assistant covered: ${condensedAssistant}`;

    return {
      activePeriodLabel,
      activeStartDate,
      activeEndDate,
      comparisonPeriodLabel,
      comparisonStartDate,
      comparisonEndDate,
      activeCategoryName,
      activeCurrency: prev?.activeCurrency ?? params.defaultCurrency,
      activeEntityType,
      activeEntityId,
      activeEntityLabel,
      lastDomains: params.domains.slice(0, 6),
      turnSummary,
      updatedAt: now.toISOString(),
    };
  }

  /**
   * Generates concise, contextual follow-up prompt suggestions based on the domains
   * and tools exercised in the latest turn.
   */
  static buildSuggestedFollowUps(
    domains: FinancialContextDomain[],
    state: AIConversationalState
  ): string[] {
    const suggestions: string[] = [];

    if (domains.includes('BUDGETS') || domains.includes('TRANSACTIONS') || domains.includes('OVERVIEW')) {
      suggestions.push('Compare this month spending against last month');
      suggestions.push('Which categories are closest to or over budget?');
    }
    if (domains.includes('LOANS')) {
      suggestions.push('What if I prepay 5,000 more every month on my loan?');
    }
    if (domains.includes('GOALS')) {
      suggestions.push('How much monthly savings do I need to stay on track for my goals?');
    }
    if (domains.includes('INVESTMENTS')) {
      suggestions.push('Show my asset allocation and unrealized gains');
    }
    if (domains.includes('PURCHASES') || domains.includes('WEALTH_RETIREMENT')) {
      suggestions.push('How does this affect my emergency fund and debt-to-income ratio?');
    }
    if (domains.includes('RECURRING')) {
      suggestions.push('Which recurring subscriptions cost the most annually?');
    }

    if (state.activeCategoryName && suggestions.length < 4) {
      suggestions.push(`Show top merchants in ${state.activeCategoryName}`);
    }

    if (suggestions.length === 0) {
      suggestions.push('Summarize my monthly income, expenses, and net surplus');
      suggestions.push('What are my top wealth opportunities right now?');
    }

    return Array.from(new Set(suggestions)).slice(0, 4);
  }
}
