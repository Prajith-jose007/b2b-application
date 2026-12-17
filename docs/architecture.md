# Architecture

> This document is the original design/roadmap. See [the runbook](runbook.md) and [implemented API](runtime-api.md) for current behavior, verification, and remaining release gates.

## Scope and assumptions

The diagrams define product workflows, rather than visual interface designs. Implement an original marketplace interface. Use one modular monolith and one shared API for web and mobile. A user can have both guest and host roles; administrator access requires explicit assignment. Host verification and listing moderation are separate processes.

Initial assumptions: one rentable unit per listing, one currency per reservation, date-based stays in the property's IANA time zone, and no partial-stay modifications. Search may be eventually consistent; booking writes must be strongly consistent. Currency, launch market, tax obligations, payment provider, cancellation policies, identity verification provider, and payout timing require product decisions before production integration.

```mermaid
flowchart TB
  Web[Next.js: public, guest, host, admin] --> Edge[Nginx / TLS / request limits]
  Mobile[Expo: guest and host] --> Edge
  Edge --> API[NestJS REST v1 and Socket.IO]
  API --> Auth[Authentication and authorization]
  Auth --> Modules[Users / Properties / Search / Availability / Bookings / Payments / Payouts / Messages / Reviews / Admin]
  Modules --> DB[(PostgreSQL + PostGIS)]
  Modules --> Redis[(Redis: cache and BullMQ)]
  Modules --> Storage[S3-compatible object storage]
  Modules --> Provider[Marketplace payment provider]
  Provider --> Webhooks[Signature-verified webhook ingress]
  Webhooks --> DB
  DB --> Worker[Outbox dispatcher and background workers]
  Worker --> Notifications[Email / SMS / push adapters]
```

## Ownership

| Module       | Owns                                                            | Dependencies                  |
| ------------ | --------------------------------------------------------------- | ----------------------------- |
| Auth         | Credentials, sessions, refresh rotation, reset tokens           | Users                         |
| Users        | Profiles, roles, host verification                              | Auth policy                   |
| Properties   | Listings, photos, amenities, rules, moderation status           | Users, storage                |
| Search       | Public list/map queries and filters                             | Published properties, PostGIS |
| Availability | Calendar rules, nightly overrides, occupied date ranges, quotes | Properties                    |
| Bookings     | Holds, reservation transitions, cancellation policy snapshots   | Availability, payments        |
| Payments     | Provider adapter, verified events, captures, refunds, ledger    | Bookings                      |
| Payouts      | Eligibility, transfers, provider reconciliation                 | Payments, bookings            |
| Messages     | Conversations, participants, messages                           | Users, bookings               |
| Reviews      | Verified-stay reviews                                           | Completed bookings            |
| Admin        | Moderation, support, reports, audit queries                     | Authorized module commands    |

Controllers validate and authorize requests; services own transactions and state transitions. Modules interact through explicit service interfaces and domain events, not direct writes to another module's tables. Background processing runs as a separate process from the same codebase. Notifications and audit infrastructure live in common services initially.

## Booking and payment sequence

1. Server validates dates, capacity, listing status, stay restrictions, and nightly availability, and produces an expiring quote with itemized amounts and policy version.
2. Hold creation locks the property's inventory row, expires obsolete claims, recomputes the quote, and inserts an inventory claim in one transaction. A database exclusion constraint rejects overlaps.
3. The payment adapter creates a provider intent outside the database transaction, using a stable idempotency key. Card data stays in the provider's UI/SDK.
4. Verified provider events record authorization. Instant bookings proceed to capture; approval bookings wait for host approval within both hold and authorization deadlines.
5. A successful verified capture event confirms the reservation and retains its inventory claim atomically. A client redirect never confirms payment.
6. Decline, expiry, and capture failure trigger explicit compensation. Keep inventory reserved while capture is in flight. Release only when financial outcome is known; uncertain outcomes enter reconciliation.
7. Cancellation calculates eligible refund from the stored policy. A confirmed cancellation releases inventory, while refund processing tracks its own state and retries independently.
8. After stay completion and the configured eligibility delay, payout processing checks capture, refunds, disputes, verification, and connected-account status before creating a provider transfer.

The system cannot transact atomically with a payment provider. Use persisted operation records, idempotent provider calls, an outbox, retries, and reconciliation to recover between each external call and database commit.

## Security and operations

- Web: same-origin BFF/session cookies with HttpOnly, Secure, SameSite settings; CSRF tokens and origin checks on state changes. Mobile: short-lived access tokens and rotating refresh tokens stored in OS secure storage.
- Store only hashed refresh/reset tokens and hashed passwords (Argon2id). Reuse detection revokes the affected session family. Require administrator MFA and step-up authentication for sensitive finance actions.
- Enforce role, ownership, account status, and resource membership in server-side policies. Public DTOs omit precise private addresses, credentials, and payout identifiers.
- Apply login, reset, search, upload, and checkout limits. Validate upload size, content signature and MIME; quarantine and scan before publication. Use short-lived scoped upload URLs.
- Webhook routes receive raw bytes for signature verification and bypass user session authentication only. Never trust client-supplied prices or payment status.
- Use structured redacted logs, request IDs, append-only audit events, encrypted transport, least-privilege secrets, and database backups with restoration drills.
- Monitor overlap conflicts, hold expiry lag, outbox lag, failed jobs, unprocessed events, capture uncertainty, reconciliation mismatches, and payout failures.
- Socket.IO authorizes every conversation join and message write. REST persistence is authoritative; clients reconnect with a message cursor.
- CI gates: types, lint, unit tests, database integration tests, API end-to-end tests, migrations, dependency/security checks, and build artifacts. Deployment runs migrations as a dedicated job before rolling application updates.

Production readiness remains unverified until implementation and the Stage 9 acceptance gates are complete.
