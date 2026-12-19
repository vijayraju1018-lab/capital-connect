# LBI — Due Diligence, Watchlists & Comparison Report (Phase 4)

**Workspace:** `C:\Projects\LBI` | **Date:** 2026-12-18

## 1. Due Diligence & Private Research Isolation

- `InvestorDueDiligenceNoteModel` (`investor_due_diligence_notes`) persists investor-private notes, risk ratings (`LOW | MEDIUM | HIGH`), categories (`FINANCIAL | OPERATIONAL | LEGAL | RISK | QUESTION`), and task statuses (`OPEN | IN_PROGRESS | RESOLVED`).
- Every list query filters by `{ investorUserId: req.auth.userId }`; mutations enforce `assertOwnership` (`403 FORBIDDEN_OWNERSHIP` + `OWNERSHIP_VIOLATION` audit log on cross-investor IDOR attempts).

## 2. Multi-Folder Watchlists & Side-by-Side Comparisons

- `InvestorWatchlistModel` supports multiple named folders (`folderName`), private notes, and alert preferences, strictly restricted to verified disclosed businesses.
- `POST /api/v1/investors/comparisons` validates 2–5 distinct disclosed businesses, computes period-aligned Indian FY financials and industrial risk counts from persisted collections, and saves snapshots to `investor_comparisons` scoped strictly to `investorUserId`.
