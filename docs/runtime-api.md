# Implemented v1 API

The running Swagger UI is `/api/docs`; `npm run api:export` refreshes [openapi.json](openapi.json). The original [api.md](api.md) is a roadmap and includes routes not yet implemented. Generated OpenAPI lists implemented routes with the primary Zod request schemas. The shared client is handwritten and typed; code generation from the complete response schemas remains future work.

Base path `/api/v1`. Responses use `{data: resource}`; property lists add `{page: {nextCursor, hasMore}}`. Dates are ISO date strings (database DATE values serialize at UTC midnight); stay intervals are check-in inclusive/check-out exclusive. Money fields are integer minor units with a currency. Errors use `application/problem+json`, `status`, `code`, `detail`, and `requestId`; pre-controller rate/origin errors use the same basic JSON fields without a request ID.

Web authentication uses an HttpOnly `roam_session` cookie. Native `/auth/mobile/login` and `/auth/mobile/register` return `{data:{user,token}}`; send the opaque token in `Authorization: Bearer ...`. `/auth/me` returns the current public profile. Logout invalidates the current session. Cookie-authenticated writes require an allowed Origin; mobile bearer requests do not.

## Guest booking contract

```json
POST /quotes
{"propertyId":"11111111-1111-4111-8111-111111111111","checkIn":"2027-02-10","checkOut":"2027-02-13","guests":2}
```

Returns `id`, `propertyId`, `checkIn`, `checkOut`, `guests`, `nights`, `subtotal`, `cleaningFee`, `serviceFee`, `tax`, `total`, `hostNet`, `commissionBps`, `cancellationHours`, `bookingMode`, `currency`, `policy`, and `expiresAt`. Price/cancellation/mode snapshots are honored for the quote validity period. Listing publication/host status and inventory are checked again while holding dates. Quotes are not inventory guarantees.

```text
POST /booking-holds
Idempotency-Key: <16–128 character unique key>
Body: {"quoteId":"<quote UUID>"}
```

Returns a Booking whose `id` is used for all subsequent routes, `state=PENDING_PAYMENT`, a 15-minute `expiresAt`, and associated property data. The implementation represents a temporary hold as a pending Booking plus an InventoryClaim; there is no separate BookingHold table. Same user/key/body replays the same booking; a changed body conflicts.

`POST /bookings/{id}/payment-intent` accepts no monetary fields and returns `clientSecret` and `publishableKey` for Stripe Elements/PaymentSheet. Repeated calls use a stable intent key. Missing payment configuration returns 503 and does not confirm a stay. Raw-body signed events arrive at `POST /webhooks/payments/stripe`. `GET /bookings` and `GET /bookings/{id}` show actual server state. `POST /bookings/{id}/cancel` is naturally idempotent after cancellation and schedules void/refund jobs as appropriate. Financial operation keys derive from persisted payment IDs; an arbitrary client idempotency key is required only for hold creation in this version.

Host approval uses `POST /host/bookings/{id}/approve` or `/decline` after authorization. Approval alone does not confirm payment. `/bookings/{id}/reviews` accepts `{rating,body}` only for completed stays and only once per author/booking.

## Search and host management

`GET /properties` supports `search`, `category`, `guests`, `maxPrice` (minor units), `checkIn`, `checkOut`, `sort` (`recommended`, `price-asc`, `price-desc`), `cursor`, and `limit` (1–100, default 24). Sort keys include ID for deterministic cursor order. Availability is advisory until a hold commits. Public listings and locations are sample data; precise private-address collection is not part of this initial implementation.

`POST /host/onboarding` upgrades a guest to host; it never grants administration rights. `GET/POST /host/properties` and `PATCH /host/properties/{id}` manage owned listings. New/edited listings enter SUBMITTED for administrator moderation. The shared ListingInput schema is in Swagger. Nightly prices and cleaning fees are minor units. `minNights` and `maxNights` default to 1 and 90.

`POST /host/properties/{id}/blocks` accepts `{checkIn,checkOut,reason}`; GET lists blocks and DELETE `.../blocks/{blockId}` releases one. `PUT /host/properties/{id}/nightly-prices` accepts `{night,amount}`; GET lists future overrides. `/uploads` accepts `{contentType,size}` and returns a signed PUT URL/key; `/images` accepts `{key}` and attaches a verified object. Host payout onboarding returns a real provider URL when configured. `/host/earnings` returns earned/paid totals and transfer records.

## Communication, support, and administration

`GET /wishlists`, `PUT /wishlists/{propertyId}`, and DELETE the same route persist favorites. `/conversations` lists participant conversations; `/conversations/{id}/messages` GET/POST reads/sends messages with `{body,clientMessageId}`. Socket.IO namespace `/messages`, transport path `/api/socket.io`, accepts `conversation.join` with a conversation UUID and emits `message.created` with a conversationId. REST writes provide deduplication and validation.

`PATCH /users/me` updates `{name}`. `/support/tickets` GET/POST reads/creates private cases. Administrator routes include metrics, users/status, properties/review, bookings/refund, payments, payouts, support tickets/replies, audit logs, jobs, and settings. `PUT /admin/settings` accepts `{commissionBps,cancellationHours}` and audits the update; basis points are 0–5000 and hours 0–720. Admin refund requests delegate to the reservation cancellation state machine and cannot bypass an in-flight/paid host transfer.

Administrators can create listings directly: `GET /admin/hosts` lists active host accounts; `POST /admin/properties` accepts the ListingInput fields plus `hostId`. The owner must be an active HOST. Creation enters SUBMITTED, records a LISTING_CREATED audit event, and uses the existing moderation route to publish. The admin dashboard provides an Add listing form for this workflow.

`PATCH /admin/properties/{id}` updates listing fields using the same body as admin creation. The existing host ID is required and cannot change. Admin edits retain the current publication status, reject capacity reductions below an active reservation, and record before/after audit snapshots. Existing reservation price and earnings snapshots remain unchanged.

Photos: `POST /media/images` accepts a multipart `file` from HOST or ADMIN and returns `{data:{url}}`. Uploads are staged; send the returned URL in the listing's `images` array when saving. Use a smaller array to remove photos; an empty array is rejected. Local development images are served by public `GET /media/images/{name}` and only that exact internal URL pattern or HTTPS images are accepted in listing validation. SVG, animation, invalid content, oversized files, and guest uploads are rejected.

UAE/counts: ListingInput accepts optional `area` (up to 100 characters) and `currency` (`AED` or `USD`). Omitting these on an update preserves saved values; new API-created rows use database defaults unless specified. The web editor defaults new UAE listings to AED and Asia/Dubai. `GET /properties` supports `country`, `currency`, `bedrooms`, `beds`, and `bathrooms`; neighbourhoods participate in `search`. Bedroom 0 is an exact studio match; positive room counts are minimums. Price filters/sorts require a currency. Host earnings add `totalsByCurrency`; admin metrics add `grossVolumes`. Existing USD-only fields remain for compatibility. Currency changes are rejected once reservations or date-specific rates exist.
