# LBI — Rebuild Baseline

**Date:** 2026-12-18  
**Status:** Original production source unavailable; proposed architecture awaiting approval.

## Purpose

This record distinguishes findings in the supplied discovery documents from assumptions about implementation. It establishes a clean rebuild as the project direction without claiming that the original application has been recovered or that any current feature works.

## Reference documents read and preserved

The two supplied Markdown references are preserved in `documentation/original-references/` and are not to be edited:

1. `LBI-EXISTING-PROJECT-DISCOVERY.md` — reports that the original LBI backend and frontend source were not found in the accessible Windows locations and describes the inspected workspace as an empty shell repository.
2. `LBI-ORIGINAL-PROJECT-RECOVERY-REPORT.md` — reports that the inspected public GitHub repositories were empty shells, the original source was not accessible from Windows/public GitHub, and a macOS APFS partition and private repositories could not be inspected in that recovery pass.

Those are historical discovery reports, not proof about locations or repositories that were not accessible to that inspection, and not a complete product specification.

## Source availability and current workspace

- The original LBI production source is **not available as verified input for this rebuild**. Its original implementation, behavior, tests, and deployment state cannot be established from the supplied reports.
- The current `C:\Projects\LBI` workspace already contains backend/frontend-related files, package metadata, tests, build outputs, and other project reports. They pre-existed this initialization. Their authorship, relationship to the original application, completeness, and behavior have not been verified here.
- Therefore, those files are **not treated as recovered legacy source or as verified implementation**. This baseline does not attest that any database connection, API, authentication, portal, test suite, or build works.
- Rebuild decisions must be made from approved requirements and architecture, and every implementation claim must be demonstrated by fresh, reproducible verification.

## Requirements established for the rebuild

The current project brief establishes the following targets:

- **Product:** local business management, discovery, analytics, and investor intelligence, starting in Andhra Pradesh with Pan-India expansion readiness.
- **Experiences:** Business Owner Portal; Investor Portal; Admin Portal; Customer Portal and public business websites.
- **Stack:** Node.js, Express, TypeScript, MongoDB Atlas, Mongoose, JWT, backend role-based access control; React, TypeScript, Vite, responsive design, and shared API integration.
- **Business workflows:** preserve mechanical/industrial operations, financial analytics, an AI business analyst, investor intelligence, and customer-facing discovery.
- **Data isolation:** distinct `lbi_dev`, `lbi_test`, and `lbi_demo` environments; never mix synthetic demo records with development or test data.
- **Safety constraints:** no fake API success, static-only dashboards presented as complete, unverified database claims, committed credentials, unsupported regulatory-compliance claims, or unauthorized real-money securities activity.

Detailed functional behavior, data contracts, retention requirements, and legal applicability still require design and appropriate review.

## Documented work vs. verified work

| Item | What the documentation says | Baseline classification |
|---|---|---|
| Original backend/frontend | Discovery reports could not locate accessible source in their search scope | **Unavailable as verified input**; do not claim recovery |
| Previous implementation and phase reports | Existing workspace documents include completion/test claims | **Unverified** until provenance and reproducible evidence are checked |
| Current workspace source-like files | Directories and files are present | **Presence only**; not proof of working features or original provenance |
| MongoDB Atlas environments | Required by the project brief | **Requirement only**; no connection or isolation verification claimed |
| Four portal experiences and domain workflows | Required by the project brief | **Rebuild targets only**; no implementation status claimed |

## Proposed architecture and folder layout

Propose a TypeScript modular-monolith Express API with versioned REST endpoints and Mongoose persistence; enforce identity, roles, ownership, and data boundaries on the backend. A React/TypeScript/Vite application will provide the four responsive experiences through a shared typed API client. Isolate environment configuration and records for `lbi_dev`, `lbi_test`, and `lbi_demo`.

Organize work under:

```text
backend/                  API, domain modules, backend tests
frontend/                 React application, shared API client, UI tests
database/                 schemas, indexes, migrations, isolated fixtures
testing/                  end-to-end, security, reconciliation tests
security/                 policies, threat models, review notes
deployment/               environments, containers, CI, backups
documentation/
  original-references/    preserved source documents (read-only)
  architecture/           approved design and contracts
  reports/                verification and project reports
```

The top-level folders already exist in this workspace. Their presence does not indicate that the proposed architecture is implemented or approved.

## Approval gate and next action

This initialization is limited to preserving the references, preparing the README, roadmap, and baseline, and presenting the proposed architecture and folder structure. Stop here for approval. Do not extend or replace application behavior until the user approves the architecture and folder structure.
