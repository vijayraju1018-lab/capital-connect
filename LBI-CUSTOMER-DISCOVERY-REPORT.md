# LBI Phase 6 — Customer Discovery & Persistence Report

## 1. Search & Filter Capabilities

- Endpoint: `GET /api/v1/public/directory` (paginated, zero hardcoded business listings).
- Supported query parameters:
  - `q` — Matches business display name, tagline, service names, product names, city, or district.
  - `category` — Case-insensitive category filter.
  - `state`, `district`, `city` — Location filters (Andhra Pradesh and Pan-India).
  - `service` — Matches listed services.
  - `verifiedOnly=true` — Filters strictly to businesses with `BusinessVerificationModel.status === 'VERIFIED'`.
- All regex inputs are escaped (`escapeRegex`) and wrapped with `mongoose.trusted(...)` under Mongoose `sanitizeFilter: true`.

## 2. Customer Activity Persistence & Isolation

- Persisted per-user in `customer_activities` (`CustomerActivityModel`):
  - **Saved Businesses:** `POST / DELETE /api/v1/customer/saved-businesses/:businessId`.
  - **Recent Searches:** `POST /api/v1/customer/recent-searches` (capped at 20 recent searches).
  - **Profile Preferences:** `GET / PATCH /api/v1/customer/profile` (phone, preferred state/district/city).
  - **Notifications:** Populated automatically when a business owner responds to a customer's enquiry.
- Every customer endpoint scopes queries strictly by `req.auth.userId`; independent customer accounts cannot access each other's saved businesses, searches, notifications, or enquiries.
