# LBI Phase 5 — Compliance, Document Access & Audit Governance Report

## 1. Document Review & Audited Authorized Access

- Endpoints:
  - `GET /api/v1/admin/documents` — Lists business registration/GST/PAN/Udyam/CIN/financial documents, investor KYC storage references, and active platform agreement versions.
  - `POST /api/v1/admin/documents/business/:documentId/review` — Transitions document status (`UNDER_REVIEW`, `APPROVED`, `REJECTED`), records reviewer identity/comment/timestamp, and writes both `DocumentReviewAuditModel` (`REVIEWED`) and `AdminActionLogModel`.
  - `GET /api/v1/admin/documents/business/:documentId/download` — Verifies `ADMIN_DOCUMENT_REVIEW` permission and records an immutable `DocumentReviewAuditModel` (`DOWNLOADED`) entry before returning authorized storage metadata.
- Private business and investor documents are never served publicly without authentication and backend authorization.

## 2. Compliance Workspace

- Model: `ComplianceCaseModel` (`compliance_cases`) supporting case types (`SUSPICIOUS_ACTIVITY`, `POLICY_VIOLATION`, `INVESTOR_COMPLIANCE_FLAG`, `BUSINESS_DISCLOSURE_BREACH`, `DOCUMENT_ANOMALY`), severities (`LOW`..`CRITICAL`), statuses (`OPEN`, `INVESTIGATING`, `ESCALATED`, `RESOLVED`, `DISMISSED`), and append-only transition history.
- Endpoints: `GET /api/v1/admin/compliance/cases`, `POST /api/v1/admin/compliance/cases`, `PATCH /api/v1/admin/compliance/cases/:caseId`.

## 3. Immutable Audit Logging

- Collections: `admin_action_logs`, `audit_logs`, `login_security_events`, `document_review_audits`.
- Endpoint: `GET /api/v1/admin/compliance/audit-stream` with filters for `adminUserId`, `targetId`, `action`, `dateFrom`, and `dateTo`, plus pagination.
- **Immutability:** No `PUT`, `PATCH`, or `DELETE` endpoints exist for audit collections (verified by automated test returning HTTP `404`).
- **Sensitive data redaction:** `recordAuditLog` and `recordAdminActionLog` pass metadata/state through `redactSensitive()`; passwords, raw JWTs, refresh tokens, and raw document bytes are never logged.
