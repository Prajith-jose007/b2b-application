# API contracts

> This document is the original design/roadmap. See [the runbook](runbook.md) and [implemented API](runtime-api.md) for current behavior, verification, and remaining release gates.

Base path `/api/v1`. JSON requests and responses; UTC RFC 3339 timestamps, `YYYY-MM-DD` stay dates, UUID identifiers, and integer minor-unit money. Guest count includes all occupants; age-category policies can extend this before implementation. Public listing results expose an approximate location only.

Successful single resources return `{ "data": ... }`; lists return `{ "data": [], "page": { "nextCursor": null, "hasMore": false } }`. Default limit 20, maximum 100. Cursors encode the stable sort key plus ID and are opaque to clients.

Errors use `application/problem+json`: `{ "type": "about:blank", "title": "Dates unavailable", "status": 409, "code": "DATES_UNAVAILABLE", "detail": "The requested stay cannot be held.", "requestId": "..." }`. Validation errors add field paths. Use 400 for invalid input, 401 unauthenticated, 403 unauthorized, 404 missing/inaccessible resources, 409 conflicts, 410 expired quotes, 422 rejected business rules, and 429 rate limits.

All money-changing POST requests and hold creation require `Idempotency-Key`. Scope keys to principal and operation; persist request hash and result. Same key/different body returns 409; same key/body returns the original result. An in-progress operation returns 409 with Retry-After. Provider operations keep stable keys beyond the client response retention period. Initial response cache retention: 24 hours.

## Endpoint inventory

Every endpoint below is planned, not yet implemented. The OpenAPI file specifies the first booking slice; extend it alongside each module.

| Area         | Method and path                                                                  | Access and contract                                                                 |
| ------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Auth         | POST /auth/register, /auth/login                                                 | Public, rate limited; credentials; web session or mobile token response             |
| Auth         | POST /auth/refresh, /auth/logout                                                 | Session/refresh credential; rotation and revocation                                 |
| Auth         | POST /auth/password-reset/request, /auth/password-reset/confirm                  | Public; enumeration-safe request response; one-use token                            |
| Users        | GET/PATCH /users/me                                                              | Current user; editable profile and preferences only                                 |
| Search       | GET /properties                                                                  | Public; destination/bbox, dates, guests, price, amenities, sort, cursor             |
| Properties   | GET /properties/{id}                                                             | Published listing public; owner/admin can inspect draft                             |
| Availability | GET /properties/{id}/availability                                                | Public; bounded date window, availability and restrictions                          |
| Quotes       | POST /quotes                                                                     | Authenticated; propertyId, checkIn, checkOut, guests; returns server price snapshot |
| Holds        | POST /booking-holds                                                              | Guest; quoteId, idempotency key; returns hold, bookingId, expiry                    |
| Payments     | POST /bookings/{id}/payment-intent                                               | Booking guest; provider client token; no card data                                  |
| Bookings     | GET /bookings, /bookings/{id}                                                    | Participant-scoped trip/reservation data                                            |
| Bookings     | POST /bookings/{id}/cancel                                                       | Guest/owning host/admin policy; reason, expectedVersion; refund result pending      |
| Approvals    | POST /host/bookings/{id}/approve, /decline                                       | Owning host; expectedVersion; deadline checked under lock                           |
| Host         | POST /host/onboarding                                                            | Authenticated; apply for host role; verification remains pending                    |
| Host         | POST /host/verification-session                                                  | Host; external provider session; provider result authoritative                      |
| Listings     | GET/POST /host/properties; PATCH /host/properties/{id}                           | Owning host; validated listing fields and expectedVersion                           |
| Listings     | POST /host/properties/{id}/submit                                                | Owning host; completeness checks; enters review                                     |
| Uploads      | POST /host/properties/{id}/uploads; POST /host/properties/{id}/images            | Owning host; scoped upload grant then verified attachment                           |
| Calendar     | GET /host/properties/{id}/calendar                                               | Owning host; bookings, blocks, rates                                                |
| Calendar     | POST /host/properties/{id}/blocks; DELETE /host/properties/{id}/blocks/{blockId} | Owning host; dates; shared inventory constraint                                     |
| Rates        | PUT /host/properties/{id}/nightly-prices                                         | Owning host; bounded nightly overrides; version conflict detection                  |
| Earnings     | GET /host/earnings, /host/payouts                                                | Owning host; totals by currency; cursor pagination                                  |
| Payouts      | POST /host/payout-onboarding                                                     | Host; provider-hosted connected-account onboarding                                  |
| Exports      | POST /host/reports                                                               | Host; asynchronous export; authorized expiring download                             |
| Wishlists    | GET/POST /wishlists; PUT/DELETE /wishlists/{id}/items/{propertyId}               | Wishlist owner                                                                      |
| Messages     | GET/POST /conversations; GET/POST /conversations/{id}/messages                   | Members only; clientMessageId deduplicates sends                                    |
| Reviews      | POST /bookings/{id}/reviews; GET /properties/{id}/reviews                        | Completed-stay guest write; public moderated reads                                  |
| Admin        | GET /admin/metrics, /admin/users, /admin/properties, /admin/bookings             | Admin with granular read permissions                                                |
| Admin        | POST /admin/hosts/{id}/review, /admin/properties/{id}/review                     | Moderator; approve/revise/suspend, reason, version; audit                           |
| Admin        | GET /admin/payments, /admin/refunds, /admin/payouts                              | Finance permission; redacted provider references                                    |
| Admin        | POST /admin/payments/{id}/refunds                                                | Finance step-up; amount, reason; idempotent provider operation                      |
| Admin        | GET/POST /admin/commission-rules, /admin/cancellation-policies                   | Versioned settings; never rewrite existing snapshots                                |
| Support      | POST /support/tickets; GET/PATCH /admin/support/tickets/{id}                     | Requester creation; authorized support management                                   |
| Admin        | GET /admin/audit-logs; POST /admin/reports                                       | Audit/report permission; exports are scoped and audited                             |
| Webhooks     | POST /webhooks/payments/{provider}                                               | Raw-body provider signature; persisted unique event; no session required            |
| Operations   | GET /health/live, /health/ready                                                  | Minimal health responses; readiness checks critical dependencies                    |

## Critical examples

```json
{
  "propertyId": "7be03d43-24ac-4d12-9c60-97d2e1985182",
  "checkIn": "2027-02-10",
  "checkOut": "2027-02-13",
  "guests": 2
}
```

A quote response includes `id`, `expiresAt`, `currency`, `nights`, `nightlySubtotalMinor`, `cleaningFeeMinor`, `serviceFeeMinor`, `taxMinor`, `totalMinor`, and `cancellationPolicyVersion`. Total is the sum of those components. Hold creation consumes only `quoteId`; it never accepts client totals. If listing/rate/policy changes invalidate the quote, return `QUOTE_CHANGED` with a replacement-quote action; never silently charge a different amount.

Payment intent creation returns a short-lived provider client token and the booking's current state. It does not return a confirmation guarantee. Clients poll GET booking or receive an authenticated `booking.updated` event after server processing.

Webhooks return 2xx after durable event receipt, including duplicate delivery. Invalid signatures return 400. Temporary storage failures return 503 for provider retry. Unknown but valid event types are stored and ignored safely. Workers process events with idempotent journal and state updates.

## Real-time events

Socket.IO namespace `/messages`: authenticate handshake, authorize joins server-side, and revalidate membership on writes. `message.send` carries conversationId, clientMessageId, body; acknowledgement includes persisted message ID. `message.created` emits only to members. `booking.updated` emits only to reservation participants. Reconnect fetches persisted messages after a cursor; events contain no payment secrets.
