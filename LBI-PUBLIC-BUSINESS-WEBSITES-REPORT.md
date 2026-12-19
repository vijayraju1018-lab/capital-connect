# LBI Phase 6 — Public Business Websites Report

## 1. Public Website Capabilities

- **Unique SEO-Friendly URL:** `/b/:slug` backed by `GET /api/v1/public/businesses/:slug`.
- **Six Structured Website Pages/Sections:**
  - **Home:** Display name, verified badge, tagline, hero headline/subheadline, highlights, Call and WhatsApp quick-action links.
  - **About:** Owner-authored public business description.
  - **Services:** Service catalog with descriptions and optional price hints.
  - **Products:** Product catalog with units, descriptions, and price hints.
  - **Gallery:** Photos and videos (`PHOTO` / `VIDEO`) with captions and ordering.
  - **Contact:** Address, opening hours, map link, phone/email, and live Customer Enquiry / Appointment Request form.
- **SEO & Structured Data:**
  - Dynamic `document.title`, `<meta name="description">`, Open Graph image reference, canonical path `/b/:slug`, and embedded `application/ld+json` `LocalBusiness` schema.
  - Live XML sitemap at `GET /api/v1/public/sitemap.xml` listing only `PUBLISHED` websites belonging to `ACTIVE` businesses.

## 2. Strict Public-Data Isolation

- Only fields stored in `BusinessWebsiteModel` and public status/verification badges are projected on public endpoints.
- Private `FinancialRecord`, `BusinessDocument` (`OWNER_ADMIN_ONLY`), `BusinessRegistration` hashes, and `InvestorBusinessInterest` records are **never** queried or returned on public routes (verified by automated leakage test).
- `DRAFT`, `UNPUBLISHED`, `SUSPENDED`, and `ARCHIVED` businesses immediately return HTTP `404` and are excluded from both the directory and `sitemap.xml`.
