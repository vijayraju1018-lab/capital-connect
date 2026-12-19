# LBI Phase 6 — Owner Website Publishing & Real Analytics Report

## 1. Publishing Lifecycle

- **Draft:** `PUT /api/v1/owner/businesses/:businessId/website` creates or updates website content, services, products, gallery, opening hours, contact/WhatsApp/map links, and SEO metadata without exposing it publicly. Enforces unique URL slug (`409 WEBSITE_SLUG_TAKEN`) and strict owner verification (`assertOwnership`).
- **Preview & Publish:** `POST /api/v1/owner/businesses/:businessId/website/publish` transitions status to `PUBLISHED`, records `publishedAt`, logs `BUSINESS_WEBSITE_PUBLISHED` in `AuditLogModel`, and blocks suspended or archived businesses (`403 BUSINESS_NOT_PUBLISHABLE`).
- **Unpublish:** `POST /api/v1/owner/businesses/:businessId/website/unpublish` transitions status to `UNPUBLISHED`, immediately removing the website from `/api/v1/public/directory`, `/api/v1/public/businesses/:slug`, and `/api/v1/public/sitemap.xml`.

## 2. Real Persisted Analytics (No Fabricated Metrics)

- Endpoint: `GET /api/v1/owner/businesses/:businessId/website/analytics`.
- Computes real visit counts (`total`, `last30Days`, `bySection`) from `WebsiteVisitEventModel` records created on actual public website requests, and real enquiry counts (`total`, `newCount`, `respondedCount`, `scheduledCount`, `closedCount`) from `CustomerEnquiryModel`.
