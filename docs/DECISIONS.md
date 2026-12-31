# Binding Decisions Register

These decisions were agreed with the product owner on 2026-10-29. They **override** anything in
`docs/MASTER_SPEC.md` that conflicts with them. Do not change a decision silently: if implementation
evidence shows one is wrong, stop, explain the problem, and propose an amendment (add a new row marked
`Proposed`, never edit an `Accepted` row in place).

Engagement context: this is a **client build delivered by Fonix Technologies**. Target market: gyms in
**India** first (INR, GST, Razorpay, WhatsApp), but nothing should hard-code India where a setting would do.

---

## D-01 Repository and app layout — Accepted

A new pnpm + Turborepo monorepo. It is unrelated to the earlier GymOS codebase; do not import or copy from it.

```
apps/
  admin/      Platform (SaaS operator) app. Own auth realm. Next.js App Router.
  web/        Gym staff dashboard + member PWA (route groups (staff) and (member)). Next.js App Router.
  worker/     BullMQ worker process (Node, long-running). No HTTP UI.
packages/
  db/         Prisma schema, migrations, generated client, tenant-scoping extension, RLS SQL, seed.
  core/       Server-only business services by domain (members, memberships, billing, attendance, ...).
  auth/       Auth setup for both realms, session helpers, permission checks.
  ui/         Internal design system (Tailwind, Lucide).
  config/     Shared tsconfig, eslint, tailwind preset, env schema (Zod).
  integrations/ Provider adapters: payments (Razorpay), email (SES/SMTP), whatsapp (Cloud API), ai (OpenAI-compatible), storage (S3).
  testing/    Test factories, tenant fixtures, Testcontainers helpers.
```

Rules:
- Business logic lives in `packages/core`. Server Actions, Route Handlers, and worker jobs are thin
  adapters that validate input, resolve context, and call a core service.
- `packages/core` never imports from `apps/*`. UI never imports Prisma.
- The member PWA has its own manifest and service worker scoped to the member route group.

## D-02 Frameworks and libraries — Accepted

- Latest stable Next.js (App Router), React, TypeScript (strict), Tailwind CSS, Lucide, Zod, React Hook Form, Recharts.
- Server state on the client: React Server Components first; **TanStack Query** where client-side fetching/caching is needed. Do **not** use Redux for server state (overrides spec §4).
- Prisma ORM on PostgreSQL. BullMQ on Redis.
- Before using any library, check the installed major version and follow its current docs. Known traps to verify:
  Next.js 16 renamed `middleware.ts` to `proxy.ts`; Prisma 7 uses `prisma.config.ts` and driver adapters.
- Vitest, React Testing Library, Playwright, Testcontainers (PostgreSQL + Redis).

## D-03 Authentication — Accepted

Library: **Better Auth** (verify current API before implementing; swap only with a written reason).

| Realm / user | Sign-in methods | Second factor |
|---|---|---|
| Platform admin (apps/admin) | Email + password | **Mandatory** email OTP |
| Gym owner / gym administrator | Email + password **or** Google | **Mandatory** email OTP (Google sign-in still requires it) |
| Other gym staff | Email + password or Google | Optional email OTP; owner can require it per tenant |
| Member (PWA) | Email + password | Optional email OTP, off by default |

- 2FA is **email-based OTP** (no SMS, no authenticator app in v1). OTPs: 6 digits, ≤10 min TTL, single use, hashed at rest, rate-limited, attempts capped.
- Members' **mobile number is collected and stored** (E.164, validated) but **not verified** and **no SMS OTP** is sent in v1. Store `phoneVerifiedAt` as null so verification can be added later.
- Member accounts are created by staff (invite email → set password) or by self-signup through a gym's join link (creates a pending member the gym can approve). Email is required for app access. A member record without an email can exist (walk-in) but cannot sign in.
- Two **separate realms**: platform and tenant use different cookie names, different auth secrets, different session tables, and different subdomains (`admin.` vs `app.`). A tenant session is never valid in apps/admin and vice versa.
- Login, OTP, password-reset, and invite endpoints are rate-limited (Redis) per IP and per account.

**Amendment (2026-11-23, product owner): email verification by code.** New tenant-realm accounts (owners, invited
staff, members) verify their email with a **6-digit code**, not a link: sign-up → "Verify your email" page → code →
signed in → onboarding (owners) or back to the invitation / join link. Same rules as the OTP above: 6 digits, 10 min,
single use, hashed at rest, 5 attempts per code, Redis limits per IP and per account. Codes are sent to and accepted
for **unverified accounts only** (never a password-free sign-in); signing in before verifying sends a fresh code.
Better Auth's email-OTP plugin provides it; its code sign-in, reset and email-change endpoints are disabled. The
session created by a correct sign-up code counts as **email-OTP verified** (it proves the same inbox), so a new owner
is not asked for a second code right after onboarding; later sign-ins still require the OTP. Self-serve onboarding asks
gym name, business name (optional), state, city and first branch; timezone (Asia/Kolkata), currency (INR), address,
GSTIN and the rest are edited in Settings.

**Amendment (2026-11-23, product owner): no forced sign-in code in the gym app.** Gym owners and administrators are
no longer always asked for the email OTP ("Check it's you") after the password, at sign-in or after sign-up. The
code applies to everyone on the gym's staff (owners and administrators included) **only when the gym turns on**
"Require an email code at sign-in for all staff" in Settings → Security; trusted devices then allowed for 30 days.
Members unchanged (no code). The **platform admin** console (apps/admin) still requires the code. Risk accepted by the
product owner: an owner account is protected by its password alone unless the gym turns the setting on.

## D-04 Global identity — Accepted

- One global `User` per email in the tenant realm. A person can be a member of gym A, a member of gym B, and staff at gym C.
- All business data hangs off tenant-scoped profiles (`MemberProfile`, `StaffProfile`) linked to `User` via `TenantMembership`.
- After sign-in, the user picks an active tenant (and branch where relevant); the choice is stored in the session and re-verified on every request.
- Platform admins are a separate `PlatformUser` table in the platform realm.

## D-05 Tenant isolation — Accepted (two layers + routing guard)

1. **Service layer (primary):** every request resolves an `AuthContext { userId, tenantId, branchIds, roles, permissions }` from the verified session. Core services take this context explicitly. A central Prisma client extension injects `tenantId` filters on reads and sets `tenantId` on writes for all tenant-owned models; a model missing from the registry fails tests.
2. **Database (defense-in-depth):** PostgreSQL Row-Level Security on every tenant-owned table using `current_setting('app.tenant_id')`, set with `set_config(..., true)` inside the same transaction as the query. The app connects as a role **without** `BYPASSRLS`; migrations run as a separate owner role.
3. **Next.js proxy/middleware is only a routing convenience** (redirects to login, tenant picker). It is never the security boundary.

- Platform tables live in Postgres schema `platform`; tenant tables in schema `app` (Prisma multi-schema). The admin app's DB role cannot read tenant business tables; it reads tenant-level aggregates through explicit views/functions.
- Platform support access to a tenant ("support session") requires a reason, is time-boxed, read-only by default, and is written to both platform and tenant audit logs.

## D-06 Hosting — Accepted

AWS: **EC2** (Docker containers for admin, web, worker behind a load balancer / reverse proxy with TLS), **RDS PostgreSQL**, **ElastiCache Redis**, **S3** (private buckets, presigned URLs), **SES** for email. Secrets via AWS Secrets Manager or SSM Parameter Store. Local dev uses Docker Compose: Postgres, Redis, MinIO, Mailpit.

**Amendment (2026-11-23, product owner):** email goes through **Resend** in every environment
(`EMAIL_PROVIDER=resend`, API key + sender `noreply@zemmer.in` on the domain verified in Resend), replacing SES and
Mailpit. Mailpit is removed from Docker Compose and CI; **MinIO stays** (file storage). Mail to reserved test domains
(`.test`, `.example`, `.invalid`, `.localhost`, `.local`, `example.com/net/org`) is never sent; outside production it is
written to `<repo>/.dev-mail` (`pnpm dev:mail`) so demo accounts can still sign in. Automated tests never send email:
unit/integration tests use the memory sender, e2e servers `EMAIL_PROVIDER=file` (same folder, read by the Playwright
helpers). SES and SMTP adapters remain as optional providers.

**Proposed amendment (2026-12-16, requested by the client team; needs product-owner acceptance):** allow a
**single Hostinger VPS** as a production target alongside the AWS layout: the same three app images behind Caddy
(Let's Encrypt), with Postgres 18, Redis 8 and MinIO running as containers on the same host
(`infra/hostinger/`, guide `docs/DEPLOY_HOSTINGER.md`). Kept from D-05/D-06: the three database roles
(`gym_owner` migrations only, `gym_app` with RLS, `gym_platform`), private bucket with presigned URLs only, email
via Resend, no database/Redis port exposed to the internet. Trade-offs vs AWS: no managed point-in-time restore
(nightly `pg_dump` + Hostinger weekly VPS backups instead; off-server copies are the operator's job), one host is a
single point of failure, and secrets live in two mode-600 files on the server instead of Secrets Manager.

## D-07 Roles — Accepted

Fixed roles with a code-defined permission matrix in v1: Super Admin, Platform Support (platform realm);
Gym Owner, Gym Administrator, Branch Manager, Receptionist, Sales Staff, Trainer, Accountant, Member (tenant realm).
Custom roles are a later milestone. The permission check API must already be permission-based (not role-name checks) so custom roles drop in later.

## D-08 Member app — Accepted

Installable PWA first (apps/web member route group), mobile-first. All member features call the same core services through authenticated endpoints so a React Native client can be added later without new business logic.

## D-09 QR check-in — Accepted (revised 2026-10-29)

**The member shows a QR; authorized staff scan it.**

- The member opens the **digital membership card** in the PWA, which shows a **rotating QR** (new code every 30 s).
- QR payload = `passId.timeStep.hmac` (TOTP-style): `passId` is an opaque random ID (no PII), `hmac` = truncated HMAC-SHA256 of `passId|timeStep` using a per-pass secret. The PWA receives the secret at sign-in and caches it so the card works **offline** (basements with no signal). Secrets rotate when the pass is reissued.
- Staff use a **Scan page** in the staff dashboard (phone or reception tablet camera; also accepts a USB/Bluetooth scanner as keyboard input).
- Server validation: signature, time window (±1 step), pass status, member status, active membership, branch eligibility, access hours, and a duplicate-scan window. Each `(passId, timeStep)` is accepted once (Redis + DB unique key), which stops screenshot replay.
- Staff can **check in manually** (search member → check in) with a required reason; the staff user and device are recorded.
- Check-out is optional per branch setting.
- Turnstile/biometric hardware is out of scope for v1; keep a `AccessDevice` interface for it.

## D-10 Member payments — Accepted

- Gateway: **Razorpay only in v1**, behind a `PaymentProvider` adapter interface (Stripe etc. later).
- **Each gym connects its own Razorpay account** (key id, key secret, webhook secret), stored encrypted (envelope encryption with an app KEK from Secrets Manager), never sent to the browser, never logged. Settings show only "connected / last 4".
- Webhooks: `/api/webhooks/razorpay/{integrationId}`; the `integrationId` selects the tenant's webhook secret; signature verified before any processing; events deduplicated by provider event id; processing is idempotent and order-tolerant.
- Members can, from the PWA: **buy a membership, pay an outstanding balance, renew**. Staff can send an online **payment link** for any open invoice.
- **Manual payments:** staff record cash, UPI (collected outside the gateway), bank transfer, card-on-terminal, cheque, other — with reference number and optional proof upload.
- **Partial and full payments:** every payment is allocated to one or more invoices via `PaymentAllocation`; invoice status `ISSUED → PARTIALLY_PAID → PAID` (plus `VOID`, `REFUNDED`, `PARTIALLY_REFUNDED`). Outstanding = total − allocated − credit notes.
- **Overpayment** becomes **member credit** (a ledger, not a balance column) and is applied to the next invoice automatically or by staff.
- A browser redirect never marks anything paid; only a verified webhook or a successful reconciliation fetch does.
- Fonix's own Razorpay account is used **only** for SaaS subscription billing (gym → platform) and is fully separate.

**Amendment (2026-11-28, product owner): SaaS billing goes live.**
- **Keys in the server environment:** `PLATFORM_RAZORPAY_KEY_ID`, `PLATFORM_RAZORPAY_KEY_SECRET` and `PLATFORM_RAZORPAY_WEBHOOK_SECRET` (admin app and worker). Mode comes from the key prefix (`rzp_test_` / `rzp_live_`). When they are set they win over the account saved in Admin → Billing setup, which then can't be changed there. They are server secrets like the other env secrets (never committed, never logged). The console-saved, encrypted account stays available for deployments that prefer it. The webhook secret may be empty in development (webhooks refused); it is required in production.
- **Prices:** Starter ₹499, Growth ₹799, Pro ₹999 a month, GST included. Every 6 months is 10% off, yearly is 20% off (₹2,694.60 / ₹4,790.40, ₹4,314.60 / ₹7,670.40, ₹5,394.60 / ₹9,590.40). Features and limits are unchanged.
- **Razorpay plan and subscription ids are tied to the account that created them** (`provider_account_key`) and are never reused under other keys or modes. Moving from test to live keys makes new plans and needs a new checkout.
- **Trials (changed 2026-12-01, product owner):** a checkout during the free trial is charged straight away. The first payment starts the paid plan and ends the rest of the trial; the plan page says so before the owner chooses. No `start_at`, so there is no small refunded Razorpay authorisation payment. This replaces "starts charging when the trial ends".
- **Plan changes:** an in-place change (PATCH) when Razorpay allows it. Razorpay refuses it for UPI and eMandate, so then the current subscription ends at the period end and a new one on the new plan starts right after, which the owner authorises.
- **Missed webhooks:** the state is also read from Razorpay, hourly and when the owner opens Plan & usage. SaaS bills are still issued from the `subscription.charged` webhook.

**Amendment (2026-12-31, product owner): new prices and plan features** ("Zemmer_Pricing_Plans new.docx"). Replaces the 2026-11-28 prices for new sales; published as a new version of each plan by migration `20261231090000_pricing_2027_plans`, so gyms already subscribed keep their version and price.
- **Prices (GST included), monthly · 6 months · yearly:** Starter ₹499 · ₹2,694 · ₹4,999; Growth ₹799 · ₹4,314 · ₹7,999; Pro ₹1,499 · ₹8,094 · ₹14,999. The 6-month cycle stays at 10% off (rounded down to the rupee); yearly is the document's price (about 17% off).
- **Limits** (the plan cards, where the document's comparison table differed): Starter 1 branch, 150 members, 2 staff. Growth 1 branch, 500 members, 5 staff, 2,000 WhatsApp messages and 50 Copilot questions a month. Pro 10 branches, unlimited members and staff, 5,000 WhatsApp messages and 300 Copilot questions a month.
- **Features:** every plan has classes and online payments. Growth and Pro add Copilot, CRM, WhatsApp, automation, personal training, workouts, nutrition, rewards and advanced reports. Expenses, POS and inventory (coming soon) are Pro only.
- **Trial:** new gyms trial on **Growth** (was Starter).

## D-11 GST and invoicing — Accepted

- Tenant setting: GST-registered **or** unregistered (per branch override allowed if branches have different GSTINs).
- **Registered:** GSTIN validated, legal name, state; plans/products carry a SAC/HSN code (gym services are commonly SAC 999723 — **the client's CA must confirm**) and a GST rate (default 18%). Tax split CGST+SGST (intra-state) or IGST (inter-state) by a configurable place-of-supply rule; default intra-state for services performed at the branch.
- Prices can be configured tax-inclusive or tax-exclusive per tenant.
- **Unregistered:** no tax lines; document titled "Receipt" / "Bill" (not "Tax Invoice").
- Invoice numbers: sequential, gap-free per series, series per GSTIN (or per tenant if unregistered) per Indian financial year (Apr–Mar), ≤16 characters, generated inside the issuing transaction.
- All money as integer paise + ISO currency code. Tax computed per line with documented rounding (half-up to paise). Issued invoices are immutable; corrections use credit notes.

## D-12 WhatsApp — Accepted

- **Tenant-owned WABAs** on the official WhatsApp Cloud API. Messages are billed to the gym's own WABA.
- Target onboarding is Meta **Embedded Signup**, which requires the operator (client/Fonix) to be an approved **Meta Tech Provider** (business verification, Meta app, app review). That is an external dependency and may not be ready when M6 starts.
- Until then, build **Manual Connect**: the gym enters its WABA ID, phone number ID, and a system-user access token from its own Meta Business; the app validates them with a live API call. Embedded Signup plugs into the same `WhatsAppAccount` model later.
- One platform webhook endpoint receives Meta events; route to the tenant by WABA ID / phone number ID; verify `X-Hub-Signature-256`.
- Consent, opt-out, template-only outside the 24-hour window, and rate/quality limits per spec Module 11.

## D-13 AI Copilot — Accepted

- Use the **OpenAI-compatible SDK** (`openai` npm package with configurable `baseURL`). The **platform admin configures** provider name, base URL, model, and API key (encrypted) in apps/admin. Optional per-plan enable/disable via entitlements.
- The model only gets server-defined, read-only tools with Zod-validated arguments, executed under the caller's `AuthContext`. No raw SQL, no secrets, no cross-tenant data. Figures come from deterministic services, never from the model.
- Tool-calling support differs between OpenAI-compatible providers; the adapter must detect failure and degrade to "answer from pre-computed summary" rather than invent numbers.

**Amendment (2026-12-01, product owner): several providers, one active.**
- Admin → AI provider keeps any number of providers (each with its own URL, model, encrypted key, timeout, answer length and test result). Exactly **one is active** (`ai_provider.active`), and the gym Copilot, the worker's log purge and the evals read the active one.
- **Switching:** a provider can be made active only after its connection test passes. The switch carries the Copilot settings (on/off, per-gym rate, log retention) over, so the Copilot doesn't pause.
- **Editing and removing:** editing the active provider's URL, model or key switches the Copilot off until it passes its test again. The active provider can't be removed.
- Every add, edit, test, switch and removal is audited, and keys never appear in the audit log.
- Saving refuses a key from one provider with another provider's URL (OpenRouter `sk-or-…`).

## D-14 Delivery order — Accepted

Milestones M0–M9 in `docs/milestones/`. **M4 is the sellable MVP.** Each milestone is run as its own Claude Code session using its prompt file. A milestone is not started until the previous one's acceptance checklist passes or remaining items are explicitly deferred in `docs/IMPLEMENTATION_STATUS.md`.

## D-15 Out of scope for v1 (tracked, not built)

SMS OTP and phone verification; authenticator-app TOTP; custom roles; UPI AutoPay / recurring mandates for members;
gateways other than Razorpay; turnstile/biometric hardware; native mobile apps; visual workflow builder; predictive churn ML;
franchise and white-label features.

## D-16 Package layout and test databases as built in M0 — Proposed

Raised 2026-11-02 (M1 session). M0 was set up from the "Developer Setup Guide (Turborepo)", which
differs from D-01/D-02 in three ways. Proposed to accept them as they are, because they work and
changing them now buys nothing:

- `packages/config` is split into `packages/env` (Zod env schemas), `packages/eslint-config` and
  `packages/typescript-config` (the Turborepo convention). There is no Tailwind preset package; the
  theme is `packages/ui/src/theme.css` (Tailwind v4 `@theme`).
- Integration tests use a throwaway, fully migrated database per test file
  (`packages/testing` `createTestDatabase()`). By default it runs on the Compose/CI PostgreSQL and
  Redis DB 15; `TESTCONTAINERS=1` runs the same tests on private Testcontainers instead (added
  2026-11-04), so D-02's Testcontainers requirement is met as an option.
- The root script is `pnpm check-types` (Turborepo default); `pnpm typecheck` is an alias.

Awaiting product-owner confirmation.

