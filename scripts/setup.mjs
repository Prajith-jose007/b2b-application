import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
if (!existsSync('.env')) {
  const password = randomBytes(18).toString('hex');
  writeFileSync(
    '.env',
    `DATABASE_URL=postgresql://roam:${password}@127.0.0.1:54329/roam?schema=public&connection_limit=1&pgbouncer=true&statement_cache_size=0\nLOCAL_DB_PASSWORD=${password}\nWEB_ORIGIN=http://localhost:3000,http://127.0.0.1:3000\nAPI_ORIGIN=http://127.0.0.1:4000\nPORT=4000\nPAYMENT_SECRET_KEY=\nPAYMENT_PUBLISHABLE_KEY=\nPAYMENT_WEBHOOK_SECRET=\n`,
    { mode: 0o600 },
  );
  console.log('Created .env with a randomly generated local database password.');
} else console.log('Existing .env preserved.');
console.log(
  'Next: npm run db:local (keep running), then npm run db:seed. Local migrations apply automatically.',
);
