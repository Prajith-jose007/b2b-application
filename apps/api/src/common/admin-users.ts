import { ConflictException, NotFoundException } from '@nestjs/common';
import type { User } from '@prisma/client';
import { Database } from './db';
import { protectPrivilegedAccount } from './admin-access';
import { publicUser } from './domain';
export async function updateAdminUser(
  db: Database,
  actor: User,
  id: string,
  input: Partial<Pick<User, 'name' | 'email' | 'role' | 'active'>>,
) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE role='ADMIN' ORDER BY id FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${id}::uuid FOR UPDATE`;
    const user = await tx.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found.');
    protectPrivilegedAccount(actor, user.role, input.role);
    const role = input.role ?? user.role,
      active = input.active ?? user.active;
    if (id === actor.id && (role !== user.role || !active))
      throw new ConflictException('You cannot remove your own administrator access.');
    if (
      user.role === 'ADMIN' &&
      user.active &&
      (role !== 'ADMIN' || !active) &&
      (await tx.user.count({
        where: { role: 'ADMIN', active: true, ...(user.adminRoleId ? {} : { adminRoleId: null }) },
      })) <= 1
    )
      throw new ConflictException('At least one active administrator must remain.');
    if (
      user.role === 'HOST' &&
      role !== 'HOST' &&
      (await tx.property.count({ where: { hostId: id } }))
    )
      throw new ConflictException(
        'Keep the host role while listings are assigned to this account.',
      );
    const changed = await tx.user.update({ where: { id }, data: input });
    if (role !== user.role || active !== user.active || (input.email && input.email !== user.email))
      await tx.session.deleteMany({ where: { userId: id } });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action:
          active !== user.active ? (active ? 'USER_ACTIVATED' : 'USER_SUSPENDED') : 'USER_UPDATED',
        resourceId: id,
        detail: {
          before: { ...publicUser(user), active: user.active },
          after: { ...publicUser(changed), active: changed.active },
        },
      },
    });
    return { ...publicUser(changed), active: changed.active };
  });
}
