# Admin dashboard

Open http://127.0.0.1:3000/admin and sign in with an administrator account. The expanded [Super Admin blueprint guide](super-admin-blueprint.md) covers agencies, document verification, integrations, CMS, reports, delegated access and MFA.

## Itineraries

Select **Itineraries → Create itinerary**. Enter a title, summary, destination and optional cover image. Add days and activities with local times, locations, durations and notes. Days and activities can be reordered or removed.

Choose **Public travel itinerary** for the public Trip ideas collection at `/itineraries`. Choose **Booking-specific guest plan** and select a reservation for a private plan. Alternatively, select **Reservations → Create guest itinerary** to preselect the booking.

Save the draft, then select **Publish**. Drafts are visible only to administrators. Published private plans appear under the booking guest's **Trips → Trip itinerary**; other guests and hosts cannot access them. Public plans can be read without signing in. Unpublish before changing a plan's audience or assigned booking. Edit, duplicate, unpublish and archive actions are available on each card. Concurrent edits return a conflict instead of silently overwriting changes.

## Other controls

| Dashboard section | Actions                                                                                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Listings          | Create and edit host-owned listings, upload/remove photos, manage UAE location and room counts, publish, request revision, suspend and archive |
| Calendar          | Block/release dates, inspect reservation claims, add/remove nightly price overrides                                                            |
| People            | Create guest/host/admin accounts, edit profiles and roles, suspend/reactivate, revoke sessions                                                 |
| Reservations      | Approve/decline pending host requests, cancel/refund, complete eligible paid stays, assign itineraries, hold/release payouts                   |
| Payments          | Inspect provider references and states, request reconciliation from stored verified provider events, request eligible refunds                  |
| Payouts           | Inspect transfers, hold/release eligible payments, retry eligible transfers                                                                    |
| Operations        | Inspect durable jobs and retry pending work                                                                                                    |
| Support           | Reply to and resolve support cases                                                                                                             |
| Settings          | Set commission, guest fee and cancellation policy for future quotes                                                                            |
| Audit log         | Inspect records of administrator changes                                                                                                       |

Account changes that affect access revoke existing sessions. An administrator cannot remove their own access or the last active administrator. Hosts retain their role while they own listings. Calendar blocks cannot overlap existing reservations or holds; reservation claims cannot be removed as calendar blocks.

Payment capture, refunds and payouts still follow the provider-backed state machine. The dashboard cannot mark money paid manually. Completed stays require captured payment and a checkout date in the past. Already processing/paid transfers cannot be paused. Provider credentials, storage, email delivery and deployment settings remain environment configuration described in the runbook. Dashboard record lists currently show the latest 100 records (calendar shows up to 500 claims/rates).
