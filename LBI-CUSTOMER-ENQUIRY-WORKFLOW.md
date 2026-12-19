# LBI Phase 6 — Customer Enquiry & Appointment Workflow Report

## 1. End-to-End Workflow

1. **Submission:**
   - Authenticated customers submit via `POST /api/v1/customer/enquiries` (`GENERAL_ENQUIRY`, `APPOINTMENT_REQUEST`, or `QUOTE_REQUEST` with optional `preferredDate`).
   - Public website visitors submit via `POST /api/v1/public/businesses/:slug/enquiries`.
   - Generates a unique `enquiryCode` (`ENQ-...`), sets `status: 'NEW'`, `ownerUnread: true`, and seeds the conversation `messages[]` array.
2. **Owner Review & Response:**
   - Business owners inspect their scoped inbox via `GET /api/v1/owner/businesses/:businessId/enquiries` (enforcing `assertOwnership`).
   - Owners reply via `POST /api/v1/owner/businesses/:businessId/enquiries/:enquiryId/respond`, transitioning status (`RESPONDED`, `SCHEDULED`, `CLOSED`), appending the owner message, setting `customerUnread: true`, and pushing a notification to the customer's `CustomerActivityModel.notifications`.
3. **Customer View & Follow-up:**
   - Customers view conversation threads via `GET /api/v1/customer/enquiries/:enquiryId` and post follow-ups via `POST /api/v1/customer/enquiries/:enquiryId/reply`.

## 2. Participant Authorization

- Cross-customer access to another customer's enquiry returns `403 FORBIDDEN_ENQUIRY_ACCESS`.
- Cross-owner access to another business's enquiry inbox returns `403 FORBIDDEN_OWNERSHIP`.
