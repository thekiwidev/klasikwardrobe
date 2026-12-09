---
doc: ARCHITECTURE
purpose: "The current architectural model: workspaces, services, dependency directions, contracts, persistence, integrations, deployment shape, structural constraints"
authority: canonical
hosts_rules: []
mirrors_rules: []
last_reviewed: "2026-09-25"
---

# ARCHITECTURE — kllasikWardrobe-1

> How the repository is structured **now** — not how it was planned, not a directory listing. Document boundaries and why they exist, non-obvious constraints, what breaks if you touch a given thing, and where authority lives. Every statement is `[verified]` against the repository or tagged otherwise.

## 1. Repository shape

- `[verified]` Root `app/` (Next.js 16 App Router pages, route handlers, server actions), root `instrumentation.js` (Node.js runtime startup guard), `src/` (components, pricing/auth/db/storage/origin libraries, store, static seed catalog), `lib/` (multi-provider email dispatcher), `utils/supabase/` (optional Supabase SSR/browser/admin clients), `scripts/` (verification/test scripts), `Dockerfile` + `.dockerignore`, and `netlify.toml`.

## 2. Boundaries and dependency directions

- `[verified]` UI components (`src/components/`, `app/**/page.jsx`) call server actions (`app/actions/`) and API routes (`app/api/`).
- `[verified]` Infrastructure adapters live in `src/lib/db.js` (Upstash Redis), `src/lib/storage.js` (object storage), `src/lib/requestOrigin.js` (proxy-safe origin resolution), `src/lib/auth.js` (HMAC-SHA256 admin session tokens), and `lib/email.js` (Resend / Brevo / SMTP).

## 3. Cross-boundary contracts

- `[verified]` Admin authentication uses HMAC-SHA256 signed cookies (`admin_auth`) verified via `src/lib/auth.js`; server refuses startup in `instrumentation.js` if `ADMIN_SESSION_SECRET` is unset at Node.js runtime (skipped during `phase-production-build`).
- `[verified]` Checkout pricing (`src/lib/checkoutPricing.js`) recalculates authoritative line prices and active `Africa/Lagos` discounts server-side from Redis before order submission or Paystack initialization.

## 4. Persistence *(if applicable)*

- `[verified]` Catalog, stock, storewide discounts, and visitor analytics: Upstash Redis over HTTPS (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`, with `KV_REST_API_*` compatibility).
- `[verified]` Product image uploads (`src/lib/storage.js`): Supabase Storage (`SUPABASE_STORAGE_BUCKET` + `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`) -> optional Vercel Blob fallback (`PUBLIC_BLOB_READ_WRITE_TOKEN` / `BLOB_READ_WRITE_TOKEN`) -> local `public/images/` allowed only when `NODE_ENV !== 'production'` or `ALLOW_LOCAL_IMAGE_STORAGE=true`.
- `[verified]` Orders table: optional Supabase (`utils/supabase/*`); returns `null` and skips gracefully when Supabase env vars are unconfigured.

## 5. Integrations *(if applicable)*

- `[verified]` Paystack (`app/actions/paystack.js`, `app/api/paystack/verify/route.js`) uses `src/lib/requestOrigin.js` so callback URLs and post-payment redirects never resolve to internal bind addresses (`0.0.0.0`) behind reverse proxies.
- `[verified]` Email (`lib/email.js`): Resend, Brevo REST API, or Gmail/SMTP via Nodemailer; owner email read strictly from `OWNER_EMAIL`.
- `[verified]` Vision auto-analysis (`app/api/admin/analyze-product/route.js`): optional Google Gemini API (`GEMINI_API_KEY` / `GOOGLE_API_KEY`), falling back cleanly to local heuristics when unset.

## 6. Queue / worker *(if applicable)*

- `[verified]` None; all operations execute synchronously in Next.js Node.js route handlers and server actions.

## 7. Deployment shape *(if applicable)*

- `[verified]` Platform-agnostic Node.js `>=20.9.0` application deployable on Netlify, Vercel, Railway, Render, Fly.io, AWS Amplify, Coolify, and Docker/VPS (`Dockerfile` sets `NEXT_OUTPUT_STANDALONE=true`). Zero `@vercel/analytics` or `@vercel/speed-insights` dependencies.

## 8. Structural constraints

- `[verified]` Zero hardcoded secrets or live credential fallbacks in tracked source files.
- `[verified]` Production runtimes must never silently fall back to ephemeral local filesystem writes unless `ALLOW_LOCAL_IMAGE_STORAGE=true` is explicitly set.
