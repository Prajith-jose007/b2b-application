# Roam server deployment guide

This guide deploys the existing Roam monorepo to a Linux server. It uses the existing API, Next.js website, Prisma migrations, and Nginx configuration. It does not reset or seed the database.

> **Release status:** this repository describes itself as a functional development build, not a certified production release. The release preflight checks configuration only; it does not prove that provider accounts, payment flows, backups, or security controls work. Complete the release gates in [runbook.md](runbook.md) before accepting real guests or payments.

## GoDaddy VPS on AlmaLinux

The steps below assume **AlmaLinux 9**, a root/sudo SSH account, an unmanaged VPS, and Docker Engine with Compose. Confirm the major version first; if your VPS is AlmaLinux 8 or 10, use that version's compatible package instructions. GoDaddy provides the VPS IP and SSH connection details in your account; its recovery console can restore access if a firewall change locks out SSH ([GoDaddy SSH guide](https://www.godaddy.com/help/connect-to-my-server-with-ssh-secure-shell-4943), [recovery console](https://www.godaddy.com/help/use-the-recovery-console-for-vps-hosting-32064)).

### A. Connect and prepare AlmaLinux

From your computer:

```sh
ssh YOUR_SSH_USER@YOUR_VPS_IP
```

On the VPS, check OS, architecture, and free disk:

```sh
cat /etc/almalinux-release
uname -m
df -h /
```

Update packages and install basic tools:

```sh
sudo dnf update -y
sudo dnf install -y git curl ca-certificates dnf-plugins-core firewalld
sudo systemctl enable --now firewalld
```

Keep your current SSH connection open while changing firewall rules. Allow SSH on the port you actually use, then HTTP/HTTPS:

```sh
sudo firewall-cmd --permanent --add-service=ssh
sudo firewall-cmd --permanent --add-service=http
sudo firewall-cmd --permanent --add-service=https
sudo firewall-cmd --reload
sudo firewall-cmd --list-all
```

If SSH uses a non-default port, add that TCP port before reloading and verify access in a second terminal. Do not open `3000`, `4000`, `5432`, `6379`, or `54329` to the public internet. Some GoDaddy VPS plans/control panels have an additional provider-side firewall; allow inbound 80/443 and your restricted SSH port there too. GoDaddy's docs note that firewall changes can lock you out and provide a Recovery Console for VPS ([port/firewall troubleshooting](https://www.godaddy.com/help/fix-port-2224-and-nydus-errors-for-my-vps-hosting-27924)).

### B. Install Docker Engine and Compose

The app includes a Dockerfile. Docker publishes a dedicated AlmaLinux installation procedure for AlmaLinux 8, 9, and 10. Do not remove an existing Podman/container setup until you have confirmed it is unused.

```sh
sudo dnf config-manager --add-repo https://download.docker.com/linux/alma/docker-ce.repo
sudo dnf install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker version
sudo docker compose version
```

See the [official Docker AlmaLinux installation instructions](https://docs.docker.com/engine/install/almalinux/). Keep Docker access restricted to administrators; membership in the `docker` group grants root-equivalent control. Using `sudo docker` is safer than adding an application user to that group.

### C. Point the domain at GoDaddy VPS

In the DNS manager for your domain, create an `A` record for the website hostname pointing to the VPS IP. Create another `A` record for the API hostname if using a separate API subdomain. Wait for DNS propagation, then check from your computer:

```sh
dig +short stay.example.com
dig +short api.example.com
```

Use your actual hostnames in every later command and environment variable. Configure a TLS certificate at the VPS ingress (for example, Nginx with Let's Encrypt) or use an existing TLS load balancer. Do not send real credentials through plain HTTP.

### D. Deploy Roam using the repo steps

Continue with sections **4–10** below: configure production secrets, clone a reviewed release, build the Docker image from the repository root, run the migration once, start separate API and web containers, configure TLS Nginx reverse proxying, verify health, and set up backups/monitoring. This repository does not include a production Compose file; its Compose file is for local PostgreSQL/Redis development. Use managed PostgreSQL and Redis where possible, or maintain them as separate private services with backups and TLS. Never mount the local `.env` from your development Mac or reuse its database URL on the VPS.

At minimum, the production container network should expose only Nginx on ports 80/443. Put API/web containers and Redis on a private Docker network; the database should be reachable only from the API and migration job. If Nginx runs directly on the VPS, publish the app ports only on loopback (for example `127.0.0.1:3000:3000` and `127.0.0.1:4000:4000`). If Nginx is a container, do not publish the app ports; proxy over the private container network. Docker manages packet-filter rules itself, so do not rely on `firewalld` alone to protect ports published on all host interfaces. Mount no host directories except deliberately managed persistent data (logs/temp if needed); listing images belong in configured S3-compatible storage.

For GoDaddy SSH access, see [GoDaddy's SSH guide](https://www.godaddy.com/help/connect-to-my-server-with-ssh-secure-shell-4943). Its plan/interface may vary, so use the account portal to check whether there is a provider firewall in addition to `firewalld`.

## 1. Choose a deployment layout

Run these as separate services/containers:

- **Web:** Next.js on internal port `3000`.
- **API:** NestJS on internal port `4000`, including Socket.IO at `/api/socket.io`.
- **Database:** managed/native PostgreSQL with TLS. Use PostGIS if the deployment needs geographic features.
- **Redis:** recommended for recurring jobs and multi-instance job dispatch.
- **Object storage:** S3-compatible storage for private documents. Listing photos can use S3 or persistent local disk on a single VPS.
- **Ingress:** Nginx or a cloud load balancer terminates HTTPS and proxies to web/API.

Only the ingress should be reachable from the public internet. Do not publish PostgreSQL, Redis, the API container port, or the web container port directly. The supplied `infrastructure/docker/compose.yml` is for local development/testing, not a production database setup. Do not use PGlite or port `54329` in production.

## 2. Prepare the server and domains

Use a supported Linux LTS server with enough memory for two Node services and image processing; 4 GB RAM is a practical starting point for a small deployment. Install Docker Engine and the Compose plugin, or Node.js 24+ and npm if deploying directly on the host. Allow inbound `80/tcp` and `443/tcp` only; restrict SSH to trusted administrator IPs. Configure DNS for the public website and API hostnames and issue TLS certificates before opening the service publicly.

The API and web may use separate hostnames, for example `stay.example.com` and `api.example.com`, or the API may be routed under `/api` on the website hostname. Keep public and internal URLs distinct in configuration.

## 3. Provision external dependencies

Create these before deployment:

1. A dedicated production PostgreSQL database and least-privilege application role. Enable TLS, automated backups, point-in-time recovery if available, and network access only from the app/migration runners. Use a connection pool sized for the API and Prisma workload. Include `sslmode=require` or stronger in `DATABASE_URL`.
2. A private Redis instance reachable only by the app network. Use `rediss://` if the provider requires TLS. Redis is recommended for the 30-minute calendar scheduler across deployments. Without Redis, keep exactly one API instance because the in-process scheduler and socket delivery are not multi-instance safe.
3. S3-compatible object storage with a separate private bucket for identity/verification files. Listing photos can be stored on persistent VPS disk for a single API instance, or on a public/CDN S3-compatible path. Restrict credentials and bucket policies; enable encryption and lifecycle/retention rules.
4. Verified email sender/provider (the current email adapter expects the configured email provider key and sender).
5. Live Stripe credentials and a production webhook endpoint targeting `https://<api-host>/api/v1/webhooks/payments/stripe`. Configure the event types required by the payment integration and copy the endpoint signing secret into the secret manager.
6. WhatsApp credentials and approved templates if booking/check-in messages are required. The current production preflight requires the Twilio WhatsApp variables and template IDs even though Meta variables also exist; review that code/configuration mismatch before choosing Meta-only delivery.
7. A healthy ClamAV `clamdscan` runtime for private document scanning. Production preflight requires `DOCUMENT_SCANNER=clamdscan`.

Calendar iCal feeds provide blocked dates, not guest identity or confirmed reservation metadata. Configure the optional Gmail OAuth integration separately if authorized reservation emails are to be imported. Neither iCal nor the public embed provides a full Airbnb booking integration.

## 4. Configure production secrets

Set these as protected environment variables or through the platform secret manager for **both** app services as needed. Do not commit production `.env` files or print secret values in logs. Values below are names and examples only; replace every example.

### Core settings

```dotenv
NODE_ENV=production
HOST=0.0.0.0
PORT=4000                         # API; web uses 3000
WEB_ORIGIN=https://stay.example.com
API_ORIGIN=http://api:4000        # internal URL reachable by Next.js
API_PUBLIC_URL=https://api.example.com
DATABASE_URL=postgresql://APP_USER:URL_ENCODED_PASSWORD@DB_HOST:5432/roam?schema=public&sslmode=require&connection_limit=12
REDIS_URL=rediss://REDIS_HOST:PORT
DISABLE_WORKER=false
```

If the web and API share one public host, set `API_PUBLIC_URL` to the public base where `/api/v1/...` is served. `WEB_ORIGIN` must be exact public HTTPS origins, comma-separated if there are multiple. `API_ORIGIN` is the internal API address used by Next.js rewrites; do not set it to `localhost` in a separate web container. Because the Next.js config uses `API_ORIGIN` in a rewrite, provide it in the web build environment too.

### Required by the repository production preflight

```dotenv
PAYMENT_SECRET_KEY=sk_live_REPLACE
PAYMENT_PUBLISHABLE_KEY=pk_live_REPLACE
PAYMENT_WEBHOOK_SECRET=whsec_REPLACE
PAYMENT_HOST_COUNTRY=KE
PAYMENT_ONBOARDING_RETURN_URL=https://stay.example.com/host/earnings
PAYMENT_ONBOARDING_REFRESH_URL=https://stay.example.com/host/earnings

MEDIA_STORAGE=local
# Persistent photo directory; set an absolute path outside release/build folders.
LOCAL_MEDIA_DIRECTORY=/var/lib/roam/media
S3_ENDPOINT=                       # omit for AWS S3, set for compatible providers
S3_REGION=REGION
# Required for private identity/verification documents. For MEDIA_STORAGE=s3,
# set S3_BUCKET and S3_PUBLIC_BASE_URL for listing/profile photos as well.
S3_PRIVATE_BUCKET=PRIVATE_DOCUMENTS_BUCKET
S3_ACCESS_KEY_ID=REPLACE
S3_SECRET_ACCESS_KEY=REPLACE
# S3 photo configuration is required only when MEDIA_STORAGE=s3.
S3_BUCKET=
S3_PUBLIC_BASE_URL=
DOCUMENT_SCANNER=clamdscan

EMAIL_PROVIDER_API_KEY=REPLACE
EMAIL_FROM=Roam <bookings@example.com>

TWILIO_ACCOUNT_SID=REPLACE
TWILIO_AUTH_TOKEN=REPLACE
TWILIO_WHATSAPP_FROM=whatsapp:+15551234567
TWILIO_WHATSAPP_CONTENT_SID=REPLACE
TWILIO_WHATSAPP_CHECKIN_CONTENT_SID=REPLACE

ADMIN_MFA_ENCRYPTION_KEY=BASE64_ENCODED_32_RANDOM_BYTES
AIRBNB_CALENDAR_ENCRYPTION_KEY=AT_LEAST_32_RANDOM_CHARACTERS
```

The production preflight currently requires the above Stripe, S3, scanner, email, Twilio WhatsApp, MFA, and calendar encryption settings, even if a particular feature is not used. Generate keys with a trusted password manager/secret manager or cryptographic random generator. Never reuse the local `.env` credentials. Set payment country and onboarding return URLs to the actual supported operating country and deployed UI routes. Review `.env.example` for optional settings such as `PAYOUT_DELAY_DAYS`, Google OAuth/Gmail import, Meta WhatsApp, and integration-specific configuration.

For `MEDIA_STORAGE=local` on a single VPS, set `LOCAL_MEDIA_DIRECTORY` to a persistent absolute path (for example `/var/lib/roam/media`), create it, and grant read/write access to the API service account. Keep it outside disposable release/build cleanup and include it in backups. If omitted, the app uses `<repository-root>/.local/media`; an explicit absolute path avoids depending on the process working directory or release layout. The API writes uploads there and serves local image URLs from the same directory, so keep the setting identical across all API processes.

On AlmaLinux, replace `roam` below with the user configured in your systemd service:

```sh
sudo install -d -o roam -g roam -m 0750 /var/lib/roam/media
```

Then set `MEDIA_STORAGE=local` and `LOCAL_MEDIA_DIRECTORY=/var/lib/roam/media` in the API service environment and restart that service. For S3 storage instead, use `MEDIA_STORAGE=s3` and configure the S3 photo bucket, credentials, and HTTPS public base URL. Production `MEDIA_STORAGE=auto` is rejected intentionally, because choosing ephemeral local disk implicitly can make uploaded images disappear after a deployment or restart.

## 5. Get the code and build the release

Deploy from a reviewed commit/tag. Keep the same release artifact for both services.

```sh
git clone YOUR_PRIVATE_REPOSITORY_URL roam
cd roam
npm ci
npm run release:preflight
npm run db:generate
npm run typecheck
npm run build
```

Run `npm run release:preflight` in the environment where production secrets are available. It reports missing configuration without displaying values. It does not contact Stripe, S3, email, WhatsApp, Redis, or PostgreSQL. `npm run db:seed` is for local development only and refuses production use; do not seed a live database.

The repository Dockerfile builds and starts the API service. Build it from the repository root so workspace files are present:

```sh
docker build -f infrastructure/docker/Dockerfile -t roam-api:RELEASE_TAG .
```

Run a second web service from the same release source/image with command `npm run start -w @rental/web`; set `PORT=3000`, `HOSTNAME=0.0.0.0` if your platform requires it, and `API_ORIGIN` at build time for Next.js rewrites. The Dockerfile's default command starts only the API. Inject secrets at runtime, not in Docker build args or image layers. Run the app as non-root and use a read-only filesystem where supported, with a writable temp directory for uploads/processing.

For direct host deployment, use separate managed services/processes:

```sh
npm run start -w @rental/api
npm run start -w @rental/web
```

Use systemd, a container orchestrator, or a platform process manager to restart on failure, apply resource limits, and manage environment variables. Do not use `npm run dev` in production.

## 6. Initialize the database safely

Before the first migration, verify `DATABASE_URL` points to the intended production database and take a backup/snapshot. Then run the migration command once as a release/deployment job, not independently in every web/API replica:

```sh
npm run db:migrate
```

The app uses committed migrations; do not use `prisma db push`, `db:seed`, local PGlite tooling, baseline commands, or database reset commands in production. Confirm the migration job exits successfully before starting new app instances. Keep a backup and a rollback plan; schema rollback may require a forward corrective migration rather than reverting the app alone.

The seed script refuses production, and this repo does not document a production bootstrap-admin CLI. Do not create an admin by editing the database ad hoc or by weakening production checks. Provision the initial administrator through the audited account provisioning process used by your deployment, and require MFA before granting access. If that process has not been established, treat it as a launch blocker and arrange it with the application owner before going live.

### Import the existing local Airbnb listings

The local PGlite database is separate from production; production cannot read the local database automatically. To copy only Airbnb-mapped properties and their calendar settings, run the transfer utility from the workspace containing `.local/pglite`. It matches production hosts by email (without copying user accounts), matches properties by Airbnb listing ID, and does not delete unrelated production records. It re-encrypts iCal URLs with the production calendar key. It does not transfer guests, bookings, payments, reviews, or local Airbnb date claims; the production worker fetches dates from each imported feed.

First apply production migrations and back up the production database. Then provide these values to the process through a private environment/secret manager; do not paste them into chat or commit them:

- `PRODUCTION_DATABASE_URL`: production PostgreSQL URL with TLS.
- For an intentional SSH tunnel only, `PRODUCTION_DATABASE_ALLOW_LOCAL_TUNNEL=true` permits a localhost PostgreSQL endpoint (the local PGlite port `54329` is always rejected).
- `PRODUCTION_AIRBNB_CALENDAR_ENCRYPTION_KEY`: the exact `AIRBNB_CALENDAR_ENCRYPTION_KEY` configured for the production API.
- `PRODUCTION_MEDIA_STORAGE=s3` and `PRODUCTION_S3_REGION`, `PRODUCTION_S3_BUCKET`, `PRODUCTION_S3_PUBLIC_BASE_URL`, `PRODUCTION_S3_ACCESS_KEY_ID`, and `PRODUCTION_S3_SECRET_ACCESS_KEY` if local photos need copying to S3. Set `PRODUCTION_S3_ENDPOINT` only for an S3-compatible service.
- If production uses single-VPS local photo storage, set `PRODUCTION_MEDIA_STORAGE=local` and `PRODUCTION_LOCAL_MEDIA_DIRECTORY` to the exact persistent media directory used by the API. Run the import on that VPS after securely copying the local `.local/pglite` and `.local/media` source data there; a remote database connection alone cannot copy files onto the VPS.

The source calendar key is read from local `AIRBNB_CALENDAR_ENCRYPTION_KEY`, then `ADMIN_MFA_ENCRYPTION_KEY`, then `.local/admin-mfa.key`. Stop `npm run db:local` before running the utility because it reads the local PGlite data directory directly. The default command is a dry run:

```sh
npm run data:import-airbnb-listings
```

Review the listed Airbnb IDs and create/update actions. To apply the idempotent transfer:

```sh
npm run data:import-airbnb-listings -- --apply
```

The command requires a matching active `HOST` account in production for each local listing owner and fails before database writes if any owner is missing. After import, confirm the listings in Admin → Listings, then use Admin → Calendar → Sync all connected listings. Keep `DISABLE_WORKER=false` so future imports run every 30 minutes. The script reports only listing IDs/titles, counts, and action results; it does not print private calendar URLs, credentials, host emails, Wi-Fi passwords, or lock codes.

## 7. Configure HTTPS ingress and routes

Terminate TLS at Nginx/load balancer and redirect HTTP to HTTPS. Keep API and web upstreams on a private network. The supplied Nginx config is a starting point at [infrastructure/nginx/nginx.conf](../infrastructure/nginx/nginx.conf); it is plain HTTP behind a TLS-terminating ingress. It already forwards WebSocket upgrade headers for `/api/`, needed by Socket.IO. Confirm the ingress also:

- Proxies `/api/` to the API and all other paths to Next.js.
- Allows WebSocket upgrades and long-lived connections for `/api/socket.io`.
- Forwards the original host, client IP chain, and HTTPS scheme safely.
- Sets request body limits sufficient for the API's 10 MB media upload (the supplied Nginx limit is 12 MB).
- Applies shared rate limits; current app throttling is process-local.
- Redacts cookies, authorization, query tokens, credentials, and webhook request bodies from logs.
- Serves the correct HTTPS origin so Secure cookies and origin checks work.

Do not allow arbitrary clients to spoof trusted forwarded headers; configure them only at the trusted ingress.

## 8. Start and verify services

Start Redis, API, and web. Keep one API instance for initial release; with Redis, jobs can use shared dispatch, but Socket.IO still needs a Redis adapter before scaling API replicas. The worker should remain enabled (`DISABLE_WORKER=false`).

Check readiness from inside the network and through the public route:

```sh
curl -fsS https://api.example.com/api/v1/health/live
curl -fsS https://api.example.com/api/v1/health/ready
curl -I https://stay.example.com/
```

Also verify `/api/docs` is access-controlled or disabled according to your deployment policy, sign-in and admin MFA, a public listing page, image upload and retrieval, a test-mode payment in a non-production environment, Stripe webhook signature processing, an app message, email delivery, and WhatsApp delivery if enabled. Never test with a real charge or guest personal data until provider settings and refund/cancellation behavior are verified.

Run the preflight and project checks before release:

```sh
npm run release:preflight
npm run typecheck
npm test
npm run test:migrations
npm run test:integration
```

These do not substitute for live provider testing, native PostgreSQL concurrency verification, load testing, or an actual deployment/restore drill. Record the release commit, migration result, provider test evidence, and operator sign-off.

## 9. Backups, monitoring, and recovery

- Enable automated encrypted PostgreSQL backups and point-in-time recovery. Practice restoring into an isolated database before launch and on a schedule.
- Back up/secure the MFA and Airbnb calendar encryption keys alongside the database backup. Losing these keys can make encrypted account/calendar data unreadable. Store recovery copies separately with restricted access.
- Monitor `/api/v1/health/live` and `/api/v1/health/ready`, API/web restarts, database saturation, Redis availability, disk/memory, error rates, and TLS expiry.
- Alert on overdue `PENDING`/`PROCESSING` jobs, retry growth, unprocessed provider events, and holds overdue by more than two worker intervals. Check calendar sync error logs and last successful sync.
- Keep application logs structured and redact session cookies, authorization headers, guest email/phone, passwords, provider secrets, private iCal URLs, and webhook bodies.
- Test provider webhook delivery and recovery after downtime. For a failed release, route traffic to the last known-good artifact only after confirming its schema compatibility; do not reset/restore production just to roll back application code.
- Document incident contacts, database restore steps, key rotation, provider credential rotation, and a maintenance window for migrations.

## 10. Deploying updates

1. Review the code change and migration diff; run checks in CI/staging.
2. Build an immutable tagged artifact and run release preflight.
3. Back up the database; apply migrations once using the release job.
4. Roll out the API and web services with the same commit, then check readiness and logs.
5. Verify a booking/search/admin journey and scheduled worker activity in staging or with safe production smoke checks.
6. Keep the prior artifact and migration recovery plan until the new release is stable.

Do not copy local `.env`, local DB files, test data, uploads, or development seed accounts to the server. Rotate any credential that has ever been committed or shared outside the secret manager.

## Current integration limits to plan for

- Airbnb iCal synchronization imports occupied dates only; it cannot show the Airbnb guest name, profile, payment state, or authoritative reservation status. Public embeds expose only Airbnb's embed-supported listing/review content.
- Gmail reservation import is optional, OAuth-based, template-dependent, and requires inbox authorization and manual review of ambiguous mappings.
- The supplied Nginx file does not configure TLS itself, and the supplied Compose file is not a production topology.
- The codebase/runbook lists production work that remains unverified: provider sandbox/live checks, database restore drill, Redis and native PostgreSQL concurrency exercises, security/accessibility/load review, jurisdiction-specific retention, and a production admin provisioning procedure.

Resolve these release gates before treating the server as ready for real guests and payments.
