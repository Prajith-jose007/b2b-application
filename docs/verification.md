# Verification record

Verified locally on 2026-10-27 with Node.js 24 and the portable PostgreSQL development profile.

| Check                                              | Result                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Workspace TypeScript checks                        | Passed for API, web, and mobile                                                      |
| Unit tests                                         | 6 passed                                                                             |
| API/database/Socket.IO/finance integration tests   | 15 passed; Redis-only dispatch test skipped locally                                  |
| Fresh database migration sequence                  | All 5 applied; inventory exclusion constraint verified                               |
| Production API and Next.js builds                  | Passed                                                                               |
| Compiled API process                               | Started successfully; readiness and 8-listing collection returned HTTP 200           |
| Browser checks against production Next.js          | All 3 passed: responsive collection/search/map, guest journey, host/admin workspaces |
| Guest browser journey after fixture-cleanup update | Passed                                                                               |
| Expo Android and iOS bundles                       | Both exported successfully, including native Stripe SDK                              |
| npm dependency audit                               | 0 reported vulnerabilities                                                           |

Browser images are generated under `.local/screenshots/` (ignored runtime artifacts): `roam-desktop.png`, `roam-mobile.png`, `roam-host.png`, and `roam-admin.png`.

Integration cases cover overlapping hold attempts, adjacent stays, host-block conflicts, expiry and ownership, idempotent holds/messages/provider events/transfers, cookie-origin checks, password-reset reuse/session revocation, support access, signed webhook handling, payment confirmation boundaries, Socket.IO session revocation, nightly overrides, immutable finance terms, host approval snapshots, and definitive capture-failure inventory release.

Portable PostgreSQL serializes transactions; local competing-request tests do not establish native parallel transaction correctness. Native PostgreSQL/PostGIS and Redis are configured as CI services but the remote CI run has not been executed from this workspace. Docker builds, actual Stripe/S3/Resend operations, simulator/device execution, store submission, load tests, independent security/accessibility review, and production deployment were not verified. See [runbook.md](runbook.md) for remaining release gates.

## Admin listing creation update

Added an administrator-only listing creation endpoint, active-host selection, shared host/admin listing form, and the dashboard Add listing action. TypeScript checks passed; the integration suite passed 16 tests with the Redis-only test skipped. A Chromium test created and published a listing through the admin dashboard, then removed its fixture. Existing ownership and publication workflows are preserved.

## Admin listing editing update

Added the Edit action, prefilled shared form, and administrator-only PATCH endpoint. Editing retains publication status and host ownership, protects active reservation capacity, and audits before/after values. The integration suite passed 17 tests with the Redis-only test skipped; the Chromium admin journey created, published, edited, saved, and reopened a listing to verify persistence.

## Listing photos update

Added multipart image upload for hosts/admins before or after listing creation, real local development storage, S3 server upload support, image decoding/re-encoding, thumbnails, and removal controls. The integration suite passed 18 tests with the Redis-only test skipped. Chromium uploaded photos, removed a cover photo, saved a new listing, added/replaced photos during editing, and reopened it to verify the saved gallery. Invalid content/MIME types, guest/anonymous uploads, files over 10 MB, empty galleries, and invalid local image references are rejected. Live S3 remains unverified.

## UAE locations and room counts update

Added UAE city/neighbourhood suggestions, AED/time-zone defaults for new listings, a saved neighbourhood field, grouped bedroom/bed/bathroom/guest counts, zero-bedroom studio support, and guest filters. Quote displays and financial totals respect currencies; historical reservations and dated rates prevent unsafe currency switches. The integration suite passed 19 tests with the Redis-only test skipped. The Chromium admin journey verified UAE defaults, city pin selection, saved neighbourhoods/counts, studio re-editing, photo management, and AED prices. All 6 migrations applied to a fresh portable PostgreSQL database.

## Admin itineraries and application controls update

Added public and booking-specific itineraries with structured days/activities, cover uploads, draft/publication/archive controls, duplication and optimistic version checks. Private published plans require the booking guest or an administrator; hosts and unrelated guests cannot access them. Added account creation/profile/role/session controls, administrator calendar blocks and nightly rates, reservation approval/decline/completion, payout holds, payment reconciliation from verified events, and eligible job/transfer retries. Mutations are audited; self-demotion, removing the last active administrator, changing an owning host's role, inventory conflicts and unsafe financial transitions are rejected.

Validation: 22 integration tests passed, with the Redis-only test skipped; 6 domain tests passed; all workspace typechecks and API/web production builds passed. Chromium verified the existing listing creation/edit/photo/UAE journey and the new itinerary create/publish/public-view journey. All 7 migrations applied successfully to a fresh portable PostgreSQL database. Provider-backed live operations and production deployment remain unverified. See [admin-dashboard.md](admin-dashboard.md) for usage and current list limits.

## Super Admin blueprint update

Rebuilt the admin workspace with filtered dashboard metrics, currency-specific financial definitions, agency onboarding and inventory assignments, scoped expiring read-only partner credentials, private document review/scanning gates, supported-provider connection registration, CMS pages/banners, delegated domain permissions, optional authenticator MFA, booking CSV exports and paginated audit search. Existing listing, itinerary, reservation, finance and support workflows remain connected.

Validation: 26 integration tests passed, with the Redis-only test skipped; 7 domain tests passed, including the RFC 6238 SHA-1 authenticator vector. All workspace typechecks and API/web production builds passed. Three Chromium journeys passed: listing/photo/UAE editing, itinerary creation/publication, and agency/document/CMS/access management with a mobile-width overflow check. All 9 migrations applied to a fresh portable PostgreSQL database; the inventory exclusion constraint remains verified. The exported contract contains 118 paths. Real provider connection tests, ClamAV execution, production private storage and device MFA UI were not exercised.

The [blueprint implementation guide](super-admin-blueprint.md) records exact capabilities, setup requirements, list limits and remaining advanced modules. Screenshots: `.local/screenshots/super-admin-dashboard.png` and `.local/screenshots/super-admin-mobile.png`. Browser fixtures and uploaded test files were removed after verification.
