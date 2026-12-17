import { config } from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
config({ quiet: true });
const email = process.argv[2];
if (
  process.env.NODE_ENV === 'production' ||
  !['guest@roam.local', 'host@roam.local', 'admin@roam.local'].includes(email)
)
  throw new Error(
    'This utility is restricted to the three local seed accounts outside production.',
  );
const db = new PrismaClient();
try {
  const password = randomBytes(18).toString('base64url');
  await db.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { email },
      data: { passwordHash: await argon2.hash(password) },
    });
    await tx.session.deleteMany({ where: { userId: user.id } });
  });
  console.log(`New LOCAL password for ${email}: ${password}`);
} finally {
  await db.$disconnect();
}
