# LBI Frontend–Business Owner API Mapping

**Status:** Backend capability mapping prepared; frontend source unavailable, so no client services or screens could be inspected or wired.  
**Backend branch:** `lasya-backend`  
**API prefix:** `/api/v1` by default (`API_PREFIX` is configurable); Business Owner module base path is `/business-owner`.

## Frontend Source Inspection

The sibling repository at `C:\Users\Ammu\Downloads\lbi\LBI` is checked out on `frontend-uiux` at commit `2217403` (`Initial commit`). Its local and remote-tracking `frontend-uiux`, `main`, and `backend-node.js` trees contain only `.gitattributes`. No React/Vue source, `src` directory, JSX/TSX files, frontend `package.json`, Vite configuration, API service, auth flow, or screen/component implementation is present. The working tree is clean.

The exact missing dependency is Suprajah's populated frontend source branch/repository (including its API client, authentication/session integration, routes, and Business Owner screens). Until that source is supplied, the table below maps the 17 requested feature areas to verified backend routes, not to observed frontend component names. No frontend code has been modified.

## Screen-to-API Capability Map

All paths below are relative to `/api/v1/business-owner`. `:businessId` is the persisted business identifier returned by the backend.
Within each row, a shortened path such as `/assets/:assetId` means `/businesses/:businessId/assets/:assetId`.

| # | Requested screen/workflow | Verified backend API mapping | Integration notes |
|---:|---|---|---|
| 1 | Business registration | `POST /businesses`; `GET /businesses`; `GET /businesses/:businessId`; `PATCH /businesses/:businessId`; `GET /businesses/:businessId/completion`; `POST /businesses/:businessId/verification/submit` | Registration creates a draft (`201`). Lists are paginated and can filter by verification status/category. Verification submission requires completion of required owner/business fields and documents. |
| 2 | Business profile | `GET /profile`; `PUT /profile`; `GET /businesses/:businessId`; `PATCH /businesses/:businessId`; `GET /businesses/:businessId/completion`; `POST /profile/representatives`; `PATCH /profile/representatives/:representativeId`; `DELETE /profile/representatives/:representativeId` | Business profile and owner profile are separate resources. Representative permissions are persisted by the backend; the frontend must not treat a client-side role as proof of business ownership. |
| 3 | Document uploads and verification | `POST /businesses/:businessId/documents`; `GET /businesses/:businessId/documents`; `GET /businesses/:businessId/documents/:documentId`; `GET /businesses/:businessId/documents/:documentId/download`; `DELETE /businesses/:businessId/documents/:documentId`; `GET /businesses/:businessId/verification`; `POST /businesses/:businessId/verification/submit` | Upload `multipart/form-data` with file field `file`, `documentType`, `title`, optional `description`; supported MIME types PDF/JPEG/PNG/WebP; default max 5 MB. Admin-only review routes are not owner UI operations. Document download is a binary attachment, not the JSON envelope. |
| 4 | Financial dashboard | `GET /businesses/:businessId/financials/dashboard`; `GET /businesses/:businessId/dashboard/overview`; `GET /businesses/:businessId/financials/summary`; `GET /businesses/:businessId/financials/overview` | Financial dashboard is FY-aware (Indian April–March financial year); executive dashboard includes availability flags and chart payloads. Treat unavailable values as unavailable, not zero. |
| 5 | Revenue and expenses | Revenue: `POST/GET /businesses/:businessId/revenues`; `GET /businesses/:businessId/revenues/:revenueId`; `GET /businesses/:businessId/revenues/summary`. Expenses: `POST/GET /businesses/:businessId/expenses`; `GET /businesses/:businessId/expenses/:expenseId`; `GET /businesses/:businessId/expenses/summary`; `POST /businesses/:businessId/expenses/:expenseId/pay`. Ledger-backed entry options: `POST /businesses/:businessId/ledger/revenue` and `/ledger/expenses`; transaction reads and posting use `/ledger/transactions` routes. | Amounts must be canonical decimal strings (for example `"12500.50"`), never JSON floating-point values. Ledger-posted records are immutable; use documented reversal/adjustment workflows rather than editing posted data. |
| 6 | Assets and liabilities | Assets: `POST/GET /businesses/:businessId/assets`; `GET /assets/:assetId`; `GET /assets/summary`; `POST /assets/:assetId/depreciate`; `POST /assets/:assetId/dispose`. Liabilities: `POST/GET /businesses/:businessId/liabilities`; `GET /liabilities/:liabilityId`; `GET /liabilities/summary`; `POST /liabilities/:liabilityId/repayments`. | Write operations create corresponding accounting entries where specified. Use decimal-string amounts and read returned balances/history instead of calculating authoritative totals in the browser. |
| 7 | Financial statements | `GET /businesses/:businessId/financials/trial-balance`; `/financials/summary`; `/financials/overview`; `/financials/statements/profit-and-loss`; `/financials/statements/balance-sheet`; `/financials/statements/cash-flow`; `/financials/reconciliation`; `/financial-periods`; `/financial-periods/:financialYear`; period close/reopen/adjustment routes. | Query dates are ISO-8601; FY uses `FYyyyy-yy`, with optional quarter/as-of-date filters depending on statement. Currency must be a supported code. Period-closing writes require explicit request bodies and should be confirmed by the user. |
| 8 | Inventory management | `POST/GET /businesses/:businessId/inventory/items`; `GET/PATCH /inventory/items/:itemId`; `POST /inventory/items/:itemId/movements`; `GET /inventory/movements`; `GET /inventory/reports/stock-summary`; `/inventory/reports/low-stock`; `/inventory/reports/valuation` | Use API-returned quantity/valuation and movement history; stock mutation routes enforce availability and conflict rules. Filter support includes item type/category/status/low-stock and movement filters. |
| 9 | Supplier management | `POST/GET /businesses/:businessId/suppliers`; `GET/PATCH /suppliers/:supplierId`; `GET /suppliers/reports/purchase-summary` | Supplier lists support status/category filters; detail includes PO/payable summaries. |
| 10 | Purchase orders and goods receipts | `POST/GET /businesses/:businessId/purchase-orders`; `GET /purchase-orders/:poId`; `PATCH /purchase-orders/:poId`; `POST /purchase-orders/:poId/approve`; `/cancel`; `/receipts`; `/payments`; `GET /purchase-orders/reports/status` | Draft/approval/receipt state transitions are enforced server-side. Receipt writes support an idempotency key and update inventory valuation; do not retry mutations without the same idempotency key. |
| 11 | Projects and work orders | Projects: `POST/GET /businesses/:businessId/projects`; `GET/PATCH /projects/:projectId`; status/milestone/assignment routes; progress and budget-vs-actual reports. Work orders: `POST/GET /businesses/:businessId/work-orders`; `GET /work-orders/:workOrderId`; approve/start/complete/cancel; materials reserve/issue/return; costs; analysis report. | Project and work-order state transitions and BOM reservations are server-owned. Use response state after each transition. |
| 12 | Machinery and maintenance | `POST/GET /businesses/:businessId/machinery`; `GET/PATCH /machinery/:machineryId`; assign and maintenance `POST` routes; `GET /machinery/:machineryId/maintenance`; utilization and maintenance reports. | Maintenance history is append-only. Upcoming maintenance queries use `upcomingDays` (default 30; allowed range 1–365). |
| 13 | Production management | `POST/GET /businesses/:businessId/production/plans`; `GET /production/plans/:planId`; plan status route; `POST/GET /production/batches`; `GET /production/batches/:batchId`; batch start/stage/material-consumption/quality-inspection/complete/cancel routes; efficiency, scrap-analysis, and batch-history reports. | Completion and quality transitions are validated by the backend; finished-good output is recorded once. |
| 14 | Business analytics and charts | `GET /businesses/:businessId/analytics/financial`; `/analytics/revenue`; `/analytics/expenses`; `/analytics/cash-flow`; `/analytics/inventory`; `/analytics/operations`; `/analytics/production`; `/analytics/projects`; `/analytics/performance`; plus `/dashboard/overview` | Responses use `ChartPayloadDto` (`labels`, decimal-string `values`/series, units, reporting period, metadata). Date/FY/quarter combinations are validated; undefined ratios are `null` with explanation, not fabricated zeroes. |
| 15 | AI Business Analyst | `POST /businesses/:businessId/ai/chat`; `GET /ai/conversations`; `GET /ai/conversations/:conversationId`; `DELETE /ai/conversations/:conversationId`; `GET /ai/insights`; `POST /ai/root-cause-analysis` | Chat and root-cause requests are rate-limited and validated. Chat can return `503 AI_PROVIDER_UNCONFIGURED`; deterministic insights/root-cause analysis may still return stored-data results with `aiNarrativeStatus` indicating the unavailable provider. |
| 16 | PDF reports | `POST /businesses/:businessId/reports/generate`; `GET /reports`; `GET /reports/:reportId`; `GET /reports/:reportId/download`; `DELETE /reports/:reportId`; `POST /reports/cleanup-expired` | Generate first, then poll metadata/status and download only when completed. Download is an authenticated `application/pdf` attachment; do not expect the JSON envelope or expose storage keys. Reports may expire. |
| 17 | Notifications and preferences | `POST/GET /businesses/:businessId/notifications`; `PATCH /notifications/:notificationId/read`; `POST /notifications/read-all`; `GET/PATCH /notifications/preferences`; `POST /reminders/run` | Notifications are actor/business scoped; list returns `unreadCount` and paginated items. Preferences use an IANA timezone (default `Asia/Kolkata`). Email-delivery status is explicit and must not be presented as successful when unconfigured. |

## Shared Client Contract

### Authentication and ownership

- Every Business Owner route is behind router-wide `auth.authenticate`; route role checks and persisted business ownership/representative permissions follow.
- The default application currently uses a fail-closed auth contract and returns `503 AUTH_DEPENDENCY_MISSING`. Srinu's actual auth module/JWT integration is unavailable. Test-only `x-test-user-*` headers are not production authentication and must never be sent by the frontend.
- Do not assume a stored/client-supplied business ID grants access. The backend checks persisted owner or representative membership and route-specific permission.
- Missing/invalid credentials should be handled as `401`, role/ownership denial as `403`, unavailable auth dependency as `503`; avoid caching protected data across account changes.
- The backend CORS policy accepts browser origins listed in `CORS_ORIGINS` and enables credentials. Add the actual frontend origin to deployment configuration; do not broaden origins as a workaround for auth or integration failures.

### JSON, status, and validation

- JSON success uses `{ success: true, message, data, meta?, requestId? }`; list pagination uses `meta.pagination`.
- JSON errors use `{ success: false, error: { code, message, details? }, requestId? }`.
- Resource creation handlers inspected return `201`; ordinary reads/updates generally return `200`. Document/report downloads are raw binary responses with `200`.
- Zod request validation maps to `422 VALIDATION_ERROR`; invalid IDs/malformed JSON map to `400`; duplicate resources/conflicts commonly map to `409`. Render field-level `details` without discarding the request ID.
- Paginated endpoints generally default to `page=1`, `limit=20`, max `100`; report and AI conversation histories have narrower endpoint-specific maximums (`50`). Follow each endpoint's validator rather than assuming a universal cap.
- Empty paginated lists return `data: []`, `total: 0`; `totalPages` is at least `1`, so use `data.length`/`total` for empty UI state.

### Dates, currency, and money

- Send timestamps and custom date ranges in ISO-8601 form; the backend analytics filters interpret ranges in UTC.
- Financial year labels use Indian FY format such as `FY2026-27`; quarters are `Q1`–`Q4`.
- Supported currency codes are `INR`, `USD`, `EUR`, `GBP`, and `AED`; `INR` is the documented default where applicable.
- Send monetary values as decimal strings; preserve server precision and use `null` plus the API explanation for unavailable ratios.

### Files and binary responses

- Upload using `FormData` with `file`, `documentType`, `title`, and optional `description`; do not manually set a multipart boundary header. The backend enforces MIME/signature/extension and size limits.
- Authenticated downloads require the bearer token and should use a binary/blob response path. Respect `Content-Disposition`, content type, size/checksum metadata, expired-report errors, and object URLs cleanup.

## Validation Status and Remaining Work

- Backend route/contract mapping covers all 17 requested feature groups.
- Re-ran the existing backend Phase 12 Supertest E2E suite on `lbi_test`: 1 file / 7 tests passed, exit code `0`. It covers backend workflow groups; this is not browser-based frontend validation.
- No frontend API service, screen, auth/session flow, client build, or frontend test could be validated because the inspected frontend branch trees contain no source files.
- The 12 requested end-to-end flows cannot be executed from UI to API without that frontend dependency and a real auth module. Backend workflow coverage does not substitute for browser E2E coverage.
- Backend contract review found the shared envelope, validation handling, resource-creation statuses, file behavior, financial formats, and role/ownership gates consistent with their documented contract. Endpoint-specific pagination ceilings are called out above; no verified behavior defect justified changing backend business logic in this preparation task.
- The supplied Task 4 prompt ends after the heading “STEP 6 — Security & Data Integrity”; any requirements after that heading were not included.

## Suprajah Handoff Checklist

- [ ] Provide the populated frontend source branch/repository and identify Business Owner routes/components.
- [ ] Confirm the frontend's API base URL configuration and token/session contract after Srinu supplies the real auth module.
- [ ] Bind each actual UI screen to the row above and agree on display formatting for enums, decimals, `null` metrics, and empty results.
- [ ] Implement loading, empty, retry, `401`/`403`/`422`/`429`/`503`, and request-cancellation states in the existing frontend architecture.
- [ ] Add browser E2E coverage for the 12 requested workflows once the UI and valid test authentication are available.
