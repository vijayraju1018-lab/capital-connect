# LBI Database Architecture

## Persistence overview

The integrated Express API uses MongoDB through Mongoose. Database connection setup and strict environment isolation are in [`src/config/database.ts`](./src/config/database.ts) and [`src/config/env.ts`](./src/config/env.ts). The server connects before listening and reports a sanitized readiness state through `/api/v1/health/ready`.

| `NODE_ENV` | Expected database name | Purpose |
|---|---|---|
| `development` | `lbi_dev` | Local developer environment |
| `test` | `lbi_test` | Automated test isolation; enforced by config |
| `demo` | `lbi_demo` | Synthetic demo data |
| `production` | `lbi_prod` | Intended production database; Atlas not configured/verified |

The actual local health snapshot on 2026-12-19 reported `development`, `connected`, and `lbi_demo`. This verifies a local connection to the named database, not the database host's Atlas identity and not `lbi_prod`.

## Model inventory

A source scan found **74 distinct Mongoose model identifiers** in the integrated backend. These are declared model definitions, not proof that every corresponding collection exists or contains records in a connected deployment.

### Authentication and governance

`User`, `Session`, `RevokedToken`, `EmailVerificationToken`, `PasswordResetToken`, `SecurityEvent`, `AdminActionLog`, `DocumentReviewAudit`, `ComplianceCase`, `PlatformConfig`, `SupportTicket`.

### Business Owner and operations

`Business`, `BusinessOwnerProfile`, `BusinessDocument`, `BusinessAuditLog`, `FinancialAccount`, `FinancialPeriod`, `LedgerTransaction`, `RevenueRecord`, `ExpenseRecord`, `BusinessLiability`, `LiabilityRepayment`, `BusinessAsset`, `AssetDepreciationRecord`, `FundingRequirement`, `GeneratedReport`, `Notification`, `NotificationPreference`, `AiConversation`, `InventoryItem`, `StockMovement`, `Supplier`, `SupplierPayment`, `PurchaseOrder`, `GoodsReceipt`, `Project`, `Machinery`, `MaintenanceRecord`, `ProductionPlan`, `ProductionBatch`, `WorkOrder`, `SchedulerLock`.

### Investor and paper market

`InvestmentOpportunity`, `InvestorProfile`, `InvestorVerification`, `InvestorPreferences`, `InvestorFinancialProfile`, `InvestorWatchlist`, `InvestorBusinessInterest`, `InvestorDueDiligenceNote`, `InvestorComparison`, `InvestorOwnerMessage`, `InvestorNotification`, `InvestorResearchReport`, `InvestorVirtualWallet`, `InvestorPaperHolding`, `InvestorPaperOrder`.

### Documents, public websites, agreements, deals, and AI

`DocumentVersionCounter`, `DocumentIntelligenceRecord`, `BusinessWebsite`, `WebsiteVisitEvent`, `CustomerActivity`, `CustomerEnquiry`, `AgreementTemplate`, `AgreementVersion`, `UserAgreement`, `ConsentRecord`, `Deal`, `DealNotification`, `MasterAiApprovalTask`, `MasterAiConversation`, `MasterAiExecution`, `MasterAiFeedback`, `BusinessHealthSnapshot`.

## Relationships and ownership model

The schema layer uses MongoDB ObjectIds and business/user identifiers rather than relational foreign keys. Domain records reference a `businessId`, owner/user, investor, document, or workflow record where required. Business-owner request handlers apply authentication and business ownership checks before reading or mutating business-scoped data; see [`business-ownership.middleware.ts`](./src/modules/business-owner/middlewares/business-ownership.middleware.ts) and route middleware in [`business-owner.routes.ts`](./src/modules/business-owner/routes/business-owner.routes.ts).

Representative domain relationships:

- A business is owned by an authenticated business owner and is the scope for financial, project, inventory, document, risk, and disclosure records.
- Financial accounts group posted ledger lines; statements and cash-flow totals derive from those records and reporting periods.
- Investor profiles own investor preferences, watchlists, comparisons, due-diligence notes, research, and interest records.
- Documents connect to a business and carry review/disclosure/version metadata.
- Deals/agreements connect business, investor and governance events through IDs and workflow status.
- Master AI conversation, execution, feedback, approval, and health-snapshot records are separate collections.

These are application-level references; no live production database relationship audit was performed.

## Indexes, migrations, and seed data

The repository includes `database/indexes`, `database/migrations`, schema files, and separate demo/test fixtures. Mongoose schema files also define indexes. Production migration/index application and rollback have not been verified. Do not run demo seeders against production, and do not overwrite existing records. Confirm each script's database target before use.

## Financial representations

- Currency values are represented in explicit INR/paise forms in some APIs and decimal ledger amounts in accounting models.
- [`money.util.ts`](./src/modules/business-owner/utils/money.util.ts) provides integer minor-unit conversions to avoid ordinary floating-point amount arithmetic.
- Ledger-backed statements query posted/reversed transactions within a requested period and report data-availability/reconciliation fields.
- Financial-year helpers use India-style April–March financial years.
- See [`financial-statements.service.ts`](./src/modules/business-owner/services/financial-statements.service.ts) and [`financial-year.util.ts`](./src/modules/business-owner/utils/financial-year.util.ts). Production accounting review is outside this repository audit.

## Configuration and protection

Backend secrets belong in the root `.env` or hosting-provider secret configuration, never the frontend. Production configuration requires a MongoDB URI, `MONGODB_DB_NAME=lbi_prod`, exact HTTPS CORS origins, and distinct strong JWT secrets. The existing `.env.example` is sanitized.

The backend should be deployed with a least-privilege database user, TLS, Atlas network allowlisting, backups, restore testing, and monitoring. No production cluster, backup/restore procedure, migration operation, or collection inventory was verified in this assessment.
