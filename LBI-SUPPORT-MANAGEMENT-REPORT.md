# LBI Phase 5 — Support & Complaints Management Report

## 1. Data Model & Lifecycle

- Collection: `support_tickets` (`SupportTicketModel`).
- Supported categories: `ACCOUNT`, `VERIFICATION`, `BILLING`, `INVESTOR_ENQUIRY`, `TECHNICAL`, `COMPLAINT`, `OTHER`.
- Priorities: `LOW`, `MEDIUM`, `HIGH`, `URGENT`.
- Statuses: `OPEN`, `IN_REVIEW`, `WAITING_FOR_USER`, `RESOLVED`, `CLOSED`.
- Tracks `assignedAdminUserId`, `responses` (with explicit `USER_VISIBLE` vs `INTERNAL_NOTE` visibility), and append-only `resolutionHistory`.

## 2. Participant Authorization & Privacy

- **User-facing endpoints (`/api/v1/support/tickets`):**
  - Available to authenticated `CUSTOMER`, `BUSINESS_OWNER`, and `INVESTOR` users (`support:ticket:own`).
  - `POST /tickets`, `GET /tickets`, `GET /tickets/:ticketId`, `POST /tickets/:ticketId/responses`.
  - Strict ownership enforcement: attempting to read or reply to another user's ticket returns `403 FORBIDDEN_TICKET_ACCESS`.
  - `toUserSafeTicket()` strictly strips all `INTERNAL_NOTE` responses so internal administrative notes can never leak to end users.
- **Admin-facing endpoints (`/api/v1/admin/support/tickets`):**
  - Authorized for `SUPPORT_ADMIN`, `ADMIN`, and `SUPER_ADMIN` (`admin:support:manage`).
  - Supports queue filtering (`status`, `priority`), assignment, priority/status transitions (`PATCH /support/tickets/:ticketId`), and posting `USER_VISIBLE` replies or `INTERNAL_NOTE` entries (`POST /support/tickets/:ticketId/responses`), with every administrative transition logged to `AdminActionLogModel`.
