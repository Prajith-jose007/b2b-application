import { config } from 'dotenv';
import { resolve } from 'node:path';
config({ path: resolve(process.cwd(), '../../.env'), quiet: true });
config({ quiet: true });
async function main() {
  const { createApp } = await import('./bootstrap.js');
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT || 4000), process.env.HOST || '127.0.0.1');
  console.log(
    `Roam API listening on ${process.env.HOST || '127.0.0.1'}:${process.env.PORT || 4000} · Docs: /api/docs`,
  );
  console.log(`Website: ${(process.env.WEB_ORIGIN || 'http://localhost:3000').split(',')[0]}`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
