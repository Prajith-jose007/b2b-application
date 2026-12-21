# Configuration and release runbook

## Local profile

`npm run setup` preserves an existing `.env`; otherwise it writes a mode-0600 file containing a randomly generated local database password. `npm run db:local` starts PGlite with `btree_gist`, applies ordered migrations, and exposes a loopback-only development socket. This socket deliberately has no authentication; never expose it to a LAN or use it for production. Native PostGIS is enabled conditionally by the stay-rule migration when the extension is available. Portable local PostgreSQL does not include PostGIS.

Do not run `prisma db push`: it does not preserve custom exclusion constraints and triggers. Use committed migrations. The portable profile applies SQL itself through `local_migrations`; native PostgreSQL uses Prisma's `_prisma_migrations`. Do not use both migration managers against one database. For pending local PGlite migrations, stop the running `npm run db:local` process and restart it; never baseline or reset the database to resolve P3005. To move between profiles, use separate data volumes and explicit database URLs.

The implementation uses one rentable unit per property, AED/USD pricing, a 12% guest service fee, a default 10% host commission, and a default 24-hour full-refund cutoff measured before the UTC stay date. Tax is currently zero. Administrators can change commission and cancellation hours for future quotes; old quote and earnings snapshots remain unchanged. Quotes last 10 minutes, unpaid holds last 15 minutes, approval requests last up to 24 hours. Provider authorization windows must support that approval period. These defaults need market-specific review before real bookings.

## Payments and payouts

Configure `PAYMENT_SECRET_KEY`, `PAYMENT_PUBLISHABLE_KEY`, and `PAYMENT_WEBHOOK_SECRET` with Stripe test values. Point the Stripe CLI/test webhook to `/api/v1/webhooks/payments/stripe`. Subscribe to payment-intent events. The API stores events durably and workers retrieve authoritative provider state; signature validation occurs before persistence. Redirects never confirm reservations. No card data enters the API.

Capture and cancellation operations use stable provider keys. Pending refunds are retrieved again on retry rather than trusting a cached initial provider response. Duplicate provider events and journal writes are deduplicated. Jobs persist error/attempt metadata and retry with backoff. Monitor overdue jobs and unprocessed events; finance operations require reconciliation before launch.

For host onboarding, also configure `PAYMENT_HOST_COUNTRY`, `PAYMENT_ONBOARDING_RETURN_URL`, and `PAYMENT_ONBOARDING_REFRESH_URL`. Return/refresh URLs should point to the deployed host earnings workspace. Onboarding uses Stripe-hosted Express account collection. Host transfer eligibility requires a completed stay, the configured `PAYOUT_DELAY_DAYS` (default 2, minimum 1), captured funds, no refunds or open reservation support cases, an active host, and provider-enabled transfers/payouts. Before transfer, the charge is rechecked for disputes and refunds. A transfer to a connected account is not a verified bank disbursement; bank settlement remains provider-managed.

Payouts and refunds cannot be transacted atomically with the provider. Provider idempotency protects retries, and persisted jobs/journals recover process crashes. Late captures on terminated reservations are refunded rather than confirmed. A reservation in transfer processing cannot be cancelled through ordinary refund flows. Post-transfer dispute recovery, external dashboard refund reconciliation, reserves, tax reporting, and full bank-payout reconciliation still require production integration work.

The automated suite uses clearly scoped provider test doubles and locally signed test events. It does not claim live Stripe sandbox charges or transfers have succeeded. Credentials were not supplied.

## Photo storage

The listing editor supports device file uploads, URL entry, thumbnails, and removing individual photos. Photos are staged until the listing is saved. Saving is blocked without at least one photo and listings allow at most 12. Removing a photo unlinks it from that listing; it does not delete a shared or externally hosted object. Cancelled uploads and removed objects require a retention/garbage-collection policy before production.

`POST /api/v1/media/images` accepts one multipart `file` for a host or administrator, including before listing creation. The API enforces a 10 MB limit, allowed MIME types, matching signatures, successful image decoding, a 25-megapixel input limit, and still JPEG/PNG/WebP only. It rotates, bounds dimensions to 2400×1800 without enlargement, strips metadata, and re-encodes WebP. Upload requests have a separate process-local 20-per-minute IP bucket. Apply shared production rate limits at the ingress as well.

With `MEDIA_STORAGE=auto` (development default), configured S3 is used; otherwise development uses ignored `.local/media/` files. `MEDIA_STORAGE=local` explicitly selects disk storage, including in production for a single VPS. The API must run with a stable working directory and write access to `.local/media/`; persist and back up this directory across deploys. Local file names are server-generated UUIDs, and the public image route validates exact file names and serves only WebP. Do not use local storage across multiple API instances or ephemeral containers; use S3 for those deployments. The mobile client resolves local image paths against its configured API origin.

For production, either set `MEDIA_STORAGE=local` for a single VPS and ensure `.local/media/` is persistent and writable by the API process, or set `MEDIA_STORAGE=s3` and configure `S3_ENDPOINT` if needed, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and an HTTPS `S3_PUBLIC_BASE_URL`. Private verification documents still require `S3_PRIVATE_BUCKET` and the configured malware scanner. The server re-encodes uploaded photos as WebP and, for S3, stores them under `listing-photos/{uploaderId}/`; restrict bucket access accordingly and deliver through the configured HTTPS CDN. This server-side upload path does not need browser-to-bucket CORS.

The earlier host-only signed-upload endpoints remain available for compatible clients under `properties/{propertyId}/`. Those browser-to-S3 PUT grants require bucket CORS, last five minutes, and check ownership/content signatures before attachment. The listing editor now uses the staged, decoded server upload path. Host edits require moderation; administrator edits retain the current publication status. Complete lifecycle cleanup, private delivery/retention policy, and production storage verification before release.

## Email

`EMAIL_PROVIDER_API_KEY` is a Resend key; `EMAIL_FROM` must be a verified sender. Reset tokens are single use, hashed at rest, expire after 30 minutes, and revoke all sessions when used. The public response returns before account lookup/delivery to reduce enumeration timing differences. Tokens and reset links are not logged. A booking hold creates a short welcome message without room or access details. Once confirmed, the app sends a booking confirmation, while email and configured WhatsApp send the host's booking welcome wording. The WhatsApp booking welcome template variables are guest name and the property's location/address, in that order; the provider template must be approved with those placeholders. One day before check-in, the guest receives a location and map-pin message. Its separate approved WhatsApp template variables are guest name, location label, address, and map URL. The check-in-day WhatsApp template is sent at 06:00 in the property's local timezone (on the first worker poll at or after that time). Its variables are guest name, apartment/room number, block/floor/door details, booking-specific lockbox code, Wi-Fi network, and Wi-Fi password. Admins enter apartment and block/floor/door details and Wi-Fi values in the listing's Guest check-in guide. The guest's checkout submission sends a thank-you and review prompt in the app. Configure `TWILIO_WHATSAPP_CONTENT_SID`, `TWILIO_WHATSAPP_DAY_BEFORE_CONTENT_SID`, and `TWILIO_WHATSAPP_CHECKIN_CONTENT_SID` with approved templates matching the variable contracts in `.env.example`; delivery retries while provider calls fail.

Use this body for the approved check-in-day WhatsApp template; keep the placeholders in this order:

```text
Good Morning {{1}}
Please use these self check in details when you are arrive at check in time.

You're apartment
{{2}}

It's in block {{3}}

Self check in
Keylock code - {{4}}

WiFi network name - {{5}}
Password {{6}}

If you have any further questions please don't hesitate to call 0791497065 on arrival.

Warm regards
```

Here `{{2}}` is the apartment/room number, `{{3}}` is the block/floor/door description, and `{{4}}` is the booking's generated lockbox code (not a fixed sample code). The Wi-Fi fields come from the property's admin listing settings.

### Airbnb calendar and Gmail reservations

Add an Airbnb listing room URL or official Airbnb embed and that listing's exported `.ics` URL under **Admin → Calendar → Airbnb calendar & reviews**. These are separate settings: a listing/embed URL controls the optional public Airbnb review/listing preview; only an iCal URL imports booked/blocked dates. Roam's outbound feed is shown in the same settings and can be pasted into Airbnb's calendar import screen. It exports confirmed Roam bookings and manual blocks. An exported token is private: rotate the feed connection if it is disclosed.

Use a stable random `AIRBNB_CALENDAR_ENCRYPTION_KEY` (32+ characters) in production. Imported URLs are encrypted; error logs do not include feed URLs. Configure the redirect-safe iCal fetcher only for Airbnb HTTPS hosts. Calendar sync and Gmail polling run every 30 minutes. `REDIS_URL` enables the BullMQ recurring scheduler across API replicas. Without Redis, the in-process fallback requires a single API instance; per-property database leases prevent overlapping calendar fetches. A sync failure keeps the last successfully imported dates. Airbnb iCal exports contain occupied/blocked dates, not guest identity, payment, or reliable reservation status; iCal claims are kept generic and separate from local bookings.

Gmail import is optional. Set `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, and a random `GOOGLE_OAUTH_STATE_SECRET` (32+ characters). Register the exact callback URL with a Google OAuth Web client, enable the Gmail API, and request only the readonly scope. For local development, the callback defaults to `http://localhost:4000/api/v1/admin/booking-email/oauth/callback`; production callback URLs must use HTTPS. An administrator connects an inbox from the calendar settings and can choose a historical window up to 10 years. Refresh credentials are encrypted at rest. Emails are only imported when Gmail's authentication headers verify Airbnb's sender domain; unknown or incomplete messages stay in the admin review list. The parser is format-dependent, so review the first imports and map them to the correct existing property. Reservation email data is private to the admin API and is not rendered on public property pages.

Airbnb's public iCal feed cannot populate guest names or photos, and the approved Airbnb Homes API is not configured here. Gmail imports and iCal feeds create external inventory claims, not full local `Booking` records, so payment, payouts, and booking-specific guest messages are not generated for Airbnb reservations. External stays appear in the daily occupancy counts, can create an idempotent one-day-before checkout cleaning task, and can be selected when starting an admin inspection. Cleaner notification still requires an assigned staff account and the configured mail provider. These claims are deliberately generic in public availability responses. Gmail is heuristic/template-dependent; inspect imports before relying on extracted amounts or identity, and use manual review when parsing or property mapping is uncertain. The official embed displays only what Airbnb exposes in its embed widget; no scraping or undocumented API is used.

## Jobs and real-time delivery

Every finance action has a durable `Job` row. Without Redis the API process polls these records. With `REDIS_URL`, BullMQ delivers job IDs to consumers; database compare-and-set claims still guard execution, and database execution remains available during dispatch failure. A lease older than two minutes can be reclaimed; provider operation keys make repeated delivery safe. Production workers need operational timeouts/heartbeats tuned to measured provider behavior.

The initial deployment supports one API instance for Socket.IO room delivery. Before scaling API replicas, add a Redis Socket.IO adapter and shared rate limiting. Current request throttling is process-local; deploy upstream limits as well. REST persistence is authoritative. Sessions and membership are checked at handshake/join, and session validity is checked before live message publication. Native tokens are opaque revocable seven-day sessions in OS secure storage, rather than JWT access/refresh pairs.

## Deployment

Use Node.js 24. Before deployment, set production secrets in the hosting provider’s secret manager and run `npm run release:preflight` in the release environment. The preflight checks that production URLs, native PostgreSQL with TLS, live Stripe keys, S3 public/private storage, malware scanning, email, WhatsApp, MFA encryption, and calendar encryption are configured; it never prints secret values. It does not contact providers or mutate the database.

Build with `npm ci`, `npm run db:generate`, `npm run typecheck`, and `npm run build`. Run native migrations as a dedicated deployment job after taking a database backup. Start `npm run start -w @rental/api` and `npm run start -w @rental/web` as separate services; set API `HOST=0.0.0.0` inside containers. Terminate TLS at the ingress, route `/api/` to the API including Socket.IO upgrades, and route other traffic to Next.js. Set `WEB_ORIGIN` to exact HTTPS origins and `API_ORIGIN` to the internal API URL at build/runtime as appropriate. Production cookies are Secure/HttpOnly/SameSite=Lax; browser mutation origins are checked.

The Dockerfile is supplied but was not executed locally because Docker is unavailable. CI is configured, not claimed to have run on GitHub. Complete native-PostgreSQL concurrency tests, real Redis dispatch tests, Stripe/S3/email sandbox exercises, administrator MFA/step-up authorization, independent security/accessibility review, load tests, database backup/restore drills, metrics/alerts, jurisdiction-specific privacy/retention, device tests, and app-store signing before a production release. Social sign-in is optional and not implemented. The web UI uses Tailwind plus original shared components rather than an installed shadcn component registry.

Never seed development accounts in production. The seed and local password utility refuse `NODE_ENV=production`. Use an audited administration provisioning process for live accounts.

New UAE listings default to AED and Asia/Dubai in the editor. Neighbourhoods and bedroom/bed/bathroom counts are documented in [uae-locations.md](uae-locations.md). Existing catalogue data is preserved; no currency conversion or automatic re-pricing is performed.
