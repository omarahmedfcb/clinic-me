# Phase 1 — Foundation

**Goal:** a running project with a complete database schema, working authentication, and provably watertight tenant isolation. No clinic features yet.

**Estimate:** 2–3 calendar weeks at 10–15 hrs/week.

**Why the full schema now:** every table in `ARCHITECTURE.md` §4 is created in this phase, including tables for features not built until Phase 4 or later. Adding columns to a database that already holds real patient records is slow and risky; adding them to an empty one is free. Tables may be empty. They may not be missing.

---

## 1. Scope

### Project setup
- Monorepo per `ARCHITECTURE.md` §3
- `docker-compose.yml`: PostgreSQL 16 (with `btree_gist`) + Redis
- TypeScript strict mode, ESLint, Prettier, shared configs
- `.env.example` complete and current
- CI: typecheck → lint → test → build
- Git initialised, `develop` branch, `.gitignore` covering `.env`

### Database
- Complete Prisma schema — every entity in `ARCHITECTURE.md` §4 **and §4b**
- §4b tables are mandatory in this migration: `treatment_plans`, `treatment_plan_sessions`,
  `prescription_access_tokens`, `subscriptions`, `usage_records`, `usage_alerts`,
  and the extended `payments` status/confirmation columns
- Initial migration
- Seed script: 2 tenants, users across all roles, ~200 patients with realistic Arabic names, 3 months of appointments, visits, payments
- Two tenants in the seed is deliberate — isolation cannot be tested with one

### Authentication
- Register (admin-created only, no public signup), login, logout
- Argon2id password hashing
- JWT access token, 15 min, claims `{ sub, membershipId, tenantId, role, permissions }`
- Rotating refresh token, 30 days, `httpOnly; Secure; SameSite=Strict`, hashed at rest
- **Token-reuse detection revokes the whole family**
- `POST /auth/switch-tenant`
- Rate limiting on auth endpoints
- Session revocation by clinic admin

### Tenancy & permissions
- `TenantGuard` populating request-scoped `TenantContext`
- Prisma client extension injecting `tenantId` on all tenant-scoped models
- **Boot-time failure if a model is not registered as scoped or unscoped** — no silent default
- RLS policies on `patients`, `visits`, `visit_revisions`, `prescriptions`, `prescription_items`, `payments`, `consents`
- Transaction wrapper setting `app.current_tenant_id`
- `PermissionGuard` + `@RequirePermission()` decorator
- Permission matrix from `ARCHITECTURE.md` §8 as data, not scattered conditionals

### Audit
- Audit interceptor writing to `audit_logs` on all mutations
- Actor, tenant, action, entity, before/after state, IP, timestamp

### Frontend
- Vite app, routing, Arabic + RTL layout shell
- Login page
- Authenticated shell: sidebar, header, tenant switcher, logout
- Token refresh interceptor
- **Component gallery page** — every design-system primitive (button, input, select, modal, drawer, card, status badge, table, search field, confirm dialog, empty state, spinner) in Arabic RTL on one page

The component gallery is not optional and is not decoration. It is reviewed once so styling problems are found in one sitting rather than rediscovered on twelve screens.

---

## 2. Out of scope

Patients CRUD · doctors · services · schedules · appointments · queue · visits · prescriptions · payments UI · reports · clinic settings screen · users management screen · super admin console · WhatsApp · AI · attachments · MFA · public signup

Tables for these exist. Endpoints and screens do not.

---

## 3. Endpoints

```
POST   /auth/login
POST   /auth/refresh
POST   /auth/logout
POST   /auth/switch-tenant
GET    /auth/me
POST   /users              (admin only)
GET    /users              (admin only)
PATCH  /users/:id/status   (admin only)
GET    /tenants/current
PATCH  /tenants/current    (owner/admin only)
GET    /health
```

---

## 4. Required tests

**Tenant isolation — blocks the phase if red**
- Every tenant-scoped endpoint: a token for tenant A requesting a tenant B record returns 404
- Prisma extension injects `tenantId` on create, findMany, findUnique, update, delete
- A model missing from the scoping registry fails at boot
- RLS blocks a direct query with the wrong session variable set

**Auth**
- Login success and failure
- Expired access token rejected
- Refresh rotation issues a new pair
- **Reusing a consumed refresh token revokes the family**
- Rate limit triggers on repeated failures
- Tenant switch requires a valid membership; a revoked membership fails

**Permissions**
- Table-driven: one case per role × capability cell in `ARCHITECTURE.md` §8

**Audit**
- A mutation writes an audit row with correct before/after state

---

## 5. Definition of Done

Phase 1 is complete when **all** of these are true. Not most.

- [ ] `docker compose up` then one command starts API and web from a clean clone — DB side proven (migrations + app role self-heal from a fresh volume); no API/web app to start yet
- [ ] `npm test` passes with zero skipped tests — true for what exists (26/26 unit, 0 skipped); auth/permissions/audit specs don't exist yet
- [ ] CI green on `develop` — workflow written (`.github/workflows/ci.yml`) and the full pipeline verified locally (env-vars-only, no `.env`, matching CI exactly); not yet confirmed by an actual GitHub Actions run
- [ ] Seed produces 2 tenants with realistic Arabic data
- [ ] Founder can log in as each role and see the correct shell
- [ ] Tenant switcher works for a user with two memberships
- [ ] Cross-tenant access returns 404 — **verified manually, not only by test**
- [x] A test asserts the runtime connection role has `rolsuper = false` and `rolbypassrls = false` — `connection-security.integration.spec.ts`
- [x] Every RLS isolation test connects as `clinic_os_app`, not `clinic_os` — enforced structurally: `test/integration/setup-env.ts` overrides `APP_DATABASE_URL` before any spec imports `client.ts`
- [x] A deliberately wrong database password is REJECTED — `connection-security.integration.spec.ts`
- [ ] Component gallery reviewed and RTL issues fixed
- [x] `.env.example` matches every variable the code reads
- [x] No secret in Git history — checked against every real credential generated this session, zero matches
- [ ] `README.md` explains setup in under ten steps
- [x] Every table in §4 AND §4b exists in the migration
- [x] Commits are small and logical, not one large commit

---

## 6. Checkpoints

Stop and wait for review at each:

1. **Schema** — Prisma schema and migration, before any service code
2. **Auth + tenancy backend** — with tests passing
3. **Component gallery** — before any real screen is built
4. **Login and shell** — end of phase

---

## 7. Open question to resolve during this phase

Before Phase 4 begins, one real doctor must confirm he will type clinical notes during a consultation. This costs one conversation and can invalidate three weeks of Phase 4 work. Phase 1 is the right time to ask, because nothing depends on the answer yet.
