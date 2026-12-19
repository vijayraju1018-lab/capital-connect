# LBI — Opportunity Discovery Report (Phase 4)

**Workspace:** `C:\Projects\LBI` | **Date:** 2026-12-18

## 1. Strict Disclosure Boundary

- `GET /api/v1/investors/opportunities` queries `businesses` strictly filtered by `{ status: 'ACTIVE', visibilityTier: { $in: ['INVESTOR_DISCLOSED', 'PUBLIC'] } }` (wrapped with `mongoose.trusted`).
- `DRAFT`, `PENDING_VERIFICATION`, `SUSPENDED`, and `OWNER_PRIVATE` businesses are never returned in discovery and return `403 BUSINESS_NOT_DISCLOSED` on direct ID lookup.
- Supports search (`legalName` regex-escaped) and filters for `category`, `state`, `district`, `city`, `isIndustrial`, plus pagination.
- `GET /api/v1/investors/opportunities/:businessId` exposes only `INVESTOR_AUTHORIZED` and `PUBLIC` documents; `OWNER_ADMIN_ONLY` documents (such as private PAN cards) are strictly excluded at the query layer.
