# Roam — rental marketplace

A runnable TypeScript monorepo with an original responsive Next.js travel marketplace, a NestJS/Prisma API, PostgreSQL migrations, and an Expo Android/iOS client. The catalogue is sample data, not real accommodation inventory. Photo uploads work locally without S3 credentials; production requires configured S3 storage.

## Run locally

Requires Node.js 24+ and npm. Docker is optional.

```sh
npm install
npm run setup
npm run db:generate
npm run db:local
```

Keep the database terminal open. It runs portable PostgreSQL through PGlite on loopback and applies migrations automatically. In another terminal:

```sh
npm run db:seed
npm run dev
```

- Website: http://127.0.0.1:3000
- API health: http://127.0.0.1:4000/api/v1/health/ready
- Interactive API documentation: http://127.0.0.1:4000/api/docs

Create an account through the website, or use `guest@roam.local`, `host@roam.local`, and `admin@roam.local` with the randomly generated password printed by the first seed run. Existing passwords are preserved on reseed. To generate a new password for a local seed account:

```sh
npm run account:password -- admin@roam.local
```

The reset utility revokes that account's sessions and refuses production use. Do not commit `.env` or local database files.

## Native PostgreSQL and Redis

Use native PostgreSQL for genuine parallel transaction verification and deployment. Stop the portable database before using the same port with Docker.

```sh
docker compose --env-file .env -f infrastructure/docker/compose.yml up -d
```

Set `DATABASE_URL` in `.env` to the native server URL with `connection_limit=12` and remove portable-only `pgbouncer=true&statement_cache_size=0`. Run `npm run db:migrate`, then `npm run db:seed`. Set `REDIS_URL=redis://127.0.0.1:6379` to enable BullMQ. Database job records remain durable and provide an execution fallback if Redis is unavailable.

When using the local PGlite database at `127.0.0.1:54329`, do not run `npm run db:migrate`. To apply newly added migrations while preserving local data, stop the running `npm run db:local` process and start it again; the portable runner applies migrations recorded as pending in `local_migrations`.

## Implemented flows

- UAE city/neighbourhood suggestions, AED and Asia/Dubai defaults for new listings, and bedroom/bed/bathroom counts with studio support. See [UAE configuration](docs/uae-locations.md).
- Public server-rendered collection and listing pages; destination, category, price, capacity, date filtering, sorting, cursor pagination, and map views.
- Account registration/sign-in, Argon2 password hashing, revocable hashed sessions, secure mobile token storage, profile editing, and single-use password recovery with a real email-provider adapter.
- Persistent wishlists, authoritative quotes, date-specific rates, stay restrictions, inventory holds, exclusion constraints, instant and host-approval booking paths, expiry, cancellation, and verified-stay reviews.
- Stripe Elements and native PaymentSheet checkout, manual capture, raw-body signed webhooks, idempotent event processing, refund reconciliation, balanced journal entries, Stripe Connect onboarding, and delayed host transfers.
- Host listing creation/editing, device photo uploads with previews and removal controls, calendar blocks and nightly overrides, reservation approvals, earnings and payout views, and CSV export.
- Administrator listing creation and editing with host assignment, metrics, moderation, user suspension, reservation/payment/payout visibility, refund requests, future-quote commission/cancellation settings, support replies, audit logs, and job visibility.
- Participant-only persisted messaging with Socket.IO updates, session revocation checks, and REST reconnect/polling fallback.
- Compose services, a Dockerfile, Nginx routing, and CI against native PostgreSQL/PostGIS and Redis.

## Mobile

```sh
EXPO_PUBLIC_API_ORIGIN=http://YOUR_REACHABLE_HOST:4000 \
EXPO_PUBLIC_WEB_ORIGIN=http://YOUR_REACHABLE_HOST:3000 \
npm run dev -w @rental/mobile
```

For a physical device, configure `HOST=0.0.0.0` in the API environment and use your machine's LAN address. Android emulators normally use `10.0.2.2` to reach the host. Use HTTPS for release builds. The app supports registration/sign-in, browsing, saved stays, quoting/holds, native payment authorization, trips/cancellation, messages, and host reservation decisions. Full listing and calendar editing currently opens the web host workspace.

```sh
npm run export -w @rental/mobile
```

This verifies Android/iOS JavaScript bundles; it does not install a device build or publish to either store.

## Verify

```sh
npm run typecheck
npm test
npm run test:migrations
npm run test:integration
npm run build
npm run export -w @rental/mobile
npx playwright install chromium
npm run test:browser
npm audit
```

Browser checks require the seeded API/database and website to be running. Integration tests create and clean up isolated records. The Redis dispatch test runs when `REDIS_URL` is configured. PGlite verifies actual PostgreSQL SQL and exclusion constraints but serializes transactions: local contention tests are not proof of native concurrent locking. CI supplies a native PostgreSQL connection pool and Redis for those gates.

[Server deployment guide](docs/server-deployment.md) · [Super Admin blueprint](docs/super-admin-blueprint.md) · [Admin dashboard guide](docs/admin-dashboard.md) · [Verification results](docs/verification.md) · [Configuration and operations](docs/runbook.md) · [Implemented API](docs/runtime-api.md) · [OpenAPI export](docs/openapi.json) · [Architecture](docs/architecture.md) · [Database design](docs/database.md) · [Original milestones](docs/implementation-plan.md)

This is a functional development build, not a certified production release. Live provider sandbox validation, tax/market policy, identity verification beyond payout-provider onboarding, administrator MFA, operational security/load review, native device testing, and release deployment remain gates described in the runbook.
