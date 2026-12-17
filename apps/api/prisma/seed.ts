import { config } from 'dotenv';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
config({ path: resolve(process.cwd(), '../../.env'), quiet: true });
config({ quiet: true });
const db = new PrismaClient();
async function main() {
  if (process.env.NODE_ENV === 'production')
    throw new Error('Development seed is disabled in production.');
  const password = process.env.SEED_PASSWORD || randomBytes(18).toString('base64url');
  const passwordHash = await argon2.hash(password);
  const host = await db.user.upsert({
    where: { email: 'host@roam.local' },
    create: { email: 'host@roam.local', name: 'Alex Morgan', role: 'HOST', passwordHash },
    update: {},
  });
  await db.user.upsert({
    where: { email: 'guest@roam.local' },
    create: { email: 'guest@roam.local', name: 'Jamie Taylor', passwordHash },
    update: {},
  });
  await db.user.upsert({
    where: { email: 'admin@roam.local' },
    create: { email: 'admin@roam.local', name: 'Roam Admin', role: 'ADMIN', passwordHash },
    update: {},
  });
  const stays = [
    [
      '33333333-3333-4333-8333-333333333333',
      'A cabin among the clouds',
      'Asheville',
      'United States',
      'A warm wood cabin tucked into the Blue Ridge Mountains. Spend the day exploring nearby trails and return to a crackling fireplace, deep soaking tub, and forest views.',
      'Cabins',
      'photo-1449158743715-0a90ebb6d2d8',
      18900,
      2,
      1,
      1,
      1,
      35.5951,
      -82.5515,
      'America/New_York',
      'INSTANT',
    ],
    [
      '44444444-4444-4444-8444-444444444444',
      'Where the days slow down',
      'Hudson Valley',
      'United States',
      'A lovingly restored countryside retreat with a generous garden, a chef-ready kitchen, and space to gather. Explore local farm stands or simply settle in with a good book.',
      'Countryside',
      'photo-1510798831971-661eb04b3739',
      21500,
      4,
      2,
      2,
      2,
      42.2529,
      -73.791,
      'America/New_York',
      'INSTANT',
    ],
    [
      '55555555-5555-4555-8555-555555555555',
      'Your own alpine hideaway',
      'Lake Tahoe',
      'United States',
      'An inviting mountain chalet minutes from the lake. Natural textures, a sunny terrace, and a quiet setting make this an ideal base for mountain adventures in every season.',
      'Mountains',
      'photo-1441974231531-c6227db76b6e',
      27500,
      6,
      3,
      4,
      2,
      39.0968,
      -120.0324,
      'America/Los_Angeles',
      'APPROVAL',
    ],
    [
      '66666666-6666-4666-8666-666666666666',
      'A new perspective on the city',
      'Palm Springs',
      'United States',
      'A sun-filled midcentury retreat with original details and a private courtyard. Discover independent cafes, galleries, and the desert landscape just beyond the city.',
      'City stays',
      'photo-1613490493576-7fde63acd811',
      19800,
      4,
      2,
      2,
      2,
      33.8303,
      -116.5453,
      'America/Los_Angeles',
      'INSTANT',
    ],
    [
      '77777777-7777-4777-8777-777777777777',
      'Somewhere wonderfully quiet',
      'Portland',
      'United States',
      'A light-filled woodland escape with room to breathe. Enjoy a private garden, carefully chosen books, and easy access to the best of the Pacific Northwest.',
      'Cabins',
      'photo-1518780664697-55e3ad937233',
      16500,
      2,
      1,
      1,
      1,
      45.5152,
      -122.6784,
      'America/Los_Angeles',
      'INSTANT',
    ],
    [
      '88888888-8888-4888-8888-888888888888',
      'Stay a little longer',
      'Malibu',
      'United States',
      'An airy beach house for unhurried days. Walk to the sand, cook together in the open kitchen, and enjoy the ocean breeze from your own outdoor living space.',
      'Beachfront',
      'photo-1600607687939-ce8a6c25118c',
      38500,
      4,
      2,
      3,
      2,
      34.0259,
      -118.7798,
      'America/Los_Angeles',
      'INSTANT',
    ],
  ] as const;
  await db.property.updateMany({
    where: { id: { in: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] } },
    data: { status: 'ARCHIVED', moderationNote: 'Removed demo listing' },
  });
  for (const [
    id,
    title,
    city,
    country,
    description,
    category,
    photo,
    nightlyPrice,
    guests,
    bedrooms,
    beds,
    bathrooms,
    latitude,
    longitude,
    timezone,
    bookingMode,
  ] of stays)
    await db.property.upsert({
      where: { id },
      create: {
        id,
        hostId: host.id,
        title,
        city,
        country,
        description,
        category,
        images: [
          `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=1400&q=85`,
          'https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=1200&q=80',
          'https://images.unsplash.com/photo-1600566753086-00f18fb6b3ea?auto=format&fit=crop&w=1200&q=80',
        ],
        nightlyPrice,
        cleaningFee: 6500,
        guests,
        bedrooms,
        beds,
        bathrooms,
        latitude,
        longitude,
        timezone,
        bookingMode,
        status: 'PUBLISHED',
        amenities: [
          'Wifi',
          'Free parking',
          'Kitchen',
          'Air conditioning',
          'Outdoor space',
          'Self check-in',
        ],
      },
      update: {},
    });
  console.log('Seeded 6 stays and local guest, host, and admin accounts.');
  if (!process.env.SEED_PASSWORD)
    console.log('Password for NEW seed accounts (save now; not logged again):', password);
  else console.log('New accounts use SEED_PASSWORD. Existing account passwords are preserved.');
}
main().finally(() => db.$disconnect());
