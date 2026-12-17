import { Database } from './db';
export const defaultFinance = { commissionBps: 1000, cancellationHours: 24 };
export async function financeSettings(db: Database) {
  const row = await db.platformSetting.findUnique({ where: { key: 'finance' } });
  return row ? { ...defaultFinance, ...(row.value as typeof defaultFinance) } : defaultFinance;
}

// A currency switch must not reinterpret dated rates or existing reservation history.
export async function assertCurrencyChangeSafe(
  tx: import('@prisma/client').Prisma.TransactionClient,
  property: { id: string; currency: string },
  currency?: string,
) {
  if (!currency || currency === property.currency) return;
  const [bookings, rates] = await Promise.all([
    tx.booking.count({ where: { propertyId: property.id } }),
    tx.nightlyPrice.count({ where: { propertyId: property.id } }),
  ]);
  if (bookings || rates) {
    const { ConflictException } = await import('@nestjs/common');
    throw new ConflictException(
      'Create a separate listing to use another currency when reservations or date-specific rates already exist.',
    );
  }
}
