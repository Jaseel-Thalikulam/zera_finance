# WealthOS — Intelligent Personal Finance & Wealth Management Platform

WealthOS is a production-grade, multi-user personal finance and wealth management platform designed to help users track money, optimize cash flow, eliminate liabilities, and systematically grow wealth.

Built with **Next.js App Router**, **TypeScript (Strict Mode)**, **Tailwind CSS**, and **MongoDB / Mongoose**, WealthOS treats financial accuracy as its highest priority: using deterministic arithmetic (`Decimal.js` and MongoDB `Decimal128`), double-entry atomic transfers, audit logging, and domain-driven modular boundaries.

---

## 1. Key Architectural Principles

1. **Deterministic Financial Arithmetic**:
   - Zero JavaScript floating-point errors (no `0.1 + 0.2 === 0.30000000000000004` anomalies).
   - All amounts are validated, stored as MongoDB `Decimal128`, and calculated using `Decimal.js` with half-up rounding.
2. **Double-Entry Transfer Atomicity**:
   - Transfers generate linked double-entry transaction pairs via `TransferGroup` using MongoDB ACID transactions.
   - Transfers never pollute income or expense cash flows.
3. **Credit Card Semantics**:
   - Credit cards operate with liability-specific semantics (charges increase owed balance; payments decrease owed balance).
4. **Clean Domain Separation**:
   - Domain logic is decoupled from Next.js route handlers into reusable services (`FinancialCalculator`, `BalanceService`, `AuditService`).
5. **Auditing & Reversibility**:
   - Every financial state change generates an immutable audit record in `audit_logs`.
6. **India-First Localization**:
   - Primary currency: **INR (₹)**
   - Financial Year: **April 1 to March 31**
   - Timezone: **Asia/Kolkata**
   - Number formatting: Indian numbering system (`₹1,50,000.00`).

---

## 2. Project Directory Structure

```text
finance_manager/
├── src/
│   ├── app/                      # Next.js App Router (pages & API route handlers)
│   ├── config/                   # Strongly typed environment configuration
│   ├── types/                    # Domain enums, monetary contracts, model interfaces
│   │   ├── enums.ts              # AccountType, TransactionType, Currency, etc.
│   │   ├── money.ts              # Precision contracts
│   │   └── models.ts             # Strongly typed Mongoose document interfaces
│   ├── lib/
│   │   ├── mongodb.ts            # Mongoose connection pool & transaction manager
│   │   ├── constants/            # HTTP status, standardized messages, market defaults
│   │   ├── errors/               # Domain error hierarchy (AppError, ValidationError, etc.)
│   │   ├── utils/
│   │   │   ├── money.ts          # Money precision engine (Decimal.js)
│   │   │   ├── api-response.ts   # Standardized JSON response envelope
│   │   │   └── logger.ts         # Structured JSON logger with sensitive data redaction
│   │   └── validators/           # Zod request validators for all entities
│   ├── models/                   # Mongoose schemas & indexes
│   │   ├── user.model.ts
│   │   ├── account.model.ts
│   │   ├── category.model.ts
│   │   ├── transaction.model.ts
│   │   ├── transfer-group.model.ts
│   │   ├── import-batch.model.ts
│   │   └── audit-log.model.ts
│   ├── services/                 # Pure domain business services
│   │   ├── financial-calculator.ts # Balance, cash flow, and net worth math
│   │   ├── balance-service.ts     # Ledger aggregation and balance reconciliation
│   │   └── audit-service.ts       # Immutable audit trail creation
│   └── modules/                  # Business domains
│       ├── auth/
│       ├── users/
│       ├── accounts/
│       ├── categories/
│       ├── transactions/
│       ├── imports/
│       ├── analytics/
│       └── planning/
├── scripts/
│   └── verify-foundation.ts      # Automated schema, precision, and validation test
├── .env.example                  # Environment configuration template
├── docker-compose.yml            # Local MongoDB replica set (for ACID transactions)
├── Dockerfile                    # Multi-stage production container
└── README.md
```

---

## 3. Database Collections & Index Strategy

| Collection | Description | High-Traffic Query Indexes |
| :--- | :--- | :--- |
| `users` | User credentials & localization preferences | `{ email: 1 }` (unique) |
| `accounts` | Bank accounts, cash wallets, cards | `{ userId: 1, name: 1 }`, `{ userId: 1, isActive: 1 }`, `{ userId: 1, accountType: 1 }` |
| `categories` | Income and expense classification | `{ userId: 1, type: 1 }`, `{ isDefault: 1, type: 1 }`, `{ userId: 1, name: 1, type: 1 }` |
| `transactions` | Core financial ledger records | `{ userId: 1, transactionDate: -1 }`, `{ userId: 1, accountId: 1, transactionDate: -1 }`, `{ userId: 1, categoryId: 1, transactionDate: -1 }`, `{ userId: 1, type: 1, transactionDate: -1 }`, `{ transferGroupId: 1 }`, `{ importBatchId: 1 }` |
| `transfer_groups`| Double-entry transfer coordinator | `{ userId: 1, transactionDate: -1 }`, `{ sourceAccountId: 1 }`, `{ destinationAccountId: 1 }` |
| `import_batches` | Statement parsing & deduplication tracking | `{ userId: 1, createdAt: -1 }`, `{ accountId: 1, createdAt: -1 }` |
| `audit_logs` | Immutable audit trail | `{ userId: 1, entityType: 1, entityId: 1 }`, `{ userId: 1, createdAt: -1 }` |

---

## 4. Getting Started

### Prerequisites
- **Node.js**: v20 or higher (v24 recommended)
- **MongoDB**: v6.0 or higher (replica set recommended to support ACID transactions)
- **Docker & Docker Compose** (optional)

### Setup Instructions

1. **Clone the repository and install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env.local
   ```
   Edit `.env.local` with your configuration:
   ```env
   NODE_ENV=development
   PORT=3000
   MONGODB_URI=mongodb://localhost:27017/wealthos
   JWT_SECRET=your_secure_random_key_with_at_least_32_characters
   DEFAULT_CURRENCY=INR
   DEFAULT_TIMEZONE=Asia/Kolkata
   ```

3. **Start MongoDB via Docker (Optional):**
   ```bash
   docker compose up -d mongodb
   ```

4. **Verify the Foundation Architecture:**
   ```bash
   npx tsx scripts/verify-foundation.ts
   ```

5. **Start the Development Server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 5. Implementation Roadmap

- [x] **Phase 1A: Project Foundation & Domain Architecture**
  - Next.js 16 + TypeScript project scaffolding
  - Domain enums, precision money types, and contracts
  - Mongoose models (`User`, `Account`, `Category`, `Transaction`, `TransferGroup`, `ImportBatch`, `AuditLog`) with compound indexes
  - Precise `Decimal.js` and `Decimal128` financial arithmetic
  - Reusable domain services (`FinancialCalculator`, `BalanceService`, `AuditService`)
  - Centralized Zod request validators
  - Structured logging with credential redaction
  - Standardized API response handlers and error hierarchy
  - Docker and docker-compose configurations
- [x] **Phase 1B: Authentication & User Isolation**
  - Memory-hard Argon2id password hashing (`@node-rs/argon2`)
  - Cryptographically secure 64-char random session tokens with SHA-256 database token hashing
  - `Session` model with TTL auto-cleanup indexes (`expiresAt`) and `lastUsedAt` tracking
  - Sliding-window brute-force rate limiter (`RateLimiter`) for login protection
  - HTTP-only, SameSite=Lax, Secure session cookie management
  - Route protection proxy (`src/proxy.ts`) and API authentication validator (`requireAuth()`)
  - Endpoints: `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`
  - Polished financial UI: `/login` and `/register` with form validation, password strength indicators, and authenticated `/dashboard` placeholder
- [ ] **Phase 1C: Accounts & Category Management**
  - CRUD operations for multi-account setup and hierarchical income/expense categories.
- [ ] **Phase 1D: Financial Ledger & Atomic Transfers**
  - Income, expense, adjustment, and ACID-compliant inter-account transfers.
- [ ] **Phase 1E: Bank Statement Import Engine**
  - CSV/Excel parsing, column mapping, normalization, duplicate detection, and batch import.
- [ ] **Phase 1F: Dashboard & Financial Visualizations**
  - Net cash flow, balance trends, monthly breakdown, and category distribution using Recharts and Tailwind CSS.
