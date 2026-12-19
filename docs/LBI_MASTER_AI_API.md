# LBI Master AI API Specification (Phase 2)

**Base Prefix:** `/api/v1/ai` (mounted in `src/routes/index.ts`)  
**Router Implementation:** `src/modules/master-ai/routes/master-ai.routes.ts`  
**Authentication:** Mandatory JWT Bearer token via `createAuthenticateMiddleware` (reused from `src/modules/auth/auth.middleware.ts`).  
**Rate Limiting:** Per-user sliding window (`express-rate-limit` with IPv6-safe `ipKeyGenerator` fallback; `AI_RATE_LIMIT_MAX_PER_MINUTE`, default `20/min`).

---

## 1. Endpoints Implemented

| Method | Endpoint | Purpose | Authorization |
| --- | --- | --- | --- |
| `POST` | `/api/v1/ai/master/chat` | Execute end-to-end Master AI workflow (context, intent, plan, agents, aggregation, tracking) | Authenticated + role/permission checks per intent & step + resource ownership |
| `GET` | `/api/v1/ai/master/capabilities` | Discover role-permitted capabilities, eligible agents, and non-secret provider availability | Authenticated (filtered strictly to `req.auth.role` & `req.auth.permissions`) |
| `GET` | `/api/v1/ai/master/agents` | List registered specialized agents with versions and live availability | Admins see all 5 agents; non-admins see only role-authorized agents |
| `POST` | `/api/v1/ai/master/plan` | Classify intent, validate server context, and return execution DAG without running agents | Authenticated + server ownership verification |
| `GET` | `/api/v1/ai/master/executions/:id` | Retrieve persisted execution trace by Mongo `_id` or `requestId` | Execution owner (`record.userId === req.auth.userId`) OR `ADMIN_AUDIT_READ` |

---

## 2. Example Request & Verified Response (`POST /api/v1/ai/master/chat`)

### Request
```http
POST /api/v1/ai/master/chat
Authorization: Bearer <BUSINESS_OWNER_JWT>
Content-Type: application/json

{
  "query": "Analyze Deccan Industrial Engineering for the past 12 months."
}
```

### Structured Response (`200 OK`)
```json
{
  "success": true,
  "message": "Master AI request processed",
  "data": {
    "requestId": "req_...",
    "executionId": "67...",
    "conversationId": "conv_...",
    "intent": "BUSINESS_ANALYSIS",
    "secondaryIntents": [],
    "agentNames": ["Business Intelligence Agent"],
    "status": "SUCCESS",
    "generatedAt": "2026-12-19T11:04:55.000Z",
    "analysisPeriod": {
      "label": "Past 12 months (2026-01-01 to 2026-12-19)",
      "financialYear": "FY2026-27",
      "monthsWindow": 12
    },
    "summary": "Deccan Industrial Engineering Pvt Ltd (...): Revenue ₹770000.00, Expenses ₹860000.00, Net Profit ₹-90000.00. ...",
    "answer": "[SYNTHETIC DEMO DATA: ...] ...",
    "metrics": [
      { "key": "total_revenue", "label": "Total Revenue", "value": "770000.00", "minorUnits": 77000000, "currency": "INR" },
      { "key": "total_expenses", "label": "Total Expenses", "value": "860000.00", "minorUnits": 86000000, "currency": "INR" },
      { "key": "net_profit", "label": "Net Profit", "value": "-90000.00", "minorUnits": -9000000, "currency": "INR" }
    ],
    "findings": [
      { "category": "project_overrun", "title": "Project Port Crane Hydraulic Cylinder Line (PRJ-HYD-01) is over budget", "severity": "critical" },
      { "category": "material_price_escalation", "title": "Material cost increase detected: MS Steel Plate 10mm", "severity": "critical" }
    ],
    "risks": [
      { "category": "profitability", "title": "Operating loss detected", "level": "HIGH" },
      { "category": "project_cost_overrun", "title": "Budget overrun on Port Crane Hydraulic Cylinder Line", "level": "HIGH" },
      { "category": "procurement_inflation", "title": "Rising procurement cost for MS Steel Plate 10mm", "level": "HIGH" }
    ],
    "evidence": [
      { "sourceCollection": "revenue_records,expense_records,ledger_transactions", "serviceName": "getExecutiveDashboardOverview + getFinancialAnalytics", "syntheticData": true }
    ],
    "sourceRecordIds": ["..."],
    "confidence": {
      "intentScore": 0.88,
      "calibrated": false,
      "method": "DETERMINISTIC",
      "note": "Heuristic rule confidence score (not statistically calibrated)."
    },
    "dataQuality": {
      "level": "SYNTHETIC_DEMO",
      "syntheticData": true,
      "dataEnvironment": "lbi_test"
    },
    "provider": "deterministic_fallback",
    "model": null,
    "limitations": ["SYNTHETIC DEMO DATA: ..."],
    "executionTimeMs": 185
  }
}
```

---

## 3. Error & Status Codes

| HTTP Status | Error / MasterAI Status | Trigger |
| --- | --- | --- |
| `400` | `MASTER_AI_VALIDATION_ERROR` / `INVALID_EXECUTION_ID` | Invalid payload, bad ObjectId, invalid FY/month |
| `401` | `AUTH_MISSING_TOKEN` / `AUTH_SESSION_EXPIRED` | Missing, expired, or revoked bearer JWT |
| `403` | `FORBIDDEN_BUSINESS_OWNERSHIP` | Business owner supplies another owner's `businessId` |
| `403` | `FORBIDDEN_INVESTOR_BUSINESS_ACCESS` | Investor requests non-approved or non-discoverable business |
| `403` | `FORBIDDEN_EXECUTION_ACCESS` | Non-owner/non-audit user requests another user's execution record |
| `403` | `status: "UNAUTHORIZED"` | Role attempts unauthorized intent (e.g., `CUSTOMER` requesting `ADMIN_ANALYTICS`) |
| `404` | `EXECUTION_NOT_FOUND` | Unknown execution ID |
| `429` | `MASTER_AI_RATE_LIMITED` | Sliding-window rate limit exceeded |
| `200` | `CLARIFICATION_REQUIRED`, `INSUFFICIENT_DATA`, `AGENT_UNAVAILABLE`, `UNSUPPORTED`, `PARTIAL_SUCCESS`, `SUCCESS` | Structured Master AI workflow outcomes |
