# Authentication & Security Module (`auth`)

- **Owner:** Srinu
- **Mount Path:** `${API_PREFIX}/auth` (default `/api/v1/auth`)
- **Scope:** User authentication, JWT issuance/verification, refresh tokens/sessions, RBAC (`authenticate`, `authorize`), rate limiting, and security audit policies.

## Recommended Internal Structure
```text
src/modules/auth/
├── auth.routes.ts
├── auth.controller.ts
├── auth.service.ts
├── auth.model.ts
├── auth.middleware.ts
├── auth.validation.ts
└── index.ts
```

Export public middlewares (`authenticate`, `authorize`) and `authRouter` from `index.ts` so `business-owner` and `investor` modules can import them without circular dependencies.
