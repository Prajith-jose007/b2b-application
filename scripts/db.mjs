import { config } from 'dotenv';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
config({ path: root + '.env', quiet: true });
const prismaArgs = process.argv.slice(2);
if (prismaArgs[0] === 'migrate' && prismaArgs[1] === 'deploy' && process.env.DATABASE_URL) {
  try {
    const databaseUrl = new URL(process.env.DATABASE_URL);
    if (databaseUrl.hostname === '127.0.0.1' && databaseUrl.port === '54329') {
      const { PrismaClient } = await import('@prisma/client');
      const db = new PrismaClient();
      try {
        const applied = new Set(
          (await db.$queryRaw`SELECT id FROM local_migrations`).map((row) => row.id),
        );
        const migrations = readdirSync(root + 'apps/api/prisma/migrations')
          .filter((name) => /^\d/.test(name))
          .sort()
          .map((name) => (name.includes('000000_initial') ? 'initial' : name));
        const pending = migrations.filter((name) => !applied.has(name));
        if (!pending.length) {
          console.log(`Local PGlite migration status: all ${migrations.length} migrations are applied.`);
          console.log('Keep `npm run db:local` running. Prisma migrate deploy was not run.');
        } else {
          console.error(`Local PGlite has ${pending.length} pending migration(s): ${pending.join(', ')}`);
          console.error(
            'Stop the running `npm run db:local` process, then start it again to apply them without resetting the local database.',
          );
          process.exitCode = 2;
        }
      } catch {
        console.error('Could not read the local PGlite migration tracker.');
        console.error(
          'Start `npm run db:local` and keep it running. It applies pending migrations on startup.',
        );
        process.exitCode = 2;
      } finally {
        await db.$disconnect();
      }
      process.exit(process.exitCode ?? 0);
    }
  } catch {
    // Let Prisma report malformed or unsupported database URLs.
  }
}
const result = spawnSync(
  process.execPath,
  [
    root + 'node_modules/prisma/build/index.js',
    ...prismaArgs,
    '--schema',
    root + 'apps/api/prisma/schema.prisma',
  ],
  { stdio: 'inherit', env: process.env },
);
process.exit(result.status ?? 1);
