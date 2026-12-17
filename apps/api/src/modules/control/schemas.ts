import { z } from 'zod';
export const agencyInput = z
  .object({
    name: z.string().trim().min(3).max(120),
    type: z.enum(['TRAVEL_AGENCY', 'INDEPENDENT', 'CORPORATE', 'API_PARTNER']),
    contactName: z.string().trim().min(2).max(100),
    email: z.email().toLowerCase(),
    phone: z.string().max(40).default(''),
    country: z.string().min(2).max(100),
    address: z.string().max(500).default(''),
    licenseNumber: z.string().max(100).default(''),
    taxNumber: z.string().max(100).default(''),
    commissionBps: z.number().int().min(0).max(5000),
    paymentTerms: z.string().max(500).default(''),
    apiEnabled: z.boolean().default(false),
    propertyIds: z.array(z.uuid()).max(500).default([]),
  })
  .strict();
export const typeInput = z
  .object({
    name: z.string().trim().min(3).max(100),
    ownerType: z.enum(['AGENCY', 'HOST', 'PROPERTY', 'GUEST']),
    required: z.boolean(),
    country: z.string().max(100).default(''),
    requiresExpiry: z.boolean(),
    active: z.boolean(),
  })
  .strict();
export const contentInput = z
  .object({
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(80),
    kind: z.enum(['PAGE', 'BANNER', 'NOTIFICATION']),
    title: z.string().trim().min(3).max(150),
    body: z.string().trim().min(10).max(20000),
    seoDescription: z.string().max(300).default(''),
    status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']),
  })
  .strict();
export const versionInput = z.object({ version: z.number().int().positive() }).strict();
export const filtersInput = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    city: z.string().max(100).optional(),
    propertyId: z.uuid().optional(),
    agentId: z.uuid().optional(),
  })
  .refine((v) => !v.from || !v.to || v.to >= v.from, 'End date must follow start date.');
