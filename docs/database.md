# Database architecture

> This document is the original design/roadmap. See [the runbook](runbook.md) and [implemented API](runtime-api.md) for current behavior, verification, and remaining release gates.

Use UUID primary keys, `timestamptz` for instants, `date` for local stay nights, and integer minor units for money. Every monetary record includes an ISO currency code. Never calculate prices with binary floating point. Check-in is inclusive and check-out exclusive: `[check_in, check_out)`.

## Entity relationships

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : holds
  ROLES ||--o{ USER_ROLES : grants
  USERS ||--o{ SESSIONS : authenticates
  USERS ||--o{ HOST_PROFILES : verifies
  USERS ||--o{ PROPERTIES : owns
  PROPERTIES ||--o{ PROPERTY_IMAGES : contains
  PROPERTIES ||--o{ PROPERTY_AMENITIES : offers
  AMENITIES ||--o{ PROPERTY_AMENITIES : classifies
  PROPERTIES ||--o{ AVAILABILITY_BLOCKS : blocks
  PROPERTIES ||--o{ NIGHTLY_PRICES : overrides
  PROPERTIES ||--o{ QUOTES : prices
  PROPERTIES ||--o{ INVENTORY_CLAIMS : reserves
  QUOTES ||--o| BOOKING_HOLDS : accepted_as
  BOOKING_HOLDS ||--o| BOOKINGS : becomes
  USERS ||--o{ BOOKINGS : makes
  PROPERTIES ||--o{ BOOKINGS : receives
  BOOKINGS ||--o{ PAYMENTS : charges
  PAYMENTS ||--o{ REFUNDS : refunds
  PAYMENTS ||--o{ PROVIDER_EVENTS : receives
  BOOKINGS ||--o{ PAYOUTS : earns
  BOOKINGS ||--o{ COMMISSIONS : allocates
  BOOKINGS ||--o{ REVIEWS : verifies
  USERS ||--o{ WISHLISTS : creates
  WISHLISTS ||--o{ WISHLIST_ITEMS : contains
  PROPERTIES ||--o{ WISHLIST_ITEMS : saved
  CONVERSATIONS ||--o{ CONVERSATION_PARTICIPANTS : includes
  USERS ||--o{ CONVERSATION_PARTICIPANTS : joins
  CONVERSATIONS ||--o{ MESSAGES : contains
  USERS ||--o{ MESSAGES : sends
  USERS ||--o{ SUPPORT_TICKETS : opens
  USERS ||--o{ AUDIT_LOGS : acts
  PAYMENTS ||--o{ LEDGER_ENTRIES : posts
```

## Table specification

| Tables                                             | Key fields and constraints                                                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| users, roles, user_roles                           | Unique normalized email; password_hash; account_status; unique role name and user/role pair                                                                        |
| sessions, password_reset_tokens                    | user_id; unique token_hash; family_id; expires_at; revoked_at; consumed_at for one-use resets                                                                      |
| host_profiles                                      | Unique user_id; verification_status; provider account reference; onboarding status                                                                                 |
| properties                                         | host_id; title; description; type; status; address; geography(Point,4326); timezone; currency; base_nightly_minor; capacity; min/max nights; booking_mode; version |
| property_images                                    | property_id; object_key; sort_order; moderation_status; alt_text                                                                                                   |
| amenities, property_amenities                      | Unique amenity code; unique property/amenity pair                                                                                                                  |
| availability_blocks                                | property_id; start_date; end_date; reason; corresponding inventory claim                                                                                           |
| nightly_prices                                     | Unique property_id/night; amount_minor; min_stay override                                                                                                          |
| cancellation_policies                              | Versioned immutable rules with effective dates; listing selects version                                                                                            |
| quotes                                             | property_id; guest_id; dates; guest_count; itemized nightly/fee/tax snapshot; currency; policy snapshot; expires_at; listing version                               |
| booking_holds                                      | Unique quote_id; guest_id; property_id; expires_at; approval_deadline; state; provider authorization deadline                                                      |
| inventory_claims                                   | property_id; date range; kind HOLD/BOOKING/BLOCK; active; unique hold/booking/block association                                                                    |
| bookings                                           | Unique hold_id; guest_id; host_id snapshot; property_id; dates; state; price and policy snapshots; version; cancellation reason                                    |
| payments                                           | booking/hold reference; provider; unique provider_intent_id; amount_minor; currency; state; captured/refunded amounts                                              |
| provider_events                                    | Unique provider/event_id; payload hash; received_at; processed_at; processing error; provider object reference, optional payment_id                                |
| payment_operations                                 | Unique operation key; intent/capture/void/refund/transfer kind; request hash; state; provider reference; retry metadata                                            |
| refunds                                            | payment_id; amount_minor; reason; state; unique provider_refund_id and operation key                                                                               |
| commissions                                        | booking_id; versioned rule snapshot; amount_minor; currency; unique booking/rule allocation                                                                        |
| payouts                                            | booking_id; host_id; amount_minor; currency; eligible_at; state; unique provider_transfer_id; operation key                                                        |
| ledger_transactions, ledger_entries                | Immutable balanced journal; transaction_id; account; currency; debit/credit minor amounts; unique source event                                                     |
| reviews                                            | booking_id; author_id; property_id; rating 1–5; text; moderation state; unique booking/author                                                                      |
| wishlists, wishlist_items                          | owner_id; name; unique wishlist/property pair                                                                                                                      |
| conversations, conversation_participants, messages | Optional booking_id; unique conversation/user membership; sender_id; body; created_at; unique sender/client_message_id                                             |
| support_tickets, disputes                          | requester_id; booking/payment references; assignee; state; provider dispute reference                                                                              |
| audit_logs                                         | actor_id; action; resource_type/id; timestamp; redacted before/after; request_id                                                                                   |
| idempotency_keys                                   | Unique principal/route/key; request hash; response/status; expiry; in-progress lease                                                                               |
| outbox_events                                      | Aggregate id/version; event type; payload; created_at; dispatched_at; attempts                                                                                     |

## Inventory invariant

The following is the design for a Stage 2 custom SQL migration, not an applied migration. Prisma alone cannot express the exclusion constraint. Enable PostGIS and `btree_gist` in a deployment with extension privileges.

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Apply after inventory_claims is created by the baseline migration.
ALTER TABLE inventory_claims
  ADD CONSTRAINT valid_claim_dates CHECK (check_out > check_in),
  ADD CONSTRAINT no_overlapping_inventory EXCLUDE USING gist (
    property_id WITH =,
    daterange(check_in, check_out, '[)') WITH &&
  ) WHERE (active);
```

Every hold, confirmed booking, and manual calendar block uses this same table. Availability-block and booking tables must never create independent occupancy paths. Hold conversion updates the existing claim rather than introducing a competing claim. Add foreign keys and checks ensuring exactly one owner reference, matching claim kind, and matching property/dates; implement cross-table consistency through the service transaction plus database triggers where needed.

Hold expiry is explicit: a worker marks claims inactive; the booking write path also expires eligible claims under the same property row lock. Do not use `now()` in a partial-index predicate. A delayed expiry job may temporarily reduce availability but must never permit overlapping reservations. Never expire a claim with an unresolved capture operation. Block listing edits that would violate active reservations.

Take `SELECT ... FOR UPDATE` on the property row for every inventory mutation; recheck restrictions inside the transaction. Use a stable lock order for multi-record operations and retry deadlocks with a bounded policy. Translate exclusion violations into HTTP 409. Search and quotes do not guarantee reservation inventory until the hold commits.

## State machines

- Hold: `ACTIVE → AWAITING_APPROVAL | CAPTURE_PENDING | EXPIRED | RELEASED`; approval can transition to capture pending or release. Capture pending transitions to converted only after verified capture, or release after a definitive failure/void. Uncertain results require reconciliation.
- Booking: `PENDING_PAYMENT → PENDING_APPROVAL | CONFIRMED | FAILED | EXPIRED`; pending approval can proceed to pending payment on approval or become declined/expired. `CONFIRMED → CANCELLED | COMPLETED`. Pending states retain inventory until safe release. A booking row is created with the hold so payment references are stable.
- Payment: `CREATED → REQUIRES_ACTION | AUTHORIZED | FAILED`; authorized becomes capture pending or void pending; verified outcomes become captured/voided. Captured funds support partial/full refunds tracked separately. Provider-specific transitions are mapped in the adapter.
- Refund: `REQUESTED → PROCESSING → SUCCEEDED | FAILED`; retries reuse the same operation key.
- Payout: `HELD → ELIGIBLE → PROCESSING → PAID | FAILED`; disputes or refunds can suspend eligibility; post-transfer recovery is an explicit provider operation.
- Listing: `DRAFT → SUBMITTED → APPROVED | REVISION_REQUESTED`; approved publishes only for verified active hosts. Moderators can suspend published listings; historic bookings remain accessible.

Enforce transitions through conditional updates using expected state/version and write audit/outbox records in the same transaction. Ignore duplicate events, and reconcile out-of-order events against the provider's authoritative object before applying a state change. Bookings with captured funds cannot simply expire.

## Index and integrity plan

Index every high-traffic foreign key; properties(status, location GiST), nightly_prices(property_id, night), claims(property_id), holds(state, expires_at), bookings(guest_id, check_in), bookings(host_id, check_in), messages(conversation_id, created_at, id), outbox(dispatched_at, created_at), and provider_events(processed_at, received_at). Search uses stable pagination and bounded map regions.

Check nonnegative monetary values, positive guest counts, valid date ranges, and valid rating bounds. Validate refund totals under a payment row lock. Ledger writes must balance per currency inside one transaction. Preserve financial and booking history using restrictive deletes and user anonymization rather than cascading deletion. Define retention and jurisdiction-specific privacy rules before launch.
