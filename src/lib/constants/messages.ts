/**
 * WealthOS - Centralized Response & Validation Messages
 * Prevents magic strings in controllers, services, and route handlers.
 */

export const ResponseMessages = {
  // Generic
  SUCCESS: 'Operation completed successfully.',
  CREATED: 'Resource created successfully.',
  UPDATED: 'Resource updated successfully.',
  DELETED: 'Resource deleted successfully.',
  NOT_FOUND: 'The requested resource was not found.',
  UNAUTHORIZED: 'You are not authorized to perform this operation.',
  FORBIDDEN: 'Access denied to this resource.',
  VALIDATION_FAILED: 'Validation failed for the submitted data.',
  INTERNAL_ERROR: 'An unexpected internal error occurred. Please try again later.',
  CONFLICT: 'A conflict occurred with an existing resource.',

  // Auth
  AUTH_REGISTER_SUCCESS: 'Account registered successfully.',
  AUTH_LOGIN_SUCCESS: 'User logged in successfully.',
  AUTH_LOGOUT_SUCCESS: 'User logged out successfully.',
  AUTH_INVALID_CREDENTIALS: 'Invalid email or password.',
  AUTH_EMAIL_EXISTS: 'An account with this email address already exists.',
  AUTH_SESSION_EXPIRED: 'Your session has expired. Please log in again.',

  // Accounts
  ACCOUNT_CREATED: 'Account created successfully.',
  ACCOUNT_UPDATED: 'Account updated successfully.',
  ACCOUNT_ARCHIVED: 'Account archived successfully.',
  ACCOUNT_NOT_FOUND: 'Account not found or access denied.',
  ACCOUNT_NAME_DUPLICATE: 'An account with this name already exists.',
  ACCOUNT_HAS_TRANSACTIONS: 'Cannot delete account with existing transactions. Please archive it instead.',

  // Categories
  CATEGORY_CREATED: 'Category created successfully.',
  CATEGORY_UPDATED: 'Category updated successfully.',
  CATEGORY_DELETED: 'Category deleted successfully.',
  CATEGORY_NOT_FOUND: 'Category not found or access denied.',
  CATEGORY_NAME_DUPLICATE: 'A category with this name already exists for this type.',
  CATEGORY_CANNOT_DELETE_DEFAULT: 'Default system categories cannot be deleted.',

  // Transactions
  TRANSACTION_CREATED: 'Transaction recorded successfully.',
  TRANSACTION_UPDATED: 'Transaction updated successfully.',
  TRANSACTION_DELETED: 'Transaction deleted successfully.',
  TRANSACTION_NOT_FOUND: 'Transaction not found or access denied.',
  TRANSACTION_INVALID_AMOUNT: 'Transaction amount must be a positive number greater than zero.',
  TRANSACTION_TRANSFER_REQUIRES_DISTINCT_ACCOUNTS: 'Source and destination accounts must be different.',
  TRANSFER_CREATED: 'Inter-account transfer completed successfully.',

  // Statement Import
  IMPORT_BATCH_STARTED: 'Statement import initiated successfully.',
  IMPORT_BATCH_COMPLETED: 'Statement import processed successfully.',
  IMPORT_BATCH_FAILED: 'Statement import failed to process.',
  IMPORT_NO_VALID_ROWS: 'No valid transaction records were found in the uploaded file.',

  // Budgets
  BUDGET_CREATED: 'Budget created successfully.',
  BUDGET_UPDATED: 'Budget updated successfully.',
  BUDGET_ARCHIVED: 'Budget archived successfully.',
  BUDGET_COPIED: 'Budget copied successfully.',
  BUDGET_NOT_FOUND: 'Budget not found or access denied.',
  BUDGET_DUPLICATE_PERIOD: 'An active budget already exists for this month and currency.',
  BUDGET_ALLOCATION_EXCEEDS_LIMIT: 'Total category allocations cannot exceed the overall budget limit.',
  BUDGET_CONCURRENCY_CONFLICT: 'Budget was modified concurrently. Please refresh and try again.',

  // Recurring & Subscriptions
  RECURRING_CREATED: 'Recurring transaction rule created successfully.',
  RECURRING_UPDATED: 'Recurring transaction rule updated successfully.',
  RECURRING_CANCELLED: 'Recurring transaction rule cancelled successfully.',
  RECURRING_NOT_FOUND: 'Recurring transaction rule not found or access denied.',
  OCCURRENCE_NOT_FOUND: 'Scheduled occurrence not found or access denied.',
  OCCURRENCE_ALREADY_PROCESSED: 'This scheduled occurrence has already been processed.',
  SUBSCRIPTION_CREATED: 'Subscription created successfully.',
  SUBSCRIPTION_UPDATED: 'Subscription updated successfully.',
  SUBSCRIPTION_CANCELLED: 'Subscription cancelled successfully.',
  SUBSCRIPTION_NOT_FOUND: 'Subscription not found or access denied.',

  // Loans & Liabilities
  LOAN_CREATED: 'Loan created successfully.',
  LOAN_UPDATED: 'Loan updated successfully.',
  LOAN_ARCHIVED: 'Loan archived successfully.',
  LOAN_NOT_FOUND: 'Loan not found or access denied.',
  LOAN_REPAYMENT_RECORDED: 'Loan repayment recorded successfully.',
  LOAN_REPAYMENT_NOT_FOUND: 'Loan repayment record not found or access denied.',
  LOAN_ALREADY_PAID_OFF: 'This loan is already paid off.',
  LOAN_EXCEEDS_OUTSTANDING: 'Principal payment cannot exceed current outstanding principal.',

  // Investments & Assets
  HOLDING_CREATED: 'Investment holding created successfully.',
  HOLDING_UPDATED: 'Investment holding updated successfully.',
  HOLDING_ARCHIVED: 'Investment holding archived successfully.',
  HOLDING_NOT_FOUND: 'Investment holding not found or access denied.',
  INVESTMENT_TX_RECORDED: 'Investment transaction recorded successfully.',
  INVESTMENT_TX_REVERSED: 'Investment transaction reversed successfully.',
  INVESTMENT_TX_NOT_FOUND: 'Investment transaction not found or access denied.',
  INSUFFICIENT_HOLDING_UNITS: 'Sale or withdrawal quantity exceeds available holding units.',
  ASSET_CREATED: 'Asset created successfully.',
  ASSET_UPDATED: 'Asset updated successfully.',
  ASSET_ARCHIVED: 'Asset archived successfully.',
  ASSET_NOT_FOUND: 'Asset not found or access denied.',

  // Financial Goals & Planning
  GOAL_CREATED: 'Financial goal created successfully.',
  GOAL_UPDATED: 'Financial goal updated successfully.',
  GOAL_ARCHIVED: 'Financial goal archived successfully.',
  GOAL_NOT_FOUND: 'Financial goal not found or access denied.',
  GOAL_CONTRIBUTION_RECORDED: 'Goal contribution recorded successfully.',
  GOAL_CONTRIBUTION_REVERSED: 'Goal contribution reversed successfully.',
  GOAL_CONTRIBUTION_NOT_FOUND: 'Goal contribution record not found or access denied.',

  // Decision Intelligence & Purchase Scenarios
  PURCHASE_SCENARIO_SAVED: 'Purchase scenario saved successfully.',
  PURCHASE_SCENARIO_UPDATED: 'Purchase scenario updated successfully.',
  PURCHASE_SCENARIO_DELETED: 'Purchase scenario deleted successfully.',
  PURCHASE_SCENARIO_NOT_FOUND: 'Purchase scenario not found or access denied.',

  // AI Assistant & Orchestration
  AI_CONVERSATION_CREATED: 'AI conversation created successfully.',
  AI_CONVERSATION_DELETED: 'AI conversation deleted successfully.',
  AI_CONVERSATION_NOT_FOUND: 'AI conversation not found or access denied.',
  AI_PROVIDER_NOT_CONFIGURED:
    'AI provider is not configured. Please set AI_PROVIDER and its corresponding API key on the server.',
  AI_RATE_LIMIT_EXCEEDED: 'AI request rate limit exceeded. Please wait before sending another message.',
  AI_TOOL_LIMIT_EXCEEDED: 'Maximum tool execution limit reached for this request.',
  AI_PROVIDER_TIMEOUT: 'The AI provider timed out while processing your request.',
  AI_PROPOSAL_NOT_FOUND: 'Financial decision proposal not found or access denied.',
  AI_PROPOSAL_EXPIRED: 'This financial decision proposal has expired and must be regenerated with fresh data.',
  AI_PROPOSAL_INVALID_TRANSITION: 'This financial decision proposal cannot be updated in its current status.',
  AI_PROPOSAL_STALE_EVIDENCE:
    'Underlying financial balances or cashflow changed significantly since this proposal was generated.',
  AI_DUPLICATE_REQUEST: 'A request with this idempotency key is already being processed or has completed.',
  AI_ACTION_NOT_FOUND: 'Financial action proposal not found or access denied.',
  AI_ACTION_DISALLOWED: 'This financial action type is not allowlisted for AI-assisted execution.',
  AI_ACTION_EXECUTION_DISABLED:
    'AI action execution is currently disabled by server policy (AI_ACTION_EXECUTION_ENABLED).',
  AI_ACTION_EXPIRED: 'This action proposal has expired and cannot be approved or executed.',
  AI_ACTION_INVALID_TRANSITION: 'This action cannot transition from its current status.',
  AI_ACTION_INTEGRITY_MISMATCH:
    'Action payload integrity or version verification failed. Please create a fresh proposal.',
  AI_ACTION_RECONFIRMATION_REQUIRED:
    'Underlying financial state changed materially since this action was proposed. Explicit reconfirmation is required.',
  AI_ACTION_CONCURRENT_CONFLICT:
    'This action is already being approved or executed by another request.',
} as const;

export const ValidationMessages = {
  REQUIRED: (field: string) => `${field} is required.`,
  INVALID_EMAIL: 'Please provide a valid email address.',
  PASSWORD_TOO_SHORT: 'Password must be at least 8 characters long.',
  PASSWORD_REQUIRES_NUMBER: 'Password must contain at least one number.',
  PASSWORD_REQUIRES_SPECIAL: 'Password must contain at least one special character.',
  POSITIVE_AMOUNT: 'Amount must be greater than zero.',
  INVALID_DECIMAL: 'Amount must be a valid monetary value with up to 2 decimal places.',
  INVALID_DATE: 'Please provide a valid date.',
  INVALID_ID: 'Invalid identifier format.',
} as const;
