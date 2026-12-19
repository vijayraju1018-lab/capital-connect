# LBI — Cross-Portal 15-Step Investor-Business-Admin Workflow Report

**Verification Test File:** `tests/integration/vijay-investor-workflow.integration.test.ts`  
**Database:** Isolated `lbi_test` (MongoDB 7.0.14 replica set)  
**Result:** **PASS** (executed end-to-end with real Argon2id JWTs, RBAC, and MongoDB persistence)

---

## Step-by-Step Verification Evidence

| Step | Cross-Portal Action | Endpoint Executed | Verified Outcome |
| --- | --- | --- | --- |
| **1** | Business Owner registers business, uploads GST doc & posts double-entry revenue (`250,000.00` INR) | `POST /api/v1/business-owner/businesses`, `/documents`, `/revenues` | `201` persisted in `businesses`, `business_documents`, `revenue_records`, `ledger_transactions` |
| **2** | Admin verifies business & approves disclosable document; owner enables investor disclosure | `POST /api/v1/admin/businesses/:id/verification/review`, `POST /api/v1/admin/documents/business/:id/review`, `PATCH .../investor-disclosure` | `200` (`VERIFIED`, `INVESTOR_DISCLOSED`) |
| **3** | Business Owner submits investment opportunity (`500,000` INR = `50000000` paise); unverified business blocked (`409`) | `POST /api/v1/business-owner/businesses/:id/opportunities` | `201` (`PENDING_REVIEW`); unverified control returned `409` |
| **4** | Admin approves & publishes investment opportunity | `POST /api/v1/admin/opportunities/:id/review` | `200` (`PUBLISHED`) |
| **5** | Investor registers, verifies email, signs in, saves profile/preferences/suitability/KYC; Admin approves KYC | `POST /api/v1/auth/*`, `PUT /api/v1/investor/*`, `POST /api/v1/investor/kyc`, `POST /api/v1/admin/investors/:id/verification/review` | `GET /api/v1/investor/onboarding-status` confirms all steps complete & `kycStatus: 'VERIFIED'` |
| **6** | Investor searches & filters eligible businesses | `GET /api/v1/investor/opportunities?district=Visakhapatnam&onlyPublished=true` | Returns only verified published match; unverified private business excluded (`0` leakage) |
| **7** | Investor examines Research Dossier & Lasya Financial Summary | `GET /api/v1/investor/opportunities/:id/dossier` | Exact integer paise `revenuePaise: 25000000` + approved documents; private business returns `404` |
| **8** | Investor compares 2 businesses side-by-side | `POST /api/v1/investor/comparisons` | Persisted snapshot (`25000000` vs `18000000` paise); Investor 2 sees `0` comparisons |
| **9** | Investor adds business to named watchlist | `POST /api/v1/investor/watchlist` | Persisted in `investor_watchlists`; Investor 2 sees `0` items |
| **10** | Investor receives Risk Assessment & AI Research Report | `GET .../risk-assessment`, `POST .../ai-research`, `GET /api/v1/investor/reports` | Deterministic findings + 3+ DD questions + graceful `ai.available: false` fallback persisted |
| **11** | Investor submits non-binding Expression of Interest (`50000000` paise) | `POST /api/v1/investor/interests` | `201`, `isNonBindingExpressionOnly: true` |
| **12** | Business Owner receives & accepts EOI; other owner blocked (`403`) | `GET/PATCH /api/v1/business-owner/businesses/:id/investor-interests*` | `200` (`ACCEPTED`), Owner 2 blocked (`403`) |
| **13** | Investor & Business Owner exchange messages; Investor receives notifications & portfolio updates | `POST/GET /api/v1/investor/interests/:id/messages`, `POST .../business-owner/.../messages`, `GET /api/v1/investor/notifications`, `/portfolio`, `/analytics` | Thread persisted (`2` messages), Investor 2 blocked (`403`), `2` notifications created, `acceptedIndicativeCommitmentPaise: 50000000` |
| **14** | Admin monitors live cross-portal KPIs | `GET /api/v1/admin/dashboard` | Live counts: `verifiedBusinesses: 2`, `activeOpportunities: 2`, `investorEnquiries: 1` |
| **15** | Immutable audit logs record all governance & workflow actions | `GET /api/v1/admin/compliance/audit-stream` | Contains `BUSINESS_VERIFICATION_REVIEWED`, `OWNER_OPPORTUNITY_SUBMITTED`, `OPPORTUNITY_REVIEWED`, `INVESTOR_KYC_REVIEWED`, `OWNER_INVESTOR_INTEREST_RESPONDED`, `INVESTOR_INTEREST_SUBMITTED` |
