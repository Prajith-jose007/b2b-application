# Development milestones

> This document is the original design/roadmap. See [the runbook](runbook.md) and [implemented API](runtime-api.md) for current behavior, verification, and remaining release gates.

Complete each gate before dependent work. Stage 1 is documentation and filesystem scaffolding only; no application, integration, concurrency, or production-readiness tests have run.

| Stage               | Deliverables                                                                                                                                                              | Acceptance gate                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 — Design          | Architecture, ER diagram, inventory invariant, API inventory, initial OpenAPI, milestones, configuration reference                                                        | Review assumptions and contract consistency; identify unresolved product decisions                                                                                                         |
| 2 — Foundation      | Workspace/package manifests, compatible pinned versions, Next.js, Expo, NestJS, Prisma baseline and custom SQL, seed data, local containers, shared tokens/components, CI | Clean install, typecheck/build, migrate fresh PostgreSQL/PostGIS, seed twice safely, health checks; no embedded credentials                                                                |
| 3 — Identity        | Registration/login/reset, secure web/mobile sessions, role and ownership policies, verification interface                                                                 | Rotation/reuse, reset expiry, CSRF, throttling, cross-user access and admin escalation tests                                                                                               |
| 4 — Listings/search | Host wizard, upload pipeline, moderation, geospatial search, list/map views, calendar and quote engine                                                                    | Ownership and publication checks; date/timezone/DST, capacity, stay-rule, nightly-price and quote-expiry tests                                                                             |
| 5 — Booking         | Holds, exclusion migration, state machine, approval flow, expiry worker, trip UI                                                                                          | Real PostgreSQL parallel checkout tests; assert one winner for overlapping dates, adjacent stays succeed, block/hold contention safe, expiry/approval race safe, idempotent retries stable |
| 6 — Payments        | Provider adapter with sandbox credentials, provider UI, raw-body signed webhooks, ledger, refunds, payout operations and reconciliation                                   | Provider sandbox tests for duplicate/out-of-order events, bad signatures, capture timeout, worker crash, repeated refund/transfer, late capture and refund/cancellation races              |
| 7 — Portals         | Host calendars/reservations/earnings, admin metrics/moderation/finance/support, messaging, reviews, wishlists, audited exports                                            | Permission matrix, message membership, reconnect/deduplication, verified-stay reviews, balanced finance reports and export authorization tests                                             |
| 8 — Mobile          | Expo guest/host flows using generated client, secure token storage, provider SDK, push/deep links                                                                         | Android/iOS smoke and end-to-end flows; token rotation, reconnect, interrupted checkout and accessibility checks                                                                           |
| 9 — Release         | Hardened images, Nginx, deployment pipeline, telemetry, load/security review, backup/restore and operational runbooks                                                     | Staging deployment, restore drill, migration rollback/forward recovery, accessibility audit, checkout load targets and provider reconciliation signoff                                     |

## Verification strategy

Use unit tests for quote arithmetic, policy calculations, and state transition rules; database integration tests for constraints, locks, ownership, and transactional outbox; API tests for authentication/validation; browser/device tests for core user journeys. Use a real PostgreSQL instance for concurrency tests, never SQLite or mocked repositories. Provider fixtures must be labeled test fixtures; production adapters require actual provider signature verification and sandbox validation.

Critical races to exercise: two holds for one stay; hold versus host block; expiry versus authorization; expiry versus approval; cancellation versus capture; duplicate webhook processing; two partial refunds exceeding captured total; payout versus dispute/refund. Inject process failures before and after external calls and verify eventual reconciliation with no duplicate charge or transfer.

## Product decisions before affected stages

- Before pricing: launch geography, supported currency, taxes and fees, cancellation schedules, child/infant occupancy policy, maximum booking horizon, quote and hold durations.
- Before payments: marketplace provider and supported host countries, authorization window, capture timing, refund rules, dispute ownership, commission basis, payout delay and reserves.
- Before publishing: brand/interface direction, map/geocoding provider, storage/identity/email providers, privacy and retention requirements, moderation process.
- Before release: hosting region, recovery and availability objectives, expected load, support escalation and incident ownership.

## Implementation conventions

Shared types describe transport contracts; Zod validates client/form boundaries; Nest DTOs validate server input. Generate the API client from implemented OpenAPI rather than hand-copying response types. Share web components through packages/ui; mobile shares design tokens and domain logic rather than DOM components. Keep provider adapters behind interfaces and never simulate a successful integration in a production route.
