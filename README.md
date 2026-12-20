# LBI — Local Business Investor

**One Platform. Every Local Business. More Opportunities.**

LBI is a local-business management, discovery, analytics, and investor-intelligence application. Its initial market is Andhra Pradesh, India, with a potential Pan-India expansion path. This repository contains a React/Vite frontend and an integrated Node.js/Express/TypeScript API, plus separate supporting projects and historical reports.

> **Evidence status (2026-12-19):** The owner dashboard and local API were inspected in an authenticated `lbi_demo` browser session. The dashboard identifies its displayed values as synthetic demonstration data. Local health/readiness and builds were checked; production Atlas, Gemini, all portal workflows, and deployment were not verified. See [EVIDENCE.md](./EVIDENCE.md) and [DEPLOYMENT_READINESS_REPORT.md](./DEPLOYMENT_READINESS_REPORT.md).

> **Security notice (2026-12-20):** A review found non-placeholder demo-account password values in the public Git history, in `LBI_DEMO_CREDENTIALS_SHEET.md` and `src/scripts/seed-demo-complete.ts` (commit `f6cf9cd`). Values are intentionally omitted. Treat affected accounts as exposed if they exist or were reused. Do not distribute an archive containing the original `.git` history until the finding is remediated. Details are in [EVIDENCE.md](./EVIDENCE.md#23-security-and-confidentiality-audit).

## Table of contents

- [Problem, solution, and objectives](#problem-solution-and-objectives)
- [Users and portals](#users-and-portals)
- [Architecture](#architecture)
- [Technology stack](#technology-stack)
- [Repository map](#repository-map)
- [Local development](#local-development)
- [Deployment](#deployment)
- [Documentation and evidence](#documentation-and-evidence)
- [Team contribution records](#team-contribution-records)
- [Cinematic website introduction](#cinematic-website-introduction)
- [Data, safety, and product boundaries](#data-safety-and-product-boundaries)
- [Contribution guidelines](#contribution-guidelines)
- [License](#license)

## Problem, solution, and objectives

Local businesses often lack accessible digital tools for maintaining operational and financial records. Investors have difficulty discovering businesses and reviewing consistent, trustworthy information; owners may not have clear visibility into financial trends and risks. LBI brings business records, analytics, document workflows, public discovery, and investor research into one role-based application.

Project objectives are to:

- Give business owners a place to maintain business, financial, and operational information.
- Support controlled business discovery, investor due diligence, and expressions of interest.
- Provide explainable financial and risk analysis with data provenance and explicit gaps.
- Provide governance workflows for verification, review, and administration.
- Support English, Telugu, and Hindi user interfaces.

These are product goals, not a claim that every workflow is complete or production-ready.

## Users and portals

| Portal | Implemented areas in this checkout | Verification caveat |
|---|---|---|
| Business Owner | Business onboarding/profile, financial ledger and statements, operational records, analytics, documents, risk/AI panels, deals, investor settings, public website | Local owner view uses labelled synthetic `lbi_demo` data; not production data |
| Investor | Profile/KYC, discovery, watchlist, comparison, research, due diligence, opportunity/deal and paper-market components | Source and tests exist; no production API workflow verified |
| Admin | User, business, investor, opportunity, document, compliance, support, audit and configuration components | Source and tests exist; no production governance workflow verified |
| Customer/public | Public directory, business websites, enquiries, customer and support components | Source and tests exist; no production workflow verified |

Portal names are backed by routes and modules in this repository. Individual screens and APIs may remain incomplete, provider-dependent, or not live-verified; see the [feature matrix](./EVIDENCE.md#17-feature-completion-matrix).

## Architecture

The root `package.json` is the active integrated Express API used by the Render configuration. `backend/` and `capital-connect-investor/` are separate artifacts; they are not the API mounted by the root Express app.

```mermaid
flowchart LR
  Browser[React 19 + Vite + TypeScript] -->|HTTPS / JSON, JWT| API[Express API /api/v1]
  API --> Auth[JWT auth + RBAC + ownership checks]
  API --> Domains[Owner, Investor, Admin, Customer, Documents, Deals, AI]
  Domains --> Mongo[Mongoose / MongoDB]
  AI --> Providers[Gemini / OpenAI-compatible / deterministic fallback]
  Docs[Document workflows] --> LocalFiles[Private local filesystem provider]
  API -. production target .-> Atlas[MongoDB Atlas lbi_prod]
  Browser -. production target .-> Vercel[Vercel]
  API -. production target .-> Render[Render]
```

### Frontend-to-backend communication

```mermaid
sequenceDiagram
  participant U as User
  participant F as React/Vite frontend
  participant C as Central API client
  participant A as Express /api/v1
  participant M as Mongoose
  U->>F: Open portal / submit action
  F->>C: typed request + access token
  C->>A: HTTP request, credentials included
  A->>A: validate, authenticate, authorize, scope resource
  A->>M: query or update domain records
  M-->>A: persisted records / computed DTO
  A-->>C: success or structured error
  C-->>F: data / visible loading or error state
```

### MongoDB integration

```mermaid
flowchart LR
  Env[Environment config] --> DB[connectDatabase]
  DB -->|MONGODB_URI + MONGODB_DB_NAME| M[Mongoose connection]
  M --> AuthModels[Users, sessions, revocation, audit]
  M --> OwnerModels[Businesses, ledger, projects, operations, documents]
  M --> InvestorModels[Profiles, watchlists, interests, research, paper market]
  M --> AIM[AI conversations, executions, feedback, snapshots]
  DB -. current local connection .-> Demo[lbi_demo]
  DB -. production is not configured .-> Prod[lbi_prod / Atlas]
```

### Master AI request flow

```mermaid
flowchart LR
  Q[Authenticated request] --> I[Intent classifier]
  I --> C[Verified role/business context]
  C --> P[Task planner + agent registry]
  P --> X[Plan executor]
  X --> A[Authorized specialist agent(s)]
  A --> R[Structured result + evidence/limitations]
  R --> S[Provider synthesis when configured]
  S --> O[Validated response + execution record]
  S -. provider missing/failure .-> D[Deterministic fallback / unavailable status]
```

### Business Owner workflow

```mermaid
flowchart TD
  O[Owner login] --> B[Owned business list]
  B --> P[Business profile / verification]
  B --> F[Ledger, statements, records]
  B --> Op[Inventory, projects, production]
  F --> An[Analytics, cash flow, comparisons]
  B --> Doc[Document upload / extraction / review]
  An --> Risk[Explainable risk and recommendations]
  An --> AI[Owner AI and root-cause routes]
  B --> Deal[Funding opportunity / investor relations]
```

### Investor workflow

```mermaid
flowchart TD
  I[Investor registration / login] --> KYC[Investor profile and verification]
  KYC --> Search[Eligible business/opportunity discovery]
  Search --> Compare[Watchlist and comparisons]
  Compare --> DD[Due-diligence notes and research]
  DD --> Risk[Risk / deal intelligence]
  Risk --> Interest[Interest / owner communication]
  Search -. isolated simulation only .-> Paper[Virtual paper market]
```

### Document intelligence workflow

```mermaid
flowchart LR
  Upload[Authorized upload] --> Storage[Storage provider abstraction]
  Storage --> Extract[Text/OCR and financial extraction]
  Extract --> Record[Document intelligence record]
  Record --> Review[Human verification/review]
  Review --> Approval[Approval / disclosure state]
  Approval --> Analytics[Authorized financial or investor context]
  Storage -. current default .-> Local[Private local filesystem]
  Storage -. production storage pending .-> Cloud[Approved durable object storage]
```

### Risk intelligence workflow

```mermaid
flowchart LR
  Inputs[Authorized records + completeness signals] --> Score[Deterministic weighted risk engine]
  Score --> Category[LOW / MODERATE / HIGH / CRITICAL]
  Score --> Reasons[Contributing factors and red flags]
  Score --> Gaps[Missing data explicitly reported]
  Reasons --> Actions[Mitigations / due-diligence actions]
  Gaps --> Actions
```

### Authentication workflow

```mermaid
sequenceDiagram
  participant U as User
  participant F as Frontend
  participant A as Auth API
  participant DB as MongoDB
  U->>F: Register / login
  F->>A: credentials and requested self-register role
  A->>DB: validate account, password, email-verification state
  A-->>F: short-lived access JWT + HttpOnly refresh cookie
  F->>A: bearer-token API request
  A->>A: role, permission, and resource-ownership checks
  A-->>F: scoped response
  Note over A,F: Email verification is still present in the current auth contract.
```

### Owner-to-investor workflow

```mermaid
flowchart LR
  Owner[Business Owner] --> Records[Verified business / financial / document records]
  Records --> Disclosure[Owner-managed investor disclosures]
  Disclosure --> Discovery[Investor discovery and eligibility]
  Discovery --> DD[Investor analysis and due diligence]
  DD --> Interest[Bounded expression of interest / communication]
  Interest --> Governance[Admin review and audit]
  Interest -. no real-money execution .-> Stop[No custody, transfer, or withdrawal workflow]
```

## Technology stack

| Technology | Use in this repository |
|---|---|
| React 19, React DOM, React Router | Browser UI and portal routing |
| Vite 6, TypeScript | Frontend development/build and type-checking |
| Node.js 24, Express 4, TypeScript | Integrated versioned REST API and modular domain services |
| MongoDB, Mongoose 9 | Persistence and typed schemas/models |
| JWT, `jsonwebtoken`, cookie-parser | Access-token authentication and refresh-session handling |
| Zod | Request and environment validation |
| Helmet, CORS, rate limits, NoSQL sanitization | HTTP security controls and request validation |
| `@google/genai` | Gemini provider implementation; live provider is not configured in the inspected local environment |
| Tesseract.js, `pdfjs-dist` | OCR/PDF and document processing dependencies |
| Vitest, Testing Library, Supertest, Playwright | Unit, integration, UI, and end-to-end test tooling |

Additional dependencies, service state, and package scripts are recorded in the root and frontend `package.json` files.

## Repository map

```text
src/                         Integrated Express API (root package)
  config/                    Environment and Mongoose connection
  core/                      Errors, middleware, shared types/utilities
  modules/                   Auth, owner, investor, admin, AI, documents, deals, etc.
  routes/index.ts            Central /api/v1 module registration
  server.ts                  Connect-before-listen startup and shutdown
frontend/src/                React application, shared API client, portals, i18n, tokens
tests/                       Backend unit and integration suites
frontend/tests/              Frontend component and workflow tests
testing/                     Separate Playwright E2E/security/reconciliation project
database/                    Schemas, migrations, indexes, and isolated fixtures
capital-connect-investor/    Separate Python Investor API artifact
docs/                        Existing architecture notes and reports
documentation/               Preserved source/reference material and reports
```

## Local development

### Prerequisites

- Node.js `24.24.0` as pinned by `.node-version` and `.nvmrc`, with npm.
- MongoDB connection configured for a non-production development database.
- Windows PowerShell examples below; do not copy credentials into source control.

### Install and configure

```powershell
npm ci
npm ci --prefix frontend
Copy-Item .env.example .env
Copy-Item frontend\.env.example frontend\.env.local
```

Edit `.env` locally with an authorized development MongoDB URI and `MONGODB_DB_NAME=lbi_dev`. The inspected running browser used `lbi_demo`; never treat its records as real business data. Keep backend secrets only in the backend `.env`, which is gitignored. The frontend template uses `VITE_API_BASE_URL=http://localhost:5000/api/v1`; do not put Gemini, JWT, or database secrets in any `VITE_*` variable.

### Start backend and frontend

In separate PowerShell terminals from the repository root:

```powershell
npm run dev
npm run dev --prefix frontend
```

The backend defaults to port `5000`; Vite uses port `3000` and proxies `/api` to the backend. Local URLs:

- Frontend: `http://localhost:3000`
- API: `http://localhost:5000/api/v1`
- Liveness: `http://localhost:5000/api/v1/health`
- Readiness: `http://localhost:5000/api/v1/health/ready`

The current local health and readiness endpoints returned HTTP 200 on 2026-12-19. Health identified `lbi_demo`, not Atlas production. See [sanitized local health evidence](./docs/evidence/api-responses/local-health.json).

### Tests and builds

```powershell
npm run typecheck
npm run build
npm run test:unit
npm run test:integration
npm run typecheck --prefix frontend
npm test --prefix frontend
npm run build --prefix frontend
```

The latest backend integration run collected the full suite despite the extra file arguments, and failed; see [test results](./EVIDENCE.md#13-automated-testing) and the [deployment readiness report](./DEPLOYMENT_READINESS_REPORT.md). To run a focused test, invoke Vitest directly with explicit file paths rather than appending them to the `test:integration` script.

## Deployment

Deployment configuration targets Vercel (frontend), Render (Express API), MongoDB Atlas, and Gemini, but **no public service is deployed**. Production readiness is blocked by Atlas provisioning/verification, durable document storage, email delivery, Gemini verification, integration-test failure, and operational controls. Follow [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md) and stop before creating or applying paid services until explicitly approved.

## Documentation and evidence

- [Implementation evidence and feature matrix](./EVIDENCE.md)
- [API documentation](./API_DOCUMENTATION.md)
- [Database architecture](./DATABASE_ARCHITECTURE.md)
- [Master AI architecture](./MASTER_AI_ARCHITECTURE.md)
- [Deployment guide](./DEPLOYMENT_GUIDE.md)
- [Project completion report](./PROJECT_COMPLETION_REPORT.md)
- [Deployment readiness report](./DEPLOYMENT_READINESS_REPORT.md)
- [Screenshot evidence](./docs/evidence/screenshots/README.md)
- [Architecture diagrams index](./docs/evidence/architecture/README.md)
- Preserved references: [`documentation/original-references/`](./documentation/original-references/)

## Team contribution records

The available Git refs contain 28 reachable commits authored under four Git author handles: `thirumalasrinivas9573-cell`, `nekkantilasya05-png`, `pasumarthisupraja09-oss`, and `vijayraju1018-lab`. Project records map these handles to the Srinu, Lasya, Suprajah/Supraja, and Vijay workstreams with differing levels of confidence. A Git author count is not a measure of effort or ownership of merged files. Sahithi is named in planning and agent records, but no Sahithi author identity or branch is present in the inspected refs. See [the contribution audit](./EVIDENCE.md#16-team-contributions) and [Git/merge evidence](./EVIDENCE.md#22-git-and-merge-evidence) for the distinctions and limitations.

No `LICENSE` file is tracked. Reuse and redistribution terms have not been established by this repository.

## Cinematic website introduction

The home route lazily loads an optional 50-second introduction on a visitor's first visit in the current browser session. It does not call the backend; **all charts and investment visuals are conceptual**, contain no financial values, and are labelled accordingly. The existing LBI monogram is used because no separate official logo asset was found.

| Scene | Time |
|---|---:|
| Local-business challenges | 0–6 s |
| LBI brand reveal | 6–12 s |
| Business Owner intelligence | 12–20 s |
| Master AI intelligence | 20–28 s |
| Investor intelligence | 28–36 s |
| Connected ecosystem | 36–44 s |
| Final brand reveal | 44–50 s |

The feature is implemented in `frontend/src/features/intro/IntroAnimation.tsx` and its stylesheet. Reusable visuals include the particle background, conceptual financial charts, AI network, portal connections, and final logo reveal. Controls support skip, pause/resume, progress, keyboard Escape/Space, and replay from the home launch panel. The intro uses the existing English/Telugu/Hindi i18n provider and saved language preference. It remembers skip/completion for the session, pauses when the tab is hidden, and presents a translated static overview when reduced motion is preferred. Sound is muted by default; opting in enables a soft Web Audio chime at scene transitions. No animation/audio dependency or backend endpoint is added.

Real local-browser captures:

- [English LBI brand reveal](./docs/evidence/screenshots/lbi-intro-scene-brand-en.png)
- [Telugu Business Owner conceptual dashboard](./docs/evidence/screenshots/lbi-intro-scene-owner-te.png)
- [English final brand reveal](./docs/evidence/screenshots/lbi-intro-scene-finale-en.png)

Test and build results, capture context, accessibility behavior, and known limitations are recorded in [EVIDENCE.md](./EVIDENCE.md#21-cinematic-introduction).

## Data, safety, and product boundaries

- Keep `lbi_dev`, `lbi_test`, `lbi_demo`, and production `lbi_prod` isolated. Never present synthetic demo rows as verified business or investor information.
- The simulated investor market is paper-only. No real-money securities execution, custody, transfers, or withdrawals are established by this application.
- Do not claim legal/regulatory compliance without qualified review.
- The public history currently contains demo-account credential values identified in the security notice above. Rotation/validity was not verified, and no cleanup or history rewrite has been performed.
- Do not commit credentials, real `.env` files, JWTs, or private user/business data.
- Do not claim a provider, API, test, workflow, screenshot, or deployment is verified unless evidence in this repository documents the test and its limits.

## Contribution guidelines

- Keep changes scoped to an approved issue or task and preserve the existing modular architecture.
- Run the smallest relevant typecheck, test, and build commands; report failures and blockers accurately.
- Update implementation evidence when behavior or verification status changes.
- Keep secrets and real user/business data out of source, tests, screenshots, logs, and documentation.
- Do not label simulated, demo, or paper-market data as live or verified.

## License

No repository license file was found in the inspected refs. The project does not grant an explicit open-source license in this checkout; obtain permission before reuse or redistribution.
