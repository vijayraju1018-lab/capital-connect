# LBI Business Owner Backend — API & Integration Contract (Phase 2)

- **Base URL Prefix:** `/api/v1/business-owner` (configurable via `API_PREFIX`)
- **Module Owner:** Lasya (Business Owner Backend)
- **Auth Dependency:** Consumes `AuthMiddlewareContract` (`src/core/types/auth-contract.ts`) owned by **Srinu**
- **Frontend Consumer:** **Suprajah**

---

## 1. Authentication & Authorization Expectations

Every `/api/v1/business-owner/*` endpoint requires:
- `Authorization: Bearer <JWT>` (verified by Srinu's `authenticate` middleware)
- Populated `req.user` conforming to `AuthenticatedUser`:
  ```ts
  {
    userId: string;
    email?: string;
    role: 'business_owner' | 'investor' | 'admin' | 'super_admin';
    permissions?: string[];
  }
  ```
- **Fail-Closed Default:** Until `src/modules/auth` is implemented and passed into `createApiRouter({ auth })`, all `/api/v1/business-owner/*` routes return `503 Service Unavailable` with error code `AUTH_DEPENDENCY_MISSING`.
- **Ownership Isolation:** All `:businessId` endpoints validate MongoDB ObjectId syntax (`400 INVALID_IDENTIFIER`) and enforce `requireBusinessAccess`, denying cross-business access with `403 CROSS_BUSINESS_ACCESS_DENIED`.

---

## 2. Standardized Envelopes

### Success Response
```json
{
  "success": true,
  "message": "Business registered successfully",
  "data": {},
  "meta": {
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "totalPages": 1,
      "hasNextPage": false,
      "hasPrevPage": false
    }
  },
  "requestId": "uuid"
}
```

### Error Response
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "field": "identifiers.cin", "message": "CIN is required for private_limited ownership structure" }]
  },
  "requestId": "uuid"
}
```

---

## 3. Domain Enums & Conditional Rules

### Business Categories (`category`)
`retail_and_commerce`, `food_and_beverage`, `manufacturing_and_industrial`, `agriculture_and_agritech`, `healthcare_and_wellness`, `education_and_training`, `hospitality_and_tourism`, `logistics_and_supply_chain`, `construction_and_real_estate`, `professional_services`, `technology_and_it`, `textiles_and_apparel`, `automotive_and_mobility`, `renewable_energy_and_utilities`, `other`

### Business Types (`businessType`)
`manufacturing`, `trading`, `services`, `retail`, `wholesale`, `agriculture`, `hospitality`, `healthcare`, `education`, `technology`, `logistics`, `construction`, `other`

### Ownership Structures (`ownershipStructure`) & Conditional Identifiers
| Ownership Structure | Required Identifier(s) | Mandatory Documents for Verification Submission |
|---|---|---|
| `proprietorship` | *(none mandatory at draft)* | `owner_identity_proof`, `address_proof`, `business_registration_certificate` |
| `partnership` | *(none mandatory at draft)* | `owner_identity_proof`, `address_proof`, `partnership_deed` |
| `llp` | `identifiers.llpin` (`AAA-1234`) | `owner_identity_proof`, `address_proof`, `llp_agreement` |
| `private_limited` | `identifiers.cin` (21-char MCA CIN) | `owner_identity_proof`, `address_proof`, `cin_certificate` |
| `public_limited` | `identifiers.cin` (21-char MCA CIN) | `owner_identity_proof`, `address_proof`, `cin_certificate` |
| `one_person_company` | `identifiers.cin` (21-char MCA CIN) | `owner_identity_proof`, `address_proof`, `cin_certificate` |
| `other` | *(none mandatory at draft)* | `owner_identity_proof`, `address_proof`, `business_registration_certificate` |

Optional validated identifiers: `gstin`, `udyamNumber` (`UDYAM-XX-00-0000000`), `pan`, `otherRegistrationNumber`. All statutory identifiers are normalized to uppercase and checked for uniqueness across active businesses (`409 DUPLICATE_BUSINESS_IDENTIFIER`).

---

## 4. Phase 2 Endpoint Inventory

### A. Business Owner Profile & Authorized Representatives

| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/profile` | `business_owner` | Retrieve owner profile, associated businesses, and missing profile fields |
| `PUT` | `/profile` | `business_owner` | Create or update owner profile |
| `POST` | `/profile/representatives` | `business_owner` | Add an authorized representative |
| `PATCH` | `/profile/representatives/:representativeId` | `business_owner` | Update representative details, permissions, or active status |
| `DELETE` | `/profile/representatives/:representativeId` | `business_owner` | Soft-deactivate an authorized representative |

#### `PUT /profile` Request Body
```json
{
  "fullName": "Ananya Rao",
  "dateOfBirth": "1989-05-14",
  "designation": "Managing Director",
  "bio": "15 years in precision engineering.",
  "contact": {
    "primaryEmail": "ananya@example.in",
    "primaryPhone": "+919845012345",
    "alternatePhone": "+919845012346",
    "whatsappNumber": "+919845012345"
  },
  "address": {
    "line1": "12 Industrial Road",
    "line2": "Phase 2",
    "city": "Bengaluru",
    "district": "Bengaluru Urban",
    "state": "Karnataka",
    "pinCode": "560058",
    "country": "India"
  }
}
```

#### `POST /profile/representatives` Request Body
```json
{
  "fullName": "Karthik Nair",
  "designation": "Compliance Officer",
  "email": "karthik@example.in",
  "phone": "+919900112233",
  "userId": "optional-auth-user-id",
  "permissions": ["view", "edit_profile", "manage_documents", "submit_verification"]
}
```

---

### B. Business Registration & Management

| Method | Endpoint | Allowed Roles | Ownership Guard | Description |
|---|---|---|---|---|
| `POST` | `/businesses` | `business_owner` | Authenticated owner | Register a new business (`draft` status) |
| `GET` | `/businesses` | `business_owner` | Authenticated owner | Paginated list (`?page=1&limit=20&verificationStatus=&category=`) |
| `GET` | `/businesses/:businessId` | `business_owner`, `admin`, `super_admin` | Owner / Rep(`view`) / Admin | Get business + completion readiness summary |
| `PATCH` | `/businesses/:businessId` | `business_owner` | Owner / Rep(`edit_profile`) | Update business (blocked while `under_review`) |
| `GET` | `/businesses/:businessId/completion` | `business_owner`, `admin`, `super_admin` | Owner / Rep(`view`) / Admin | Get completion percentage & missing requirements |
| `GET` | `/businesses/:businessId/audit-logs` | `business_owner`, `admin`, `super_admin` | Owner / Rep(`view`) / Admin | Paginated audit trail (`?page=1&limit=20`) |

#### `POST /businesses` Request Body
```json
{
  "businessName": "Deccan Precision Tools",
  "description": "CNC machining and precision industrial component manufacturing unit.",
  "businessType": "manufacturing",
  "industry": "Precision Engineering",
  "category": "manufacturing_and_industrial",
  "ownershipStructure": "private_limited",
  "address": {
    "line1": "Plot 42, Peenya Industrial Area",
    "line2": "2nd Stage",
    "landmark": "Near Metro Station",
    "city": "Bengaluru",
    "district": "Bengaluru Urban",
    "state": "Karnataka",
    "pinCode": "560058",
    "country": "India"
  },
  "contact": {
    "email": "info@deccanprecision.in",
    "phone": "+919845012345",
    "alternatePhone": "+918023456789",
    "website": "https://deccanprecision.in"
  },
  "identifiers": {
    "cin": "U29200KA2020PTC134567",
    "gstin": "29AABCD1234E1Z5",
    "udyamNumber": "UDYAM-KA-03-0045678",
    "pan": "AABCD1234E"
  }
}
```

---

### C. Business Document Management

| Method | Endpoint | Allowed Roles | Ownership Guard | Description |
|---|---|---|---|---|
| `POST` | `/businesses/:businessId/documents` | `business_owner` | Owner / Rep(`manage_documents`) | Upload document (`multipart/form-data`) |
| `GET` | `/businesses/:businessId/documents` | `business_owner`, `admin`, `super_admin` | Owner / Rep(`view`) / Admin | List active documents metadata |
| `GET` | `/businesses/:businessId/documents/:documentId` | `business_owner`, `admin`, `super_admin` | Owner / Rep(`view`) / Admin | Get single document metadata |
| `GET` | `/businesses/:businessId/documents/:documentId/download` | `business_owner`, `admin`, `super_admin` | Owner / Rep(`view`) / Admin | Authenticated binary download |
| `DELETE` | `/businesses/:businessId/documents/:documentId` | `business_owner` | Owner / Rep(`manage_documents`) | Delete document (blocked if `under_review` or approved) |

#### Upload Requirements (`POST /businesses/:businessId/documents`)
- **Content-Type:** `multipart/form-data`
- **File field name:** `file`
- **Allowed MIME types:** `application/pdf`, `image/jpeg`, `image/png`, `image/webp` (validated by both MIME type and binary magic-byte header)
- **Max size:** `MAX_DOCUMENT_SIZE_MB` (default `5 MB`)
- **Form fields:**
  - `documentType`: one of `business_registration_certificate`, `gst_certificate`, `cin_certificate`, `llp_agreement`, `partnership_deed`, `udyam_certificate`, `pan_card`, `owner_identity_proof`, `address_proof`, `business_photograph`, `supporting_document`
  - `title`: string (2–150 chars)
  - `description`: optional string (max 500 chars)
- **Versioning:** Re-uploading a single-instance certificate (`cin_certificate`, `gst_certificate`, etc.) archives the prior version and increments `version`. `business_photograph` and `supporting_document` allow multiple active files.

---

### D. Verification Workflow

| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/businesses/:businessId/verification` | `business_owner`, `admin`, `super_admin` | Get verification status, document review statuses, and readiness |
| `POST` | `/businesses/:businessId/verification/submit` | `business_owner` (or Rep `submit_verification`) | Submit `draft` or `resubmission_required` business for review |
| `PATCH` | `/businesses/:businessId/verification/review` | `admin`, `super_admin` | Admin transition to `under_review`, `approved`, `rejected`, or `resubmission_required` |
| `PATCH` | `/businesses/:businessId/documents/:documentId/verify` | `admin`, `super_admin` | Admin verify/reject individual document |

#### Allowed State Transitions
- **Owner (`POST .../verification/submit`):**
  - `draft` → `submitted`
  - `resubmission_required` → `submitted`
  - Blocked with `422 INCOMPLETE_SUBMISSION` if required business fields, owner profile fields, or mandatory documents are missing.
- **Admin (`PATCH .../verification/review`):**
  - `submitted` → `under_review` | `approved` | `rejected` | `resubmission_required`
  - `under_review` → `approved` | `rejected` | `resubmission_required`
  - `rejectionReason` is required when `status === 'rejected'`.
  - `resubmissionNotes` or non-empty `requiredActions` is required when `status === 'resubmission_required'`.

---

## 5. Phase 3 – Financial Accounts, Ledger Transactions & Financial Summaries

All financial routes require `Authorization: Bearer <JWT>`, ownership isolation (`requireBusinessAccess`), and `manage_financials` (for writes) or `view_financials` (for reads) when accessed by an authorized representative.

See [LBI-FINANCIAL-CALCULATION-RULES.md](file:///c:/Users/Ammu/Downloads/lbi/capital-connect/LBI-FINANCIAL-CALCULATION-RULES.md) for decimal arithmetic, double-entry balancing, Profit vs Cash Flow separation, and immutability rules.

### A. Financial Accounts (Chart of Accounts)

| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/financial-accounts` | `business_owner` | Create account (`asset`, `liability`, `equity`, `revenue`, `expense`) |
| `GET` | `/businesses/:businessId/financial-accounts` | `business_owner`, `admin`, `super_admin` | List business accounts (`?accountType=&currency=&isActive=`) |
| `GET` | `/businesses/:businessId/financial-accounts/:accountId` | `business_owner`, `admin`, `super_admin` | Get account details with posted debits, credits, and net balance |
| `PATCH` | `/businesses/:businessId/financial-accounts/:accountId` | `business_owner` | Update account (`accountType`, `currency`, `isCashEquivalent` locked once posted entries exist) |
| `DELETE` | `/businesses/:businessId/financial-accounts/:accountId` | `business_owner` | Deactivate account (blocked if in drafts or non-zero posted balance) |

#### `POST /businesses/:businessId/financial-accounts` Request Body
```json
{
  "accountCode": "BANK-1010",
  "name": "HDFC Current Account",
  "accountType": "asset",
  "subType": "bank",
  "currency": "INR",
  "isCashEquivalent": true,
  "description": "Primary operating current account"
}
```

### B. Ledger Transactions, Revenue & Expenses

| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/ledger/transactions` | `business_owner` | Create balanced double-entry journal/adjustment (`draft` or `posted`) |
| `POST` | `/businesses/:businessId/ledger/revenue` | `business_owner` | Record revenue (`asset` debit + `revenue` credit) |
| `POST` | `/businesses/:businessId/ledger/expenses` | `business_owner` | Record expense (`expense` debit + `asset`/`liability` credit) |
| `GET` | `/businesses/:businessId/ledger/transactions` | `business_owner`, `admin`, `super_admin` | Paginated transactions (`?page=&limit=&status=&entryType=&category=&accountId=&currency=&fromDate=&toDate=`) |
| `GET` | `/businesses/:businessId/ledger/transactions/:transactionId` | `business_owner`, `admin`, `super_admin` | Get single transaction details |
| `PATCH` | `/businesses/:businessId/ledger/transactions/:transactionId` | `business_owner` | Update `draft` transaction only (`409 IMMUTABLE_POSTED_TRANSACTION` otherwise) |
| `POST` | `/businesses/:businessId/ledger/transactions/:transactionId/post` | `business_owner` | Post a `draft` transaction |
| `POST` | `/businesses/:businessId/ledger/transactions/:transactionId/void` | `business_owner` | Void a `draft` transaction (`reason` required; posted entries must be reversed) |
| `POST` | `/businesses/:businessId/ledger/transactions/:transactionId/reverse` | `business_owner` | Atomically create reversal entry for a `posted` transaction (`reason` required) |
| `POST` | `/businesses/:businessId/ledger/transactions/:transactionId/adjust` | `business_owner` | Post a linked adjustment transaction referencing a `posted` entry |

> **Monetary Format Requirement:** All amounts (`amount`, `lines[].amount`) must be passed as **canonical decimal strings** with up to 2 decimal places (e.g., `"12500.50"`), never as JSON floating-point numbers.

#### `POST /businesses/:businessId/ledger/revenue` Request Body
```json
{
  "transactionDate": "2026-12-07T10:00:00.000Z",
  "description": "Wholesale spice order #104",
  "category": "product_sales",
  "amount": "10000.00",
  "currency": "INR",
  "paymentMethod": "bank_transfer",
  "debitAccountId": "6760...",
  "revenueAccountId": "6760...",
  "referenceNumber": "INV-104",
  "idempotencyKey": "order-104-rev",
  "counterpartyName": "Sri Lakshmi Traders",
  "status": "posted"
}
```

### C. Financial Reports (Trial Balance & Summary)

| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/businesses/:businessId/financials/trial-balance` | `business_owner`, `admin`, `super_admin` | Account-wise debits, credits, net balances, and `isBalanced` (`?currency=INR&fromDate=&toDate=`) |
| `GET` | `/businesses/:businessId/financials/summary` | `business_owner`, `admin`, `super_admin` | Separated `profitAndLoss` and `cashFlow` summary (`?currency=INR&fromDate=&toDate=`) |
| `GET` | `/businesses/:businessId/financials/overview` | `business_owner`, `admin`, `super_admin` | Complete overview: P&L, Cash Flow, Balance Sheet Net Worth, Asset & Liability Registers, Revenue & Expense breakdowns (`?currency=INR&groupBy=month&fromDate=&toDate=`) |

### D. Phase 3 Error Codes
`DUPLICATE_ACCOUNT_CODE`, `FINANCIAL_ACCOUNT_NOT_FOUND`, `ACCOUNT_HAS_POSTED_TRANSACTIONS`, `ACCOUNT_IN_DRAFT_TRANSACTIONS`, `ACCOUNT_NON_ZERO_BALANCE`, `INVALID_LEDGER_ACCOUNT`, `CURRENCY_MISMATCH`, `UNBALANCED_LEDGER_ENTRY`, `DUPLICATE_TRANSACTION_REFERENCE`, `DUPLICATE_IDEMPOTENCY_KEY`, `LEDGER_TRANSACTION_NOT_FOUND`, `IMMUTABLE_POSTED_TRANSACTION`, `INVALID_TRANSACTION_STATUS`, `ALREADY_REVERSED`, `INVALID_REVENUE_DEBIT_ACCOUNT`, `INVALID_REVENUE_CREDIT_ACCOUNT`, `INVALID_EXPENSE_DEBIT_ACCOUNT`, `INVALID_EXPENSE_CREDIT_ACCOUNT`.

---

## 6. Phase 4 – Revenue, Expenses, Assets & Liabilities Endpoints

### A. Revenue Management
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/revenues` | `business_owner` | Record revenue with source, category, payment method, and linked posted ledger entry |
| `GET` | `/businesses/:businessId/revenues` | `business_owner`, `admin`, `super_admin` | Paginated revenue records (`?page=&limit=&source=&category=&currency=&fromDate=&toDate=`) |
| `GET` | `/businesses/:businessId/revenues/summary` | `business_owner`, `admin`, `super_admin` | Summaries by `day`, `month`, `quarter`, or `financial_year`, plus `bySource` and `byCategory` |
| `GET` | `/businesses/:businessId/revenues/:revenueId` | `business_owner`, `admin`, `super_admin` | Get single revenue record |

### B. Expense Management
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/expenses` | `business_owner` | Record paid or pending/accrued expense with recurring support |
| `GET` | `/businesses/:businessId/expenses` | `business_owner`, `admin`, `super_admin` | Paginated expenses (`?paymentStatus=pending|paid|overdue|cancelled&isRecurring=&category=`) |
| `GET` | `/businesses/:businessId/expenses/summary` | `business_owner`, `admin`, `super_admin` | Totals (`paidTotal`, `pendingTotal`, `overdueTotal`, `recurringCount`), `byCategory`, `byPeriod` |
| `GET` | `/businesses/:businessId/expenses/:expenseId` | `business_owner`, `admin`, `super_admin` | Get single expense record |
| `POST` | `/businesses/:businessId/expenses/:expenseId/pay` | `business_owner` | Settle pending/overdue expense and post payment ledger transaction |

### C. Asset Management & Depreciation
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/assets` | `business_owner` | Register asset + post acquisition ledger entry |
| `GET` | `/businesses/:businessId/assets` | `business_owner`, `admin`, `super_admin` | Paginated asset register (`?category=&status=&currency=`) |
| `GET` | `/businesses/:businessId/assets/summary` | `business_owner`, `admin`, `super_admin` | Historical cost, accumulated depreciation, book value, and category breakdown |
| `GET` | `/businesses/:businessId/assets/:assetId` | `business_owner`, `admin`, `super_admin` | Get asset details + immutable depreciation history |
| `POST` | `/businesses/:businessId/assets/:assetId/depreciate` | `business_owner` | Record Straight-Line or WDV depreciation + post ledger entry |
| `POST` | `/businesses/:businessId/assets/:assetId/dispose` | `business_owner` | Dispose asset, compute gain/loss, post balanced disposal ledger entry |

### D. Liability Management & Repayments
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/liabilities` | `business_owner` | Record loan/borrowing/liability + optional origination ledger entry |
| `GET` | `/businesses/:businessId/liabilities` | `business_owner`, `admin`, `super_admin` | Paginated liabilities (`?liabilityType=&status=&currency=`) |
| `GET` | `/businesses/:businessId/liabilities/summary` | `business_owner`, `admin`, `super_admin` | Original principal, paid principal/interest, outstanding principal, overdue count |
| `GET` | `/businesses/:businessId/liabilities/:liabilityId` | `business_owner`, `admin`, `super_admin` | Get liability details + repayment history |
| `POST` | `/businesses/:businessId/liabilities/:liabilityId/repayments` | `business_owner` | Record principal + interest repayment + post balanced ledger entry |

### E. Phase 4 Error Codes
`DUPLICATE_REVENUE_REFERENCE`, `REVENUE_RECORD_NOT_FOUND`, `DUPLICATE_EXPENSE_REFERENCE`, `EXPENSE_RECORD_NOT_FOUND`, `EXPENSE_ALREADY_PAID`, `EXPENSE_CANCELLED`, `DUPLICATE_ASSET_CODE`, `ASSET_NOT_FOUND`, `ASSET_DISPOSED`, `ASSET_FULLY_DEPRECIATED`, `ASSET_ALREADY_DISPOSED`, `DUPLICATE_DEPRECIATION_PERIOD`, `INVALID_ASSET_ACCOUNT`, `INVALID_FUNDING_ACCOUNT`, `INVALID_DEPRECIATION_EXPENSE_ACCOUNT`, `INVALID_ACCUMULATED_DEPRECIATION_ACCOUNT`, `INVALID_PROCEEDS_ACCOUNT`, `GAIN_LOSS_ACCOUNT_REQUIRED`, `INVALID_GAIN_LOSS_ACCOUNT`, `DUPLICATE_LIABILITY_CODE`, `LIABILITY_NOT_FOUND`, `LIABILITY_ALREADY_PAID_OFF`, `DUPLICATE_REPAYMENT_REFERENCE`, `OVERPAYMENT_NOT_ALLOWED`, `INVALID_LIABILITY_ACCOUNT`, `INVALID_PAYMENT_ACCOUNT`, `INVALID_INTEREST_EXPENSE_ACCOUNT`.

---

## 7. Phase 5 – Financial Statements, Reconciliation, Dashboard & Period Closing

### A. Financial Statements & Dashboard
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/businesses/:businessId/financials/statements/profit-and-loss` | `business_owner`, `admin`, `super_admin` | P&L (`?financialYear=FY2026-27&quarter=Q1..Q4&fromDate=&toDate=&currency=INR`) |
| `GET` | `/businesses/:businessId/financials/statements/balance-sheet` | `business_owner`, `admin`, `super_admin` | Balance Sheet & accounting equation check (`?financialYear=&asOfDate=&currency=INR`) |
| `GET` | `/businesses/:businessId/financials/statements/cash-flow` | `business_owner`, `admin`, `super_admin` | Cash Flow Statement (`operating`, `investing`, `financing`, opening/closing cash reconciliation) |
| `GET` | `/businesses/:businessId/financials/reconciliation` | `business_owner`, `admin`, `super_admin` | Read-only reconciliation across Trial Balance, Revenue, Expense, Assets & Liabilities |
| `GET` | `/businesses/:businessId/financials/dashboard` | `business_owner`, `admin`, `super_admin` | 12-month (Apr–Mar), 4-quarter (Q1–Q4), KPIs, annual summary, and data availability (`?financialYear=&currency=INR`) |

### B. Financial Period Closing & Adjustments
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/businesses/:businessId/financial-periods` | `business_owner`, `admin`, `super_admin` | List stored period closing records |
| `GET` | `/businesses/:businessId/financial-periods/:financialYear` | `business_owner`, `admin`, `super_admin` | Get status (`open` or `closed`) & snapshot for an Indian FY (`FY2026-27`) |
| `POST` | `/businesses/:businessId/financial-periods/:financialYear/close` | `business_owner`, `admin`, `super_admin` | Explicitly close FY (`{ confirmClose: true, currency: "INR", notes? }`) |
| `POST` | `/businesses/:businessId/financial-periods/:financialYear/reopen` | `business_owner`, `admin`, `super_admin` | Reopen a closed FY (`{ reason }`) with audit trail |
| `POST` | `/businesses/:businessId/financial-periods/:financialYear/adjustments` | `business_owner`, `admin`, `super_admin` | Post authorized balanced adjustment entry into a closed FY |

### C. Phase 5 Error Codes
`INVALID_FINANCIAL_YEAR`, `INVALID_DATE_RANGE`, `FINANCIAL_PERIOD_CLOSED`, `FINANCIAL_PERIOD_ALREADY_CLOSED`, `FINANCIAL_PERIOD_NOT_CLOSED`, `OPEN_DRAFTS_IN_PERIOD`, `PERIOD_NOT_BALANCED`, `DATE_OUTSIDE_FINANCIAL_YEAR`.

---

## 8. Phase 6 – Industrial Inventory, Suppliers, Purchase Orders & Reports

All routes enforce `Authorization: Bearer <JWT>`, `requireBusinessAccess`, and `manage_operations` (writes) or `view_operations` (reads). See [LBI-INDUSTRIAL-OPERATIONS-IMPLEMENTATION.md](file:///c:/Users/Ammu/Downloads/lbi/capital-connect/LBI-INDUSTRIAL-OPERATIONS-IMPLEMENTATION.md) for concurrency and WAC details.

### A. Inventory & Stock Movements
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/inventory/items` | `business_owner` | Create raw material, component, finished good, or consumable |
| `GET` | `/businesses/:businessId/inventory/items` | `business_owner`, `admin`, `super_admin` | List inventory items (`?itemType=&category=&status=&lowStockOnly=true`) |
| `GET` | `/businesses/:businessId/inventory/items/:itemId` | `business_owner`, `admin`, `super_admin` | Get item details, quantities & WAC valuation |
| `PATCH` | `/businesses/:businessId/inventory/items/:itemId` | `business_owner` | Update item metadata/thresholds/status |
| `POST` | `/businesses/:businessId/inventory/items/:itemId/movements` | `business_owner` | Atomic stock-in, stock-out, adjustment, reserve, release, mark/write-off damaged (`reason` required) |
| `GET` | `/businesses/:businessId/inventory/movements` | `business_owner`, `admin`, `super_admin` | Paginated stock movement history (`?itemId=&movementType=&fromDate=&toDate=`) |
| `GET` | `/businesses/:businessId/inventory/reports/stock-summary` | `business_owner`, `admin`, `super_admin` | Current stock totals & value by itemType |
| `GET` | `/businesses/:businessId/inventory/reports/low-stock` | `business_owner`, `admin`, `super_admin` | Items at or below `minimumStockQuantity` with deficit quantity |
| `GET` | `/businesses/:businessId/inventory/reports/valuation` | `business_owner`, `admin`, `super_admin` | Weighted Average Cost inventory valuation report |

### B. Suppliers
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/suppliers` | `business_owner` | Register supplier profile & payment terms |
| `GET` | `/businesses/:businessId/suppliers` | `business_owner`, `admin`, `super_admin` | Paginated supplier list (`?status=&category=`) |
| `GET` | `/businesses/:businessId/suppliers/:supplierId` | `business_owner`, `admin`, `super_admin` | Supplier details with PO total, paid, and outstanding payable summary |
| `PATCH` | `/businesses/:businessId/suppliers/:supplierId` | `business_owner` | Update supplier profile, materials, or status |
| `GET` | `/businesses/:businessId/suppliers/reports/purchase-summary` | `business_owner`, `admin`, `super_admin` | Supplier-wise purchase & payable summary |

### C. Purchase Orders, Goods Receipts & Payments
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/purchase-orders` | `business_owner` | Create `draft` PO (no ledger posting) |
| `GET` | `/businesses/:businessId/purchase-orders` | `business_owner`, `admin`, `super_admin` | List POs (`?supplierId=&status=&currency=&fromDate=&toDate=`) |
| `GET` | `/businesses/:businessId/purchase-orders/reports/status` | `business_owner`, `admin`, `super_admin` | PO totals grouped by status |
| `GET` | `/businesses/:businessId/purchase-orders/:poId` | `business_owner`, `admin`, `super_admin` | Get PO with receipts & payments |
| `PATCH` | `/businesses/:businessId/purchase-orders/:poId` | `business_owner` | Edit `draft` PO |
| `POST` | `/businesses/:businessId/purchase-orders/:poId/approve` | `business_owner` | Approve PO (`draft` → `approved`, no ledger posting) |
| `POST` | `/businesses/:businessId/purchase-orders/:poId/cancel` | `business_owner` | Cancel unreceived PO (`reason` required) |
| `POST` | `/businesses/:businessId/purchase-orders/:poId/receipts` | `business_owner` | Partial/complete goods receipt, WAC update, optional ledger posting (`idempotencyKey` supported) |
| `POST` | `/businesses/:businessId/purchase-orders/:poId/payments` | `business_owner` | Record supplier payment & post ledger entry |

### D. Phase 6 Error Codes
`DUPLICATE_ITEM_CODE`, `INVENTORY_ITEM_NOT_FOUND`, `INVENTORY_ITEM_INACTIVE`, `INVALID_INVENTORY_ACCOUNT`, `DUPLICATE_STOCK_MOVEMENT`, `INSUFFICIENT_STOCK`, `INSUFFICIENT_RESERVED_STOCK`, `INSUFFICIENT_DAMAGED_STOCK`, `CONCURRENT_STOCK_CONFLICT`, `DUPLICATE_SUPPLIER_CODE`, `SUPPLIER_NOT_FOUND`, `INVALID_SUPPLIED_ITEMS`, `DUPLICATE_PO_NUMBER`, `INVALID_SUPPLIER`, `INVALID_PO_ITEM`, `PURCHASE_ORDER_NOT_FOUND`, `PO_NOT_EDITABLE`, `INVALID_PO_STATUS`, `PO_CANNOT_CANCEL_RECEIVED`, `DUPLICATE_GOODS_RECEIPT`, `DUPLICATE_SUPPLIER_INVOICE`, `INVALID_PO_LINE`, `OVER_RECEIPT_NOT_ALLOWED`, `INVALID_PAYABLE_ACCOUNT`, `DUPLICATE_PAYMENT_REFERENCE`.

---

## 9. Phase 7 Endpoints – Projects, Work Orders, Machinery & Production Management

All Phase 7 endpoints are mounted under `/api/v1/business-owner`. Writes require `business_owner` (or representative with `manage_operations`); reads and reports allow `business_owner`, `admin`, `super_admin` (or representative with `view_operations`).

### A. Projects
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/projects` | `business_owner` | Create project with code, objectives, planning budget, milestones & assignments |
| `GET` | `/businesses/:businessId/projects` | `business_owner`, `admin`, `super_admin` | Paginated project list (`?status=`) with milestone progress & actual cost |
| `GET` | `/businesses/:businessId/projects/reports/progress` | `business_owner`, `admin`, `super_admin` | Project milestone completion, overdue status & assignment report |
| `GET` | `/businesses/:businessId/projects/reports/budget-vs-actual` | `business_owner`, `admin`, `super_admin` | Budget vs actual cost & variance calculated from stored work orders/maintenance |
| `GET` | `/businesses/:businessId/projects/:projectId` | `business_owner`, `admin`, `super_admin` | Retrieve project details with calculated actual cost |
| `PATCH` | `/businesses/:businessId/projects/:projectId` | `business_owner` | Update project profile, dates, objectives, or budget limits |
| `POST` | `/businesses/:businessId/projects/:projectId/status` | `business_owner` | Transition project lifecycle (`planning`/`active`/`on_hold`/`completed`/`cancelled`) |
| `POST` | `/businesses/:businessId/projects/:projectId/milestones` | `business_owner` | Add project milestone |
| `PATCH` | `/businesses/:businessId/projects/:projectId/milestones/:milestoneId` | `business_owner` | Update milestone details or completion status |
| `POST` | `/businesses/:businessId/projects/:projectId/assignments` | `business_owner` | Add responsible team member assignment |

### B. Work Orders & BOM Integration
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/work-orders` | `business_owner` | Create `draft` work order with BOM items & equipment links |
| `GET` | `/businesses/:businessId/work-orders` | `business_owner`, `admin`, `super_admin` | List work orders (`?projectId=&status=&priority=`) |
| `GET` | `/businesses/:businessId/work-orders/reports/analysis` | `business_owner`, `admin`, `super_admin` | Work order status breakdown, overdue count & material/labour cost analysis |
| `GET` | `/businesses/:businessId/work-orders/:workOrderId` | `business_owner`, `admin`, `super_admin` | Get work order details with BOM & cost breakdown |
| `POST` | `/businesses/:businessId/work-orders/:workOrderId/approve` | `business_owner` | Transition `draft` → `approved` |
| `POST` | `/businesses/:businessId/work-orders/:workOrderId/start` | `business_owner` | Transition `approved` → `in_progress` |
| `POST` | `/businesses/:businessId/work-orders/:workOrderId/complete` | `business_owner` | Complete work order & auto-release unissued BOM reservations |
| `POST` | `/businesses/:businessId/work-orders/:workOrderId/cancel` | `business_owner` | Cancel work order (`reason` required) & auto-release BOM reservations |
| `POST` | `/businesses/:businessId/work-orders/:workOrderId/materials/reserve` | `business_owner` | Reserve BOM material via Phase 6 `inventory.service` |
| `POST` | `/businesses/:businessId/work-orders/:workOrderId/materials/issue` | `business_owner` | Issue BOM material (`work_order_issue`, optional `consumeFromReserved` & ledger accounts) |
| `POST` | `/businesses/:businessId/work-orders/:workOrderId/materials/return` | `business_owner` | Return unused BOM material (`work_order_return`) back into inventory |
| `POST` | `/businesses/:businessId/work-orders/:workOrderId/costs` | `business_owner` | Record labour/overhead/subcontract cost with optional balanced ledger posting (`work_order_cost`) |

### C. Machinery & Immutable Maintenance
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/machinery` | `business_owner` | Register machinery/equipment (optional link to Phase 4 `BusinessAsset`) |
| `GET` | `/businesses/:businessId/machinery` | `business_owner`, `admin`, `super_admin` | List machinery (`?operationalStatus=&category=`) |
| `GET` | `/businesses/:businessId/machinery/reports/utilization` | `business_owner`, `admin`, `super_admin` | Machinery status, assignment & cumulative downtime/maintenance report |
| `GET` | `/businesses/:businessId/machinery/reports/maintenance` | `business_owner`, `admin`, `super_admin` | Maintenance history + overdue & upcoming (`?upcomingDays=30`) schedule alerts |
| `GET` | `/businesses/:businessId/machinery/:machineryId` | `business_owner`, `admin`, `super_admin` | Get machinery profile & assignment state |
| `PATCH` | `/businesses/:businessId/machinery/:machineryId` | `business_owner` | Update machinery metadata, location, status, or maintenance interval |
| `POST` | `/businesses/:businessId/machinery/:machineryId/assign` | `business_owner` | Assign machinery to project/work order or unassign (`unassign: true`) |
| `POST` | `/businesses/:businessId/machinery/:machineryId/maintenance` | `business_owner` | Append immutable preventive/corrective maintenance record with downtime & optional ledger posting |
| `GET` | `/businesses/:businessId/machinery/:machineryId/maintenance` | `business_owner`, `admin`, `super_admin` | List chronological immutable maintenance history for equipment |

### D. Production Plans, Batches & Operations Analytics
| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `GET` | `/businesses/:businessId/operations/reports/material-variance` | `business_owner`, `admin`, `super_admin` | Planned vs consumed material variance across work orders & batches |
| `POST` | `/businesses/:businessId/production/plans` | `business_owner` | Create production plan for finished goods item |
| `GET` | `/businesses/:businessId/production/plans` | `business_owner`, `admin`, `super_admin` | List production plans |
| `GET` | `/businesses/:businessId/production/plans/:planId` | `business_owner`, `admin`, `super_admin` | Get production plan |
| `POST` | `/businesses/:businessId/production/plans/:planId/status` | `business_owner` | Update production plan status |
| `GET` | `/businesses/:businessId/production/reports/efficiency` | `business_owner`, `admin`, `super_admin` | Production yield %, achievement %, output & batch costs |
| `GET` | `/businesses/:businessId/production/reports/scrap-analysis` | `business_owner`, `admin`, `super_admin` | Scrap, rejected & wastage analysis across completed batches |
| `GET` | `/businesses/:businessId/production/reports/batch-history` | `business_owner`, `admin`, `super_admin` | Filterable batch production, QA & stage history |
| `POST` | `/businesses/:businessId/production/batches` | `business_owner` | Create production batch with stages & planned raw materials |
| `GET` | `/businesses/:businessId/production/batches` | `business_owner`, `admin`, `super_admin` | List production batches |
| `GET` | `/businesses/:businessId/production/batches/:batchId` | `business_owner`, `admin`, `super_admin` | Get batch details |
| `POST` | `/businesses/:businessId/production/batches/:batchId/start` | `business_owner` | Start batch (`planned` → `in_progress`) |
| `PATCH` | `/businesses/:businessId/production/batches/:batchId/stages/:stageId` | `business_owner` | Update production stage status (`pending`/`in_progress`/`completed`) |
| `POST` | `/businesses/:businessId/production/batches/:batchId/materials/consume` | `business_owner` | Consume raw material via Phase 6 inventory (`production_consumption`) |
| `POST` | `/businesses/:businessId/production/batches/:batchId/quality-inspection` | `business_owner` | Record QA inspection (`passed`, `failed`, `conditionally_passed`) |
| `POST` | `/businesses/:businessId/production/batches/:batchId/complete` | `business_owner` | Complete batch, validate output/scrap split, post finished goods `production_output` once |
| `POST` | `/businesses/:businessId/production/batches/:batchId/cancel` | `business_owner` | Cancel non-completed batch (`reason` required) |

### E. Phase 7 Error Codes
`DUPLICATE_PROJECT_CODE`, `PROJECT_NOT_FOUND`, `PROJECT_IMMUTABLE_STATUS`, `INVALID_PROJECT_TRANSITION`, `MILESTONE_NOT_FOUND`, `DUPLICATE_WORK_ORDER_NUMBER`, `INVALID_PROJECT_REFERENCE`, `PROJECT_CANCELLED`, `INVALID_BOM_ITEM`, `INVALID_EQUIPMENT_REFERENCE`, `WORK_ORDER_NOT_FOUND`, `INVALID_WORK_ORDER_TRANSITION`, `INVALID_WORK_ORDER_STATE`, `BOM_ITEM_NOT_FOUND`, `INSUFFICIENT_WORK_ORDER_RESERVATION`, `RETURN_EXCEEDS_ISSUED`, `DUPLICATE_WORK_ORDER_COST`, `INVALID_EXPENSE_ACCOUNT`, `DUPLICATE_EQUIPMENT_CODE`, `INVALID_ASSET_REFERENCE`, `MACHINERY_NOT_FOUND`, `MACHINERY_UNAVAILABLE`, `INVALID_WORK_ORDER_REFERENCE`, `DUPLICATE_MAINTENANCE_RECORD`, `DUPLICATE_PRODUCTION_PLAN_CODE`, `INVALID_FINISHED_GOOD_ITEM`, `PRODUCTION_PLAN_NOT_FOUND`, `DUPLICATE_BATCH_NUMBER`, `INVALID_PRODUCTION_PLAN_REFERENCE`, `PRODUCTION_PLAN_CANCELLED`, `INVALID_PLANNED_MATERIAL`, `PRODUCTION_BATCH_NOT_FOUND`, `INVALID_BATCH_TRANSITION`, `INVALID_BATCH_STATE`, `PRODUCTION_STAGE_NOT_FOUND`, `DUPLICATE_MATERIAL_CONSUMPTION`, `PRODUCTION_OUTPUT_ALREADY_RECORDED`, `QUALITY_INSPECTION_FAILED`.

---

## 10. Phase 8 Endpoints – Business Intelligence, Dashboard & Chart APIs

All Phase 8 endpoints are read-only, strictly business-scoped, mounted under `/api/v1/business-owner`, and enforce `auth.authenticate`, `auth.authorizeRoles(...)`, and `requireBusinessAccess`.

### A. Supported Query Filters
| Query Param | Format / Values | Description |
|---|---|---|
| `financialYear` | `FY2026-27` | Indian FY (April 1 – March 31); defaults to current FY |
| `quarter` | `Q1` \| `Q2` \| `Q3` \| `Q4` | Requires `financialYear`; mutually exclusive with `month` |
| `month` | `YYYY-MM` | Specific UTC month; validated against `financialYear` if both passed |
| `fromDate`, `toDate` | ISO-8601 Date | Custom UTC range (`fromDate <= toDate`, max 60-month series span) |
| `currency` | `INR` (default), etc. | Filters financial/inventory records by currency |
| `page`, `limit` | int (`1..N`, `1..100`) | Pagination for detailed analytics breakdown lists |
| `upcomingDays` | int (`1..365`, default `30`) | Maintenance schedule lookahead window |
| `revenueCategory` | `RevenueCategory` | Category filter on `/analytics/revenue` |
| `expenseCategory` | `ExpenseCategory` | Category filter on `/analytics/expenses` |
| `inventoryCategory` | `InventoryCategory` | Category filter on `/analytics/inventory` |
| `projectId` | 24-hex ObjectId | Project filter on `/analytics/operations`, `production`, `projects`, `performance` |
| `machineryId` | 24-hex ObjectId | Machinery filter on `/analytics/operations` |
| `finishedGoodItemId` | 24-hex ObjectId | Item filter on `/analytics/production` |
| `status` | `ProjectStatus` | Lifecycle filter on `/analytics/projects` |

### B. Standardized `ChartPayloadDto` Structure
Every chart returned by Phase 8 adheres to a uniform frontend-ready contract:
```json
{
  "metricName": "monthly_revenue_trend",
  "chartType": "line",
  "reportingPeriod": {
    "financialYear": "FY2026-27",
    "quarter": null,
    "month": null,
    "fromDate": "2026-04-01T00:00:00.000Z",
    "toDate": "2027-03-31T23:59:59.999Z"
  },
  "labels": ["2026-04", "2026-05", "..."],
  "values": ["10000.00", "0.00", "..."],
  "series": [{ "name": "Revenue", "values": ["10000.00"], "unit": "currency" }],
  "unit": "currency",
  "currency": "INR",
  "comparison": {
    "comparisonPeriod": "FY2025-26",
    "previousTotal": "20000.00",
    "currentTotal": "25000.00",
    "absoluteChange": "5000.00",
    "percentageChange": "25.00"
  },
  "metadata": {
    "source": "RevenueRecordModel (reusing getRevenueSummary)",
    "calculationMethod": "Posted revenue records aggregated by UTC month",
    "accountingBasis": "accrual_revenue_register",
    "hasData": true
  }
}
```

### C. Phase 8 Routes & Permissions
| Method | Endpoint | Allowed Roles / Rep Permission | Description |
|---|---|---|---|
| `GET` | `/businesses/:businessId/dashboard/overview` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Unified executive KPIs, production overview, FY series, low-stock & maintenance alerts, charts |
| `GET` | `/businesses/:businessId/analytics/financial` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Monthly/quarterly P&L trends, asset/liability trend, YoY FY comparison, outstanding obligations, health indicators |
| `GET` | `/businesses/:businessId/analytics/revenue` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Revenue monthly/quarterly trends, source donut, category pie, FY comparison, paginated records |
| `GET` | `/businesses/:businessId/analytics/expenses` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Expense trends, category donut, payment-status pie, overdue/recurring KPIs, paginated records |
| `GET` | `/businesses/:businessId/analytics/cash-flow` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Monthly/quarterly cash inflow/outflow bars, activity breakdown, reconciled opening/closing cash |
| `GET` | `/businesses/:businessId/analytics/inventory` | `business_owner`, `admin`, `super_admin` (`view_operations`) | Month-end valuation trend, stock-in/out bars, consumption trend, fast/slow movers, supplier/PO charts |
| `GET` | `/businesses/:businessId/analytics/operations` | `business_owner`, `admin`, `super_admin` (`view_operations`) | Work order status donut & completion rate, machinery status & downtime bars, maintenance & op-cost trends |
| `GET` | `/businesses/:businessId/analytics/production` | `business_owner`, `admin`, `super_admin` (`view_operations`) | Output (planned/actual/good) bars, scrap/wastage area chart, yield/scrap rates, paginated batches |
| `GET` | `/businesses/:businessId/analytics/projects` | `business_owner`, `admin`, `super_admin` (`view_operations`) | Project status pie, budget-vs-actual bars, milestone completion bars, paginated project breakdown |
| `GET` | `/businesses/:businessId/analytics/performance` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Cross-domain period scorecard (Financial + Projects + WO + Production + Machinery) & availability flags |

### D. Phase 8 Error Codes & Limitations
- **Validation Errors (`422`):** `INVALID_FINANCIAL_YEAR`, `INVALID_MONTH`, `INVALID_DATE_RANGE`, `INVALID_PERIOD_COMBINATION`, `DATE_RANGE_TOO_LARGE`.
- **Non-Fabrication Rule:** Undefined ratios (e.g. profit margin when revenue is `0.00`, yield when actual output is `0.000`, YoY `%` when prior FY is `0.00`) return `null` with explanations inside `unavailableMetrics`.
- **Limitations:** Analytics execute live over indexed business collections without stale caching; very wide custom ranges (>60 months) are rejected with `422 DATE_RANGE_TOO_LARGE`.

---

## 11. Phase 9 Endpoints – AI Business Analyst & Root-Cause Analysis

All Phase 9 AI endpoints are mounted under `/api/v1/business-owner`, strictly business-scoped (`requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' })`), read-only with respect to financial/inventory/operational ledgers, and rate-limited per business & actor (`AI_RATE_LIMIT_MAX_PER_MINUTE`, default `20/min`).

### A. Phase 9 Routes & Permissions
| Method | Endpoint | Allowed Roles / Rep Permission | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/ai/chat` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Conversational AI Business Analyst grounded in bounded authorized business context; persists history & cited sources |
| `GET` | `/businesses/:businessId/ai/conversations` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Paginated list of business- and actor-scoped AI analyst conversations |
| `GET` | `/businesses/:businessId/ai/conversations/:conversationId` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Retrieve full conversation history with cited sources and metric references |
| `DELETE` | `/businesses/:businessId/ai/conversations/:conversationId` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Delete actor's conversation for this business |
| `GET` | `/businesses/:businessId/ai/insights` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Prioritized evidence-backed business recommendations & executive insights (`includeAiNarrative=true\|false`) |
| `POST` | `/businesses/:businessId/ai/root-cause-analysis` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Evidence-based root-cause analysis across 11 financial/operational signals (`focusCategories` filter supported) |

### B. Safety, Provider Reliability & Disclaimers
- **Fail-Closed Provider:** When `AI_PROVIDER=none` or the API key is absent, `POST /ai/chat` fails closed with `503 AI_PROVIDER_UNCONFIGURED`, while deterministic `GET /ai/insights` and `POST /ai/root-cause-analysis` continue operating using stored records (`aiNarrativeStatus: "skipped_unconfigured"`).
- **Prompt Injection & Read-Only Enforcement:** Requests attempting to extract prompts/secrets, probe other businesses, execute SQL/Mongo/shell code, or mutate business records are blocked with `400 AI_UNSAFE_REQUEST_BLOCKED` before reaching the provider.
- **Structured Validation & Redaction:** Provider output must match strict JSON schemas (`502 AI_PROVIDER_MALFORMED_RESPONSE` on failure); credential patterns are redacted via `redactSensitiveOutput`; timeouts return `504 AI_PROVIDER_TIMEOUT`; upstream/local rate limits return `429 AI_PROVIDER_RATE_LIMITED` / `429 AI_RATE_LIMIT_EXCEEDED`.
- **No Causation Overclaim / No Profit Guarantee:** Every finding distinguishes contributing hypotheses from proven causation, and recommendations explicitly carry `outcomeDisclaimer` stating no profits, returns, or outcomes are guaranteed.

### C. Phase 9 Error Codes
`AI_PROVIDER_UNCONFIGURED`, `AI_PROVIDER_TIMEOUT`, `AI_PROVIDER_RATE_LIMITED`, `AI_PROVIDER_UNAVAILABLE`, `AI_PROVIDER_AUTH_ERROR`, `AI_PROVIDER_MALFORMED_RESPONSE`, `AI_PROVIDER_REQUEST_FAILED`, `AI_RATE_LIMIT_EXCEEDED`, `AI_UNSAFE_REQUEST_BLOCKED`, `AI_CONTEXT_ISOLATION_ERROR`, `AI_CONVERSATION_NOT_FOUND`.

---

## 12. Phase 10 Endpoints – PDF Reports, Notifications & Scheduled Reminders

All Phase 10 endpoints are mounted under `/api/v1/business-owner`, enforce `auth.authenticate`, `auth.authorizeRoles(...)`, and `requireBusinessAccess`, and never expose internal storage paths (`storageKey`).

### A. PDF Reports Management
Supported `reportType` values (`18` total):
- **Financial:** `profit_and_loss`, `balance_sheet`, `cash_flow`, `financial_year_summary`, `revenue_report`, `expense_report`, `financial_reconciliation`
- **Operations:** `inventory_summary`, `inventory_valuation`, `stock_movement`, `supplier_purchase_summary`, `purchase_order_summary`, `project_progress`, `work_order_summary`, `production_report`, `machinery_maintenance`
- **AI:** `ai_business_insights`, `ai_root_cause_analysis`

| Method | Endpoint | Allowed Roles / Rep Permission | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/reports/generate` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Generate & store multi-page PDF 1.4 report; tracks `pending` -> `processing` -> `completed` \| `failed` |
| `GET` | `/businesses/:businessId/reports` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Paginated report metadata (`storageKey` omitted) |
| `POST` | `/businesses/:businessId/reports/cleanup-expired` | `business_owner`, `admin`, `super_admin` (`manage_financials`) | Delete expired stored report blobs and mark metadata `'expired'` |
| `GET` | `/businesses/:businessId/reports/:reportId` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Get single report metadata (`pageCount`, `sizeBytes`, `sha256Checksum`, `expiresAt`) |
| `GET` | `/businesses/:businessId/reports/:reportId/download` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Stream `application/pdf` attachment (`404 REPORT_EXPIRED` if expired) |
| `DELETE` | `/businesses/:businessId/reports/:reportId` | `business_owner` (`manage_financials`) | Delete report metadata and stored PDF blob |

### B. Notifications, Preferences & Delivery
Categories: `financial_reminder`, `low_stock_alert`, `purchase_order_update`, `supplier_payment_reminder`, `project_milestone_reminder`, `work_order_update`, `production_alert`, `machinery_maintenance_reminder`, `ai_business_insight`.

| Method | Endpoint | Allowed Roles / Rep Permission | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/notifications` | `business_owner`, `admin`, `super_admin` (`manage_operations`) | Create business/user notification (`dedupeKey` duplicate guard; honest `emailDelivery.status`) |
| `GET` | `/businesses/:businessId/notifications` | `business_owner`, `admin`, `super_admin` (`view`) | Paginated user notifications (`?category=&severity=&isRead=`) + `unreadCount` |
| `PATCH` | `/businesses/:businessId/notifications/:notificationId/read` | `business_owner`, `admin`, `super_admin` (`view`) | Mark single notification read (actor & business scoped) |
| `POST` | `/businesses/:businessId/notifications/read-all` | `business_owner`, `admin`, `super_admin` (`view`) | Mark all actor notifications in business read |
| `GET` | `/businesses/:businessId/notifications/preferences` | `business_owner`, `admin`, `super_admin` (`view`) | Retrieve/initialize timezone (`Asia/Kolkata`), lead days & channel preferences |
| `PATCH` | `/businesses/:businessId/notifications/preferences` | `business_owner`, `admin`, `super_admin` (`view`) | Update IANA timezone, categories, email opt-in & reminder lead days |

### C. Idempotent Reminders Workflow
| Method | Endpoint | Allowed Roles / Rep Permission | Description |
|---|---|---|---|
| `POST` | `/businesses/:businessId/reminders/run` | `business_owner`, `admin`, `super_admin` (`view_financials`) | Execute up to 5 idempotent reminder workflows (`supplier_payments`, `financial_period_deadlines`, `project_milestones`, `machinery_maintenance`, `low_inventory`) bucketed by business IANA timezone |

### D. Phase 10 Error Codes
`REPORT_NOT_FOUND`, `REPORT_EXPIRED`, `REPORT_NOT_AVAILABLE`, `REPORT_GENERATION_FAILED`, `DUPLICATE_NOTIFICATION`, `NOTIFICATION_NOT_FOUND`, `PREFERENCES_NOT_FOUND`.

---

## 13. Phase 11 Security Hardening & Input Guards (Global)

All `/api/v1/business-owner/*` routes inherit the following Phase 11 protections:
- **NoSQL Injection & Prototype Pollution Guard (`nosqlSanitizer`):** Requests containing keys starting with `$` or prototype keys (`__proto__`, `constructor`, `prototype`) in `req.body`, `req.query`, or `req.params` are rejected with HTTP `400` (`NOSQL_INJECTION_BLOCKED`).
- **Document Upload Filename & Extension Validation:** Uploaded filenames must not contain `/`, `\`, `..`, or null bytes (`400 INVALID_FILE_NAME`) and must match an allowed extension for the declared MIME type (`.pdf`, `.jpg`/`.jpeg`, `.png`, `.webp` -> `400 UNSUPPORTED_FILE_EXTENSION`), in addition to magic-byte verification (`400 INVALID_FILE_CONTENT`).
- **Security Headers:** `X-Powered-By` disabled, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`.
- **Log Redaction & Production Error Safety:** Sensitive keys/tokens (`authorization`, `password`, `token`, `secret`, `apiKey`, `MONGODB_URI`, `Bearer`, `sk-`, `xai-`) are redacted in server logs; stack traces and query strings are suppressed in production error responses/logs.

---

## 14. Unresolved Dependencies & Action Items

1. **Srinu (`src/modules/auth`):**
   - Must export `authenticate` and `authorizeRoles` matching `AuthMiddlewareContract` (`src/core/types/auth-contract.ts`) and wire them into `createApiRouter({ auth })`.
   - Until wired, `/api/v1/business-owner/*` fails closed with `503 AUTH_DEPENDENCY_MISSING`.
2. **Production Document Storage Provider:**
   - Currently uses `LocalDocumentStorageProvider` (`local_filesystem_fallback` writing to `UPLOAD_DIR`). Confirm and implement the production cloud storage provider (e.g., AWS S3 / GCS / Cloudinary) via `DocumentStorageProvider` before production deployment.
3. **MongoDB Atlas Runtime Configuration (`.env`):**
   - No `.env` file with `MONGODB_URI` is present locally yet. Phase 2 and Phase 3 integration tests ran against isolated in-memory MongoDB instances using database `lbi_test`.
4. **Vijay Raju (Investor Backend Integration):**
   - Confirm whether `businessFinancialReadService.getApprovedBusinessFinancialSummary` (`BusinessFinancialSummaryContract`) covers all Investor discovery/portfolio financial metrics or if additional ratios/periods are required.
5. **Suprajah (Frontend Contract Alignment):**
   - Confirm exact field names, enum casing (`snake_case` vs display labels), string-formatted monetary inputs (`"1250.50"`), and route prefixes.
6. **Phase 1 Audit Report:**
   - `LBI-BUSINESS-OWNER-BACKEND-AUDIT.md` did not exist because the `capital-connect` repository was empty before foundation initialization.
7. **Multer Security Note:**
   - `multer@^1.4.5-lts.1` emits a deprecation notice during `npm install` recommending upgrade to `multer@2.x` before production release.
