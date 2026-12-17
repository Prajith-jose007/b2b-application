# Current System Audit

Audit scope: existing repository review for the admin dashboard improvement plan. No database or production changes were made.

## Stack and existing structure

- Frontend: Next.js 16, React 19, TypeScript in `apps/web`.
- Backend: NestJS controllers in `apps/api`, with session authentication and Prisma.
- Database: PostgreSQL schema and migrations under `apps/api/prisma`.
- Admin entry point: `/admin`; the page filters navigation by delegated role permissions.
- Tests and operations: API unit/integration scripts, browser tests, migration checks, and deployment notes are present.

## Existing functionality

| Area | Existing implementation | Gaps or considerations |
| --- | --- | --- |
| Dashboard | Live `/admin/dashboard` aggregates bookings, finance, properties, accounts, compliance, integrations, and queue health; date and inventory filters; booking trend and arrivals | Missing recent activity feed and quick date presets; only a subset of summary metrics is surfaced |
| Properties | Listing management, review/publish workflow, calendar and availability | Lists are capped; richer property detail and status workflow can be expanded incrementally |
| Hosts and guests | User management, status controls, sessions, and admin profile editing | Separate role-specific profile views are limited |
| Agents | Agency management and API clients | Performance analytics and commission views are limited |
| Bookings | Reservation list and detail actions, lifecycle states, calendar, cancellations/refunds | Admin table currently has bounded record lists; verify workflows before expanding |
| Payments and refunds | Provider-backed payment state, refund actions, finance overview | Reconciliation and ledger breadth need review |
| Payouts | Provider-backed payout state and operations | Dedicated approval and payout reporting workflows need review |
| Documents / KYC | Verification queue, document types, review and download routes | Ensure storage configuration remains private in deployment |
| Reports | Booking CSV export with filters and audit record | Other report types and background exports are not present |
| Roles / permissions | Delegated admin roles with domain permissions and backend enforcement | Permission coverage should be checked as new endpoints are added |
| Integrations | Provider registry, integrations, events, jobs, and health overview | Broader monitoring and retry policies depend on provider support |
| Audit logs | Admin audit log interface and persistent audit records | Dashboard did not previously show the most recent events |

## Prioritized next steps

1. Complete dashboard usability: summary metrics, quick date ranges, recent audited activity, and links to relevant queues.
2. Improve property and booking search/filter/pagination while preserving existing workflows.
3. Expand financial reporting around the existing provider-backed transaction model.
4. Review role permissions and audit coverage for any newly introduced admin actions.
5. Add other report and integration monitoring capabilities only where supported by existing data and services.

Backup and staging status cannot be established from repository files alone; confirm operationally before any production migration or deployment.
