import { z } from 'zod';
export const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.email().toLowerCase(),
    password: z.string().min(12).max(128),
  })
  .strict();
export const loginSchema = z
  .object({
    email: z.email().toLowerCase(),
    password: z.string().min(1).max(128),
    code: z.string().trim().max(100).optional(),
  })
  .strict();
export const dateSchema = z.iso.date();
export const quoteSchema = z
  .object({
    propertyId: z.uuid(),
    checkIn: dateSchema,
    checkOut: dateSchema,
    guests: z.number().int().min(1).max(30),
    adults: z.number().int().min(1).max(30).optional(),
    children: z.number().int().min(0).max(30).optional(),
    infants: z.number().int().min(0).max(5).optional(),
    nonRefundable: z.boolean().default(false),
    contactName: z.string().trim().min(2).max(100).optional(),
    contactEmail: z.email().toLowerCase().optional(),
    contactPhone: z.string().trim().min(7).max(30).optional(),
  })
  .strict()
  .refine(
    (v) => v.adults === undefined || v.guests === v.adults + (v.children ?? 0),
    { path: ['guests'], message: 'Guest count must match adults and children.' },
  );
export const imageUrlSchema = z.union([
  z.url().refine((v) => v.startsWith('https://'), 'Use an HTTPS image URL'),
  z
    .string()
    .regex(
      /^\/api\/v1\/media\/images\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.webp$/,
      'Invalid uploaded image URL',
    ),
]);
export const MAX_PROPERTY_IMAGES = 30;
export const listingSchema = z
  .object({
    title: z.string().trim().min(8).max(150),
    description: z.string().trim().min(30).max(5000),
    city: z.string().trim().min(2).max(100),
    country: z.string().trim().min(2).max(100),
    buildingType: z.enum(['APARTMENT', 'VILLA', 'TOWNHOUSE', 'CABIN']).default('APARTMENT'),
    area: z.string().trim().max(100).optional(),
    roomNumber: z.string().trim().max(100).default(''),
    blockFloorDoor: z.string().trim().max(200).default(''),
    currency: z.enum(['USD', 'AED', 'GBP']).optional(),
    category: z.enum(['Cabins', 'Beachfront', 'Countryside', 'Design', 'City stays', 'Mountains']),
    images: z.array(imageUrlSchema).min(1).max(MAX_PROPERTY_IMAGES),
    imageSections: z.record(z.string(), z.array(imageUrlSchema)).optional(),
    checkInVideoUrl: z.url().max(2000).optional().or(z.literal('')),
    equipmentGuide: z.string().max(3000).default(''),
    wifiNetwork: z.string().max(100).default(''),
    wifiPassword: z.string().max(100).default(''),
    guestRules: z.string().max(2000).default(''),
    amenities: z.array(z.string().max(100)).max(80),
    nightlyPrice: z.number().int().min(100).max(10000000),
    cleaningFee: z.number().int().min(0).max(1000000),
    guests: z.number().int().min(1).max(30),
    bedrooms: z.number().int().min(0).max(20),
    beds: z.number().int().min(1).max(40),
    bathrooms: z.number().int().min(1).max(20),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    timezone: z.string().refine((v) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: v });
        return true;
      } catch {
        return false;
      }
    }, 'Invalid time zone'),
    minNights: z.number().int().min(1).max(90).default(1),
    maxNights: z.number().int().min(1).max(90).default(90),
    bookingMode: z.enum(['INSTANT', 'APPROVAL']),
    shortTermCancellationPolicy: z.enum(['FLEXIBLE']).default('FLEXIBLE'),
    longTermCancellationPolicy: z.enum(['FIRM_LONG_TERM']).default('FIRM_LONG_TERM'),
    nonRefundableOptionEnabled: z.boolean().default(true),
    nonRefundableDiscountBps: z.number().int().min(0).max(5000).default(1000),
  })
  .strict()
  .refine((v) => v.maxNights >= v.minNights, {
    path: ['maxNights'],
    message: 'Maximum nights must be at least the minimum.',
  });

export const itinerarySchema = z
  .object({
    title: z.string().trim().min(5).max(150),
    summary: z.string().trim().min(20).max(2000),
    destination: z.string().trim().min(2).max(100),
    country: z.string().trim().min(2).max(100).default('United Arab Emirates'),
    coverImage: imageUrlSchema.nullable().optional(),
    visibility: z.enum(['PUBLIC', 'BOOKING']),
    bookingId: z.uuid().nullable().optional(),
    days: z
      .array(
        z
          .object({
            title: z.string().trim().min(3).max(120),
            description: z.string().trim().max(1000).default(''),
            activities: z
              .array(
                z
                  .object({
                    time: z
                      .union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)])
                      .default(''),
                    title: z.string().trim().min(3).max(150),
                    description: z.string().trim().max(600).default(''),
                    location: z.string().trim().max(200).default(''),
                    durationMinutes: z.number().int().min(5).max(1440).nullable().optional(),
                  })
                  .strict(),
              )
              .min(1)
              .max(12),
          })
          .strict(),
      )
      .min(1)
      .max(14),
  })
  .strict()
  .refine((v) => (v.visibility === 'BOOKING' ? !!v.bookingId : !v.bookingId), {
    path: ['bookingId'],
    message:
      'Choose a booking for a private plan; public itineraries must not reference a booking.',
  });
export const adminUserSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.email().toLowerCase(),
    role: z.enum(['GUEST', 'HOST', 'ADMIN']),
    active: z.boolean().default(true),
  })
  .strict();
