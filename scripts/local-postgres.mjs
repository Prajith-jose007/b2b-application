import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { readFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createConnection } from 'node:net';
const host = '127.0.0.1';
const port = 54329;
const portInUse = await new Promise((resolve, reject) => {
  const socket = createConnection({ host, port });
  socket.setTimeout(500);
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('timeout', () => { socket.destroy(); resolve(false); });
  socket.once('error', (error) => {
    socket.destroy();
    if (error.code === 'ECONNREFUSED') resolve(false);
    else reject(error);
  });
});
if (portInUse) {
  console.log(`Local database port ${host}:${port} is already accepting connections; leaving the existing database untouched.`);
  process.exit(0);
}
mkdirSync('.local', { recursive: true });
const db = await PGlite.create('.local/pglite', { extensions: { btree_gist } });
await db.exec('CREATE TABLE IF NOT EXISTS local_migrations (id TEXT PRIMARY KEY)');
for (const name of readdirSync('apps/api/prisma/migrations')
  .filter((n) => /^\d/.test(n))
  .sort()) {
  const id = name.includes('000000_initial') ? 'initial' : name;
  const applied = await db.query('SELECT id FROM local_migrations WHERE id=$1', [id]);
  if (!applied.rows.length)
    await db.transaction(async (tx) => {
      await tx.exec(readFileSync(`apps/api/prisma/migrations/${name}/migration.sql`, 'utf8'));
      await tx.query('INSERT INTO local_migrations VALUES ($1)', [id]);
    });
}
const server = new PGLiteSocketServer({ db, port, host, maxConnections: 30 });
try {
  await server.start();
} catch (error) {
  await db.close();
  throw error;
}
console.log(`Local PGlite PostgreSQL ready on ${host}:${port}; migration applied.`);
console.log(
  'Development only: loopback socket has no authentication. Use Docker/native PostgreSQL for production and true parallel transaction tests.',
);
const stop = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
