# Super Admin blueprint implementation

The supplied `Property_Rental_Super_Admin_Dashboard_Blueprint.docx` was used as the product specification. Its embedded AI prompt is reference material, not a separate instruction to publish, contact providers, or replace the existing application stack.

Open **http://127.0.0.1:3000/admin/login** with an existing administrator account, or open **/admin** and follow its administrator sign-in link. The migration preserves all existing users and listings. Administrators without a delegated profile retain Super Admin access.

## Dashboard and navigation

The responsive control center includes Dashboard, Properties, Itineraries, Calendar, Users & hosts, Agents & agencies, Documents, Reservations, Payments, Payouts, API integration hub, CMS & communications, Reports, Audit log, Security, Access & roles, General settings, Pricing & policies, Operations and Support.

Dashboard filters use booking creation dates (inclusive start/end), city, property and agency inventory. Financial totals remain separated by currency. Definitions are visible beneath the cards. Agency filtering means properties currently assigned to that agency, not historical agency booking attribution. Accounts, compliance and system counts are explicitly platform-wide; today's arrivals/departures use UTC dates. Reservation activity shows the latest 30 days with activity. Empty data is shown without invented bookings or revenue.

## Agencies

1. Add an agency with business/contact details, license, percentage commission and property assignments.
2. Configure required document types for agencies under Documents. Requirements can apply globally or to a specific country.
3. Upload and verify current documentation, then approve the agency with a review note. A license number and current approved, scanned required documents are checked on approval.
4. Enable agency API access and issue an expiring credential. Its secret appears once; the database stores only its SHA-256 hash. Revocation, agency suspension, expiry, disabling access and missing current verification prevent API access.

Supported partner capabilities are currently read-only:

- `GET /api/v1/partner/properties`, scope `properties:read`
- `GET /api/v1/partner/properties/:id/availability?checkIn=YYYY-MM-DD&checkOut=YYYY-MM-DD`, scope `availability:read`

Use `Authorization: Bearer <one-time-secret>`. Only assigned published properties are returned. Availability omits guest details and is informational; it does not reserve inventory. Each credential is limited to 60 requests/minute within one API process. Horizontal deployments require a shared rate-limit store.

Percentage commission and payment terms are recorded and audited. They do not yet generate agency commission ledger entries. Partner booking/quote/cancellation APIs, agency membership portals, tier/fixed commissions, credit accounting, region/rate-plan allocation and booking limits remain future modules; unsupported credential scopes cannot be issued.

## Private document center

Configure document types, upload PDF/JPEG/PNG files (10 MB maximum), review pending submissions, reject with a reason, and inspect expired documents. Files are kept separate from public listing photos. Authenticated attachment downloads are audited, disable caching, and never return storage keys in the document list. Images are validated and re-encoded. Submissions remain separate records; review/scan changes use version checks and an audit trail.

Local development stages files in `.local/private-documents` with owner-only file permissions. With no scanner, submissions are `UNSCANNED` and cannot be approved. Set `DOCUMENT_SCANNER=clamdscan`, install/configure a working ClamAV daemon/client accessible by the API process, then use **Scan document** on staged submissions. A clean scan is required for approval. Failed scans reject/quarantine the submission. Expired documents cannot be approved. Production upload additionally requires `S3_PRIVATE_BUCKET` and a working scanner; configuration failures reject the upload.

S3 private storage uses the existing region/endpoint/credential variables and server-side encryption. Do not configure a public bucket policy for verification documents. Keep local private files out of static web roots and backups accessible only to operators.

Automated expiry email reminders, retention/deletion schedules, owner self-service uploads and formal linked document-version histories are not implemented. These policies must be specified before production retention automation is enabled.

## Integration hub

Registered adapters are Stripe payments, Resend email and private S3 storage. The provider catalog shows only environment-variable names and configured/missing indicators. It never reveals credential values. Browser-supplied URLs, scripts and custom protocols are rejected. Configure credentials through the server's secret/environment service:

| Adapter    | Secret/configuration references                                                           |
| ---------- | ----------------------------------------------------------------------------------------- |
| Stripe     | `PAYMENT_SECRET_KEY`, `PAYMENT_WEBHOOK_SECRET`                                            |
| Resend     | `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM`                                                    |
| Private S3 | `S3_PRIVATE_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, existing region/endpoint |

Connection tests make real bounded requests: Stripe balance retrieval, Resend domain access, or S3 bucket access. Stripe checks that the selected sandbox/production label matches its key type. Configuration edits invalidate readiness. Marking a registration ready requires a successful test within one hour. Errors are normalized rather than exposing provider response bodies or secrets.

Registration readiness is a setup registry. It does not reconfigure or stop the existing settlement workers. Existing payment, webhook, storage and email operations continue using environment configuration. Per-instance secret-vault entry/rotation, OAuth setup, field mapping, arbitrary provider adapters, runtime failover and continuous uptime probes remain future work. A successful connection test is not proof of signed webhook delivery; webhook verification remains in the existing payment processor.

## Access and MFA

Create named admin roles with separate read/write permissions for each domain, then assign existing administrator accounts. Integration administration and role/security policy remain Super Admin-only. Assignment and permission updates revoke affected sessions. Delegated users cannot create or alter administrator accounts, use guest booking aliases to bypass finance permissions, or access unauthorized admin routes. Financial exports require finance read permission. Delegated audit searches show actions only for readable domains. The last active Super Admin and self-access are protected.

Use **Security → Start authenticator setup**, confirm your password, enter the setup key in a time-based authenticator app, then confirm a six-digit code. Save the ten one-time recovery codes shown after confirmation. Other sessions are revoked. Subsequent login requires the authenticator or a recovery code. TOTP codes cannot be replayed; recovery codes are consumed transactionally. MFA is opt-in per administrator; mandatory enrollment policy and dual authorization are not implemented.

Production requires a stable `ADMIN_MFA_ENCRYPTION_KEY` containing 32 random bytes encoded as base64. MFA secrets use AES-256-GCM; recovery codes are hashed. Local development creates `.local/admin-mfa.key` with owner-only permissions. Back up the encryption key securely with the database; changing or losing it prevents existing authenticator secrets from being decrypted. No UI or API returns an enrolled secret again. Mobile login accepts the optional code in its API contract; the Expo login screen does not yet expose the MFA code field.

## Publishing, settings and reports

- CMS pages use plain text and are published at `/pages/:slug`, with SEO descriptions. Published banners appear on the homepage. Draft/archived content is private. Notification entries store copy only and do not send messages or override existing delivery templates.
- General settings persist the brand/support contact, operating country/currency preferences, announcement text and mobile itinerary configuration. These are available through `GET /api/v1/content/configuration`; preferences do not rewrite historical bookings or change provider currency eligibility. Existing clients must opt into consuming these preferences; they are not global enforcement switches.
- Booking CSV exports support dashboard filters and at most 10,000 rows, include currency and minor-unit amount columns, escape spreadsheet formula prefixes, and are audited. They are reservation statements, not agency commission statements or tax reports.
- Audit search supports action/resource text, date range and cursor pagination. Existing operational listing, reservation, support, payment and payout safeguards remain in place.

Most new entity lists return up to 500 rows; selector options return up to 1,000 properties. Existing operational lists retain their prior limits. Large production datasets need expanded server pagination and aggregation. Full ledger/agency exports and bulk operations are not implemented.

## Deployment and verification

Apply all Prisma migrations before starting the updated API, generate its client, configure private storage/scanning and MFA key, then build the API/web. Existing `.env` credentials are never changed by the migration. Do not publish the app until environment-specific payment/storage/email validation and access review are complete.

Automated coverage includes agency approval gates, scoped/revoked credentials, private document access and scanner requirements, permission bypass rejection, CMS draft/publication/version checks, filtered dashboard and CSV output, integration activation gates, and MFA encryption/replay/recovery handling. Chromium covers the new admin journey and responsive layout, plus existing listing and itinerary journeys. External provider requests, real ClamAV execution, production S3 and independent security review require configured infrastructure and are not simulated as successful.
