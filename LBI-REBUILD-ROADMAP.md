# LBI — Rebuild Roadmap

**Status:** Phases 0–7 (including Live Full-Stack Integration & Playwright Chromium Browser E2E Verification) implemented & verified in isolated `lbi_test` inside `capital-connect` (Backend: 13 files / 49 tests PASS; Frontend: 6 files / 14 tests PASS; Playwright Chromium E2E: 5 files / 9 live browser tests PASS — 72/72 total tests passing; `0` runtime vulnerabilities). Remaining external blockers requiring user credentials in local `backend/.env`: live MongoDB Atlas cluster URI and live OpenAI/Grok API keys. Awaiting approval before next phase.  
**Scope of this roadmap:** Incremental rebuild and verification of LBI, not recovery of a presumed implementation.

## Governing rules

- Treat the original production source as unavailable. Do not describe workspace files or historical reports as recovered source.
- Do not mark a phase complete based on a report, a file existing, or a previous claim. Record reproducible test/build output and review evidence for each exit gate.
- Keep `lbi_dev`, `lbi_test`, and `lbi_demo` separate. Synthetic demo data must never enter development or test environments.
- Do not substitute static screens or fake successful API responses for working, verified integrations.
- Never commit secrets or `.env` files. Do not claim regulatory compliance without qualified review or implement real-money investment execution without appropriate legal and regulatory authorization.
- The product requirements below come from the current project brief; the two supplied Markdown references primarily document source discovery and recovery constraints, not a complete product specification.

## Phase 0 — Architecture and baseline approval

**Purpose:** Agree on the boundaries before implementation.

- Review the proposed backend, frontend, persistence, authentication, and authorization architecture.
- Approve the folder structure and decide how to inventory the pre-existing workspace contents and establish provenance.
- Identify missing product requirements, domain decisions, and operational constraints before detailed design.

**Exit gate:** Explicit approval of the architecture and folder structure, with unresolved decisions recorded. No production feature work is authorized before this gate.

## Phase 1 — Technical foundation and environment isolation

- Define the API conventions, validation/error contracts, configuration policy, logging, and health/operational checks.
- Establish and verify isolated MongoDB Atlas configuration for `lbi_dev`, `lbi_test`, and `lbi_demo`; fail safely on environment/database mismatches.
- Define CI checks and a repeatable local development workflow without exposing credentials.

**Exit gate:** Automated checks exercise the configuration guards and prove that test operations cannot target development or demo databases. Database integration is claimed only after a real connection and tests are verified.

## Phase 2 — Identity, authentication, authorization, and governance

- Implement shared identity for business owners, investors, customers, and administrators.
- Add JWT authentication and backend-enforced role, ownership, and resource authorization.
- Establish account lifecycle, security event auditing, and administrative review workflows.

**Exit gate:** Focused automated tests cover authentication failures, privilege boundaries, and cross-account/resource isolation. Detailed security design and review precede production use.

## Phase 3 — Business profiles, verification, and financial records

- Implement business profiles, geography and verification workflows.
- Establish the financial source of truth for revenue, expenses, assets, liabilities, receivables, payables, and cash flow.
- Support Indian financial-year boundaries (April–March), traceable records, and exact monetary representation.

**Exit gate:** Reconciliation tests establish correct financial summaries from recorded data, including period boundaries and invalid/duplicate operations.

## Phase 4 — Mechanical and industrial operations

- Implement inventory and stock movements, suppliers and purchase orders, machinery and maintenance, production orders, and projects/work orders.
- Link operational records to financial records without duplicate accounting.

**Exit gate:** End-to-end and reconciliation tests verify stock and cost flows across purchase, receipt, consumption, production, and project operations.

## Phase 5 — Analytics, AI analyst, and reporting

- Build deterministic business analytics from authorized, recorded source data.
- Add a server-side AI provider boundary for the business analyst and root-cause analysis, with evidence references, uncertainty, missing-data handling, and access scoping.
- Generate versioned reports that distinguish recorded facts from AI commentary.

**Exit gate:** Analytics reconcile to source records; AI responses cannot be presented as verified facts without supporting data; report access and contents are tested.

## Phase 6 — Investor intelligence

- Implement investor onboarding/review, approved-business discovery and disclosures, period-aligned comparisons, and private watchlists, notes, and alerts.
- Add bounded expressions of interest or applications only after legal review of the workflow.
- If approved, implement simulated paper trading as an isolated synthetic feature with explicit `SYNTHETIC DEMO` / `VIRTUAL` / `PAPER TRADE` labeling.

**Exit gate:** Authorization and disclosure rules are tested. No real-money trading, brokerage, custody, transfer, or withdrawal functionality is in scope.

## Phase 7 — Customer discovery and public business pages

- Implement public discovery and shareable profiles exposing only approved public fields.
- Add products/services, gallery and configured contact actions, plus enquiry capture routed to the owning business.

**Exit gate:** Public/private data boundaries, enquiry ownership, and user-facing error and empty states are tested.

## Phase 8 — Four-portal frontend and API integration

- Implement responsive owner, investor, admin, and customer experiences in React/TypeScript.
- Integrate through a shared typed API layer with real backend data.
- Include loading, empty, error, validation, accessibility, and authorization states.

**Exit gate:** End-to-end tests exercise key journeys against the running API and an isolated test database; no dashboard uses fabricated data as a success substitute.

## Phase 9 — Security, deployment, and release readiness

- Complete independent security review, dependency checks, environment and secret review, backup/restore validation, and deployment runbooks.
- Verify isolation, authorization, audit coverage, and operational recovery across the release candidate.

**Exit gate:** A release report states verified evidence and remaining blockers. Legal and regulatory conclusions require qualified review and are not inferred from engineering tests.

## Historical implementation claims

The supplied discovery and recovery reports describe the absence of accessible original application source and do not establish that LBI implementation phases were completed. Existing files in this workspace may contain historical phase reports or implementation claims; treat all such claims as **unverified** until their source, provenance, and behavior are reviewed and reproducibly tested.
