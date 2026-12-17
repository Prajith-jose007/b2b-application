import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readFileSync, readdirSync } from 'node:fs';
const db = await PGlite.create({ extensions: { btree_gist } });
try {
  const names = readdirSync('apps/api/prisma/migrations')
    .filter((n) => /^\d/.test(n))
    .sort();
  for (const name of names)
    await db.exec(readFileSync(`apps/api/prisma/migrations/${name}/migration.sql`, 'utf8'));
  const { rows } = await db.query(
    "SELECT conname FROM pg_constraint WHERE conname IN ('no_overlapping_inventory','valid_stay_rules','inventory_booking_match')",
  );
  if (!rows.some((r) => r.conname === 'no_overlapping_inventory'))
    throw new Error('Inventory exclusion constraint was not installed.');
  const hostId = '10000000-0000-4000-8000-000000000001';
  const propertyId = '20000000-0000-4000-8000-000000000001';
  await db.query('INSERT INTO "User" (id,email,name,"passwordHash") VALUES ($1,$2,$3,$4)', [hostId, 'migration-check@example.invalid', 'Migration check', 'unused']);
  await db.query(`INSERT INTO "Property" (id,"hostId",title,description,city,country,category,images,amenities,"nightlyPrice","guests",bedrooms,beds,bathrooms,latitude,longitude,timezone,"updatedAt")
    VALUES ($1,$2,'Migration constraint check','fixture','Nairobi','Kenya','APARTMENT',ARRAY[]::text[],ARRAY[]::text[],100,2,1,1,1,0,0,'Africa/Nairobi',now())`, [propertyId, hostId]);
  await db.query(`INSERT INTO "InventoryClaim" (id,"propertyId","checkIn","checkOut",kind,reason,source,"externalEventUid")
    VALUES ('30000000-0000-4000-8000-000000000001',$1,'2035-01-01','2035-01-02','EXTERNAL_BOOKING','Airbnb reservation','AIRBNB','migration-check:airbnb')`, [propertyId]);
  console.log(
    `Applied ${names.length} migrations to a fresh portable PostgreSQL database; inventory exclusion constraint and Airbnb external-claim ownership verified.`,
  );
} finally {
  await db.close();
}
