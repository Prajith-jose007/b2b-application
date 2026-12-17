import { ForbiddenException } from '@nestjs/common';
export const ADMIN_DOMAINS = [
  'dashboard',
  'users',
  'properties',
  'bookings',
  'finance',
  'agents',
  'documents',
  'integrations',
  'cms',
  'reports',
  'settings',
  'access',
  'inspection',
  'housekeeping',
  'damage',
  'maintenance',
  'inventory',
] as const;
export const ADMIN_PERMISSIONS = [
  ...ADMIN_DOMAINS.flatMap((d) => [`${d}:read`, `${d}:write`]),
  'inspection:approve',
  'inspection:export',
  'housekeeping:assign',
  'housekeeping:complete',
  'damage:review',
  'maintenance:resolve',
];
export function adminDomain(path: string) {
  if (/\/(refund|payout-hold|cancel|payment-intent)$/.test(path)) return 'finance';
  const route = path.replace(/^.*\/admin\/?/, '').split('/')[0];
  if (['metrics', 'dashboard'].includes(route)) return 'dashboard';
  if (['users', 'hosts'].includes(route)) return 'users';
  if (route === 'properties') return 'properties';
  if (['bookings', 'itineraries'].includes(route)) return 'bookings';
  if (['payments', 'payouts'].includes(route)) return 'finance';
  if (['agents', 'api-clients'].includes(route)) return 'agents';
  if (['documents', 'document-types'].includes(route)) return 'documents';
  if (['integrations', 'providers'].includes(route)) return 'integrations';
  if (route === 'content') return 'cms';
  if (['roles', 'access'].includes(route)) return 'access';
  if (['audit-logs', 'reports'].includes(route)) return 'reports';
  if (['jobs', 'support'].includes(route)) return 'bookings';
  if (['inspections', 'inspection-templates', 'inspection-properties', 'inspection-attachments', 'inspection-reports'].includes(route)) return 'inspection';
  if (['housekeeping', 'housekeeping-properties', 'housekeeping-staff', 'housekeeping-whatsapp'].includes(route)) return 'housekeeping';
  if (route === 'damage-reports') return 'damage';
  if (['maintenance-requests', 'maintenance-properties'].includes(route)) return 'maintenance';
  if (['property-inventory', 'inventory-properties'].includes(route)) return 'inventory';
  return 'settings';
}
export function protectPrivilegedAccount(
  actor: { adminRoleId?: string | null },
  targetRole: string,
  nextRole?: string,
) {
  if (actor.adminRoleId && (targetRole === 'ADMIN' || nextRole === 'ADMIN'))
    throw new ForbiddenException('Only a Super Admin can manage administrator accounts.');
}
