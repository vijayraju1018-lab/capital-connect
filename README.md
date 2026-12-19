# capital-connect

LBI is intended to be a local business management, discovery, analytics, and investor-intelligence platform. The initial market is Andhra Pradesh, India, with a path to Pan-India expansion.

> **Rebuild status: Phase 0 baseline verified; Phase 1+ work remains separate.** The original production source has not been recovered. Files already present in the workspace include later-phase artifacts that were not created or expanded during this Phase 0 verification. No MongoDB connection or real credential setup was performed.

## Product experiences

1. **Business Owner Portal** — business onboarding and verification; financial records and analytics; mechanical and industrial workflows; evidence-based AI business analysis; reports and customer enquiries.
2. **Investor Portal** — investor onboarding and review; approved business discovery and disclosures; comparisons and private investor tools; bounded expressions of interest. Any simulated market feature must be isolated and unmistakably labelled as synthetic.
3. **Admin Portal** — user and account governance, business and investor review queues, access control, and auditable administrative actions.
4. **Customer Portal and public business websites** — public business discovery and profiles, products or services, and customer enquiry capture.

These are product requirements, not implemented or verified features.

## Proposed architecture

- **Backend:** Node.js, Express, and TypeScript; versioned REST API; modular monolith organized around domain features.
- **Persistence:** MongoDB Atlas through Mongoose. Development, automated test, and synthetic demo environments use distinct databases: `lbi_dev`, `lbi_test`, and `lbi_demo`.
- **Identity and authorization:** JWT-based authentication and backend-enforced role and resource authorization. Detailed token/session policy and permissions require design and security review before implementation.
- **Frontend:** React, TypeScript, and Vite; responsive portal experiences using a shared, typed API integration layer.
- **Cross-cutting:** validation, centralized error handling, auditability, automated tests, security controls, and deployment configuration.

### Proposed workspace structure

```text
C:\Projects\LBI
├── backend/                  # Express API, domain modules, and backend tests
├── frontend/                 # React application, shared API client, and UI tests
├── database/                 # Schemas, indexes, migrations, and isolated fixtures
├── testing/                  # End-to-end, security, and reconciliation tests
├── security/                 # Policies, threat models, and compliance review notes
├── deployment/               # Environment configuration, containers, CI, and backups
├── documentation/
│   ├── original-references/  # Preserved source documents; do not edit
│   ├── architecture/        # Approved architecture and interface decisions
│   └── reports/               # Verification and project reports
├── LBI-REBUILD-BASELINE.md
├── LBI-REBUILD-ROADMAP.md
└── README.md
```

This is the proposed organization, not a claim that the listed components are implemented. The corresponding top-level folders already exist in the workspace; their present contents and provenance have not been validated.

## Existing Investor FastAPI backend

A separate Investor FastAPI application is present under `capital-connect-investor/app`. Its setup and test instructions are documented here for that artifact; its presence does not change the proposed architecture or establish that the broader product requirements are implemented. Python 3.11+ is required (Python 3.14 was verified). From the repository root, create a local environment and install its pinned runtime dependencies:

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r capital-connect-investor\requirements.txt
```

Run tests from the application directory:

```powershell
Set-Location capital-connect-investor\app
..\..\.venv\Scripts\python.exe -m unittest tests.test_main -v
```

Start the app from the repository root:

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --app-dir capital-connect-investor\app --host 127.0.0.1 --port 8000
```

The health endpoints are `/health/live` and `/health/ready`. See [HYBRID_BACKEND_INTEGRATION_AUDIT.md](HYBRID_BACKEND_INTEGRATION_AUDIT.md) for repository and integration status.

## Data and safety boundaries

- Keep development (`lbi_dev`), test (`lbi_test`), and synthetic demo (`lbi_demo`) data strictly separate. Never use demo records as real business or investor data.
- Do not use fake success responses or static-only dashboards in place of real workflows.
- Do not claim database integration, security controls, or feature completion without executable verification.
- Never commit credentials or `.env` files.
- Do not claim regulatory compliance without qualified review. Do not implement real-money securities trading, custody, transfers, or withdrawals without appropriate legal review and authorization.

## References and current status

The two supplied Markdown references are preserved under [`documentation/original-references/`](./documentation/original-references/):

- `LBI-EXISTING-PROJECT-DISCOVERY.md`
- `LBI-ORIGINAL-PROJECT-RECOVERY-REPORT.md`

They document discovery and recovery findings, including the absence of accessible original application source in the searched locations. They do not prove that earlier implementation claims work. See the [rebuild baseline](./LBI-REBUILD-BASELINE.md) for the distinction between those findings and unverified files currently in this workspace, and the [roadmap](./LBI-REBUILD-ROADMAP.md) for the proposed gated sequence.

**Next gate:** review and approve the proposed architecture and folder structure. No further application implementation is included in this initialization.
