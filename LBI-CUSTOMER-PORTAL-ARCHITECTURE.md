# LBI Phase 6 — Customer Portal & Public Websites Architecture

**Workspace:** `C:\Users\Tirumala Srinivas\OneDrive\Documents\GitHub\capital-connect`  
**Status:** Implemented & verified against isolated `lbi_test` (Backend: 12 files / 46 tests PASS; Frontend: 6 files / 14 tests PASS).

## 1. Architecture Overview

Phase 6 extends the existing LBI authentication, RBAC, business domain models, support ticket module, and dual-theme design system (`Midnight Crisis` & `Barely Working`):

- **Database Collections (4 new indexed collections in `backend/src/modules/public-website/publicWebsite.models.ts`):**
  1. `business_websites` (`BusinessWebsiteModel`) — Owner-curated public website configuration, services, products, gallery (photos/videos), opening hours, contact/WhatsApp/map, SEO fields, and `DRAFT | PUBLISHED | UNPUBLISHED` status.
  2. `website_visit_events` (`WebsiteVisitEventModel`) — Real persisted visit events per website and page section (never fabricated).
  3. `customer_activities` (`CustomerActivityModel`) — Strictly customer-scoped profile, saved businesses, recent searches (capped at 20), and enquiry notifications.
  4. `customer_enquiries` (`CustomerEnquiryModel`) — Customer/guest enquiries and appointment requests with message thread, status tracking, and unread flags.
- **Backend Routers:**
  - `/api/v1/public` (`publicWebsite.routes.ts`) — Public directory, public business website by slug, guest enquiry submission, and XML sitemap.
  - `/api/v1/customer` (`customerPortal.routes.ts`) — Authenticated customer profile, saved businesses, recent searches, enquiries/appointments, conversation replies, and notifications. Reuses `/api/v1/support/tickets` for customer support tickets.
  - `/api/v1/owner` (`ownerWebsite.routes.ts`) — Owner website editor, publish/unpublish workflow, real visit/enquiry analytics, and customer enquiry inbox & responses.
- **Frontend Pages:**
  - `/directory` (`PublicDirectoryPage.tsx`) — Public local business directory.
  - `/b/:slug` (`PublicBusinessWebsitePage.tsx`) — Mobile-responsive public business website with Home, About, Services, Products, Gallery, Contact, dynamic SEO tags, and JSON-LD `LocalBusiness` structured data.
  - `/customer` (`CustomerPortalPage.tsx`) — Authenticated Customer Portal (Discovery, Saved & Recent Searches, Enquiries & Appointments, Notifications & Profile, Support Tickets).
  - `/owner` (`OwnerWebsiteSection.tsx`) — Added as the `Public Website` tab inside `OwnerPortalPage.tsx`.
