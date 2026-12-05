import type { AIProviderToolSpec } from '@/modules/ai/providers/ai-provider.interface';

const GREETING_OR_ACK_REGEX =
  /^(hi+|hy+|hey+|hello+|yo+|hola|namaste|good\s*(morning|afternoon|evening|night)|thanks?|thank\s*you|thx|ty|ok(ay)?|cool|great|awesome|got\s*it|bye|goodbye|see\s*ya|who\s+are\s+you|what\s+can\s+you\s+do|help)\b[!?. ]*$/i;

const FOLLOW_UP_PHRASE_REGEX =
  /^(what\s+about|how\s+about|and\s+|also\s+|compare|break\s*(it\s*)?down|show\s+more|details|why|explain\s+that|last\s+month|this\s+month|previous\s+month)/i;

const DOMAIN_TOOL_GROUPS = {
  transactions: [
    'search_transactions',
    'analyze_expenses',
    'analyze_income',
    'compare_transaction_periods',
    'analyze_category_spending',
    'identify_unusual_expenses',
    'get_cashflow_summary',
  ],
  budgets: [
    'get_budget_status',
    'compare_budget_periods',
    'analyze_budget_variance',
    'forecast_budget_spending',
  ],
  recurring: [
    'get_recurring_expenses',
    'get_subscription_summary',
    'analyze_recurring_commitments',
  ],
  debt: [
    'get_loan_details',
    'analyze_loan_payoff',
    'compare_loan_prepayment_scenarios',
    'get_credit_card_utilization',
    'get_debt_summary',
  ],
  investments: [
    'get_investment_portfolio',
    'analyze_asset_allocation',
    'get_investment_performance',
    'get_investment_valuation_history',
    'get_financial_overview',
  ],
  goalsAndPlanning: [
    'get_goal_details',
    'analyze_goal_progress',
    'simulate_goal_contributions',
    'compare_goal_scenarios',
    'analyze_retirement_scenario',
    'compare_wealth_scenarios',
    'analyze_savings_capacity',
    'get_goals_summary',
    'get_wealth_opportunities',
    'analyze_purchase_affordability',
  ],
  overview: [
    'get_financial_overview',
    'get_cashflow_summary',
    'get_financial_health',
    'get_debt_summary',
    'get_goals_summary',
    'get_budget_status',
  ],
} as const;

const DOMAIN_PATTERNS: Array<{ group: keyof typeof DOMAIN_TOOL_GROUPS; pattern: RegExp }> = [
  {
    group: 'transactions',
    pattern:
      /\b(spend|spent|spending|expense|expenses|income|salary|earn|earned|earning|transaction|transactions|merchant|payee|category|categories|food|grocer|dining|travel|shopping|rent|utility|utilities|refund|cash\s*flow|inflow|outflow|unusual)\b/i,
  },
  {
    group: 'budgets',
    pattern: /\b(budget|budgets|variance|overspend|overspent|limit|allowance|allocated)\b/i,
  },
  {
    group: 'recurring',
    pattern:
      /\b(recurring|subscription|subscriptions|autopay|netflix|spotify|membership|bill|bills|commitment|commitments|monthly\s+charge)\b/i,
  },
  {
    group: 'debt',
    pattern:
      /\b(loan|loans|emi|emis|debt|debts|mortgage|interest\s+rate|prepay|prepayment|payoff|credit\s*card|utilization|liability|liabilities|principal|tenure)\b/i,
  },
  {
    group: 'investments',
    pattern:
      /\b(invest|investment|investments|portfolio|stock|stocks|mutual\s*fund|sip|etf|equity|bond|fd|fixed\s*deposit|asset|assets|allocation|xirr|return|returns|valuation|net\s*worth)\b/i,
  },
  {
    group: 'goalsAndPlanning',
    pattern:
      /\b(goal|goals|target|retire|retirement|corpus|savings\s+capacity|save\s+more|afford|affordability|purchase|buy\s+a|house|car|wealth|opportunity|opportunities|forecast|projection)\b/i,
  },
];

const BROAD_FINANCIAL_PATTERN =
  /\b(how\s+am\s+i\s+doing|summarize|summary|overview|financial\s+health|finances|financial\s+status|money\s+status|snapshot|dashboard|balance|balances|account|accounts)\b/i;

/**
 * Deterministically selects the minimal relevant subset of financial tools
 * for the user's intent so simple greetings send 0 schemas and domain queries
 * avoid bloating input tokens with all 35 schemas.
 */
export function selectToolsForIntent(params: {
  message: string;
  recentUserMessages?: string[];
  allTools: AIProviderToolSpec[];
}): AIProviderToolSpec[] {
  const trimmed = params.message.trim();
  if (!trimmed || GREETING_OR_ACK_REGEX.test(trimmed)) {
    return [];
  }

  const matchedGroups = new Set<keyof typeof DOMAIN_TOOL_GROUPS>();
  const matchText = (text: string) => {
    for (const { group, pattern } of DOMAIN_PATTERNS) {
      if (pattern.test(text)) {
        matchedGroups.add(group);
      }
    }
  };

  matchText(trimmed);

  // Inherit domain context only if the current message looks like a short follow-up
  if (
    matchedGroups.size === 0 &&
    params.recentUserMessages &&
    params.recentUserMessages.length > 0 &&
    (trimmed.split(/\s+/).length <= 8 || FOLLOW_UP_PHRASE_REGEX.test(trimmed))
  ) {
    const recentCombined = params.recentUserMessages.slice(-2).join(' ');
    matchText(recentCombined);
  }

  if (matchedGroups.size === 0 && BROAD_FINANCIAL_PATTERN.test(trimmed)) {
    matchedGroups.add('overview');
  }

  if (matchedGroups.size === 0) {
    return [];
  }

  const allowedNames = new Set<string>();
  for (const group of matchedGroups) {
    for (const toolName of DOMAIN_TOOL_GROUPS[group]) {
      allowedNames.add(toolName);
    }
  }

  return params.allTools.filter((tool) => allowedNames.has(tool.name));
}
