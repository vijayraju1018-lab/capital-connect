# LBI — Local-Only Synthetic Demo Credentials Sheet (`lbi_demo`)

> **WARNING — LOCAL DEMO ONLY:** All accounts below exist **exclusively in the isolated `lbi_demo` database** and use Argon2id password hashes created via `src/modules/auth/`. Never reuse these passwords in `lbi_dev`, `lbi_test`, or production. Never expose passwords in public API responses or logs.

**Localhost Demo URLs:**
- **Frontend:** `http://localhost:3000/login` (includes one-click **DEMO LOGIN** buttons strictly disabled in production builds)
- **Backend API:** `http://127.0.0.1:5000/api/v1`

---

## Primary 10 Demo Accounts (Verified Live)

| # | Role Label | Email | Password | Role | Portal | Preloaded Data Scope |
|---|---|---|---|---|---|---|
| 1 | **Super Admin** | `demo.admin@lbi.demo` | `LbiDemoAdmin#2026!` | `SUPER_ADMIN` | `/admin` | Platform KPIs (16 businesses, 14 users), pending/rejected/resubmission verification queue, 18 central documents, 15 admin actions & 35+ security audit events |
| 2 | **Business Owner 1 — Manufacturing** | `owner.manufacturing@lbi.demo` | `LbiDemoMfg#2026!` | `BUSINESS_OWNER` | `/owner` | 3 businesses (`Vizag Precision Hydraulics` [approved, LOW], `Vijayawada Auto Forgings` [approved, LOW], `Kakinada Marine Valves` [submitted, MODERATE]), 24m financials each, versioned GST v1/v2 PDFs, 2 deals |
| 3 | **Business Owner 2 — Agriculture** | `owner.agriculture@lbi.demo` | `LbiDemoAgri#2026!` | `BUSINESS_OWNER` | `/owner` | 3 businesses (`Godavari Cold-Chain Agro` [approved], `Guntur Spice & Millet` [approved], `Kurnool Drip Irrigation` [resubmission_required]), 24m financials each, 2 deals |
| 4 | **Business Owner 3 — Healthcare** | `owner.healthcare@lbi.demo` | `LbiDemoHealth#2026!` | `BUSINESS_OWNER` | `/owner` | 3 businesses (`Tirupati Diagnostic` [approved], `Amaravati MediCare` [approved], `Nellore Generic Pharma` [under_review, HIGH]), 24m financials each, 2 deals |
| 5 | **Business Owner 4 — Technology** | `owner.technology@lbi.demo` | `LbiDemoTech#2026!` | `BUSINESS_OWNER` | `/owner` | 3 businesses (`Vizag CloudERP & IoT` [approved], `Hyderabad FinOps` [approved], `Warangal Edge Robotics` [rejected, HIGH]), 24m financials each, 2 deals |
| 6 | **Business Owner 5 — Retail** | `owner.retail@lbi.demo` | `LbiDemoRetail#2026!` | `BUSINESS_OWNER` | `/owner` | 3 businesses (`Andhra Handloom` [approved], `Vizag FreshMart` [approved], `Tirupati Electronics` [rejected]), 24m financials each, 2 deals |
| 7 | **Investor 1 — Manufacturing & Industrial** | `investor.industrial@lbi.demo` | `LbiDemoInvInd#2026!` | `INVESTOR` | `/investor` | Verified KYC, industrial preferences, 3 watchlisted businesses, 1 side-by-side comparison, 1 EOI + 2-way messages, 1 DD note, 3 deals (`ACTIVE`, `NEGOTIATION`, `CANCELLED`), AI conversation history |
| 8 | **Investor 2 — Agriculture & Food** | `investor.agri@lbi.demo` | `LbiDemoInvAgri#2026!` | `INVESTOR` | `/investor` | Verified KYC, agri preferences, 3 watchlisted businesses, 1 comparison, 1 EOI + messages, 1 DD note, 3 deals (`COMPLETED`, `TERM_SHEET_DRAFT`, `INTERESTED`), AI conversation history |
| 9 | **Investor 3 — Tech & Healthcare** | `investor.techhealth@lbi.demo` | `LbiDemoInvTech#2026!` | `INVESTOR` | `/investor` | Verified KYC, tech/health preferences, 3 watchlisted businesses, 1 comparison, 1 EOI + messages, 1 DD note, 4 deals (`APPROVED`, `DISCUSSION`, `DUE_DILIGENCE`, `REJECTED`), AI conversation history |
| 10 | **Customer 1 — Local Explorer** | `demo.customer@lbi.demo` | `LbiDemoCust#2026!` | `CUSTOMER` | `/customer` | Public directory of 11 published businesses, public business websites, customer profile & enquiries |

## Preserved Legacy Deccan Industrial Demo Accounts (`lbi_demo`)

| Role | Email | Password | Portal |
|---|---|---|---|
| Deccan Owner | `demo.owner@deccan-industrial.lbi.demo` | `DeccanDemoOwner#2026!` | `/owner` |
| Deccan Investor | `demo.investor@deccan-industrial.lbi.demo` | `DeccanDemoInvestor#2026!` | `/investor` |
| Deccan Admin | `demo.admin@deccan-industrial.lbi.demo` | `DeccanDemoAdmin#2026!` | `/admin` |
| Deccan Customer | `demo.customer@deccan-industrial.lbi.demo` | `DeccanDemoCustomer#2026!` | `/customer` |
