import { agencyInput, typeInput, contentInput } from '../modules/control/schemas';
import { configuration } from '../modules/control/control.controller';
import { z } from 'zod';
import type { OpenAPIObject, SchemaObject } from '@nestjs/swagger';
import {
  registerSchema,
  loginSchema,
  quoteSchema,
  listingSchema,
  itinerarySchema,
  adminUserSchema,
} from '@rental/validation';
export function enrichContract(doc: OpenAPIObject) {
  doc.components ??= {};
  doc.components.schemas ??= {};
  const inputs = {
    VersionInput: z.object({ version: z.number().int().positive() }).strict(),
    AgencyInput: agencyInput,
    AgencyUpdate: agencyInput.extend({ version: z.number().int().positive() }),
    AgencyStatus: z
      .object({
        status: z.enum(['APPROVED', 'PENDING', 'SUSPENDED']),
        version: z.number().int().positive(),
        reason: z.string().min(3).max(500),
      })
      .strict(),
    DocumentTypeInput: typeInput,
    DocumentTypeUpdate: typeInput.extend({ version: z.number().int().positive() }),
    DocumentReview: z
      .object({ version: z.number().int().positive(), reason: z.string().min(3).max(500) })
      .strict(),
    ContentInput: contentInput,
    ContentUpdate: contentInput.extend({ version: z.number().int().positive() }),
    GeneralSettings: configuration.extend({ expectedUpdatedAt: z.iso.datetime().nullable() }),
    MfaSetup: z.object({ password: z.string().min(1).max(128) }).strict(),
    MfaConfirm: z.object({ code: z.string().regex(/^\d{6}$/) }).strict(),
    ApiClientInput: z
      .object({
        name: z.string().min(3).max(80),
        scopes: z
          .array(z.enum(['properties:read', 'availability:read']))
          .min(1)
          .max(2),
        expiresAt: z.iso.datetime(),
      })
      .strict(),
    ItineraryStatusInput: z
      .object({
        status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']),
        version: z.number().int().positive(),
      })
      .strict(),
    PayoutHoldInput: z
      .object({ paused: z.boolean(), reason: z.string().trim().min(3).max(500) })
      .strict(),
    AdminBlockInput: z
      .object({
        checkIn: z.iso.date(),
        checkOut: z.iso.date(),
        reason: z.string().trim().min(3).max(200),
      })
      .strict(),
    ItineraryInput: itinerarySchema,
    ItineraryUpdateInput: itinerarySchema.safeExtend({ version: z.number().int().positive() }),
    AdminUserInput: adminUserSchema,
    AdminUserCreateInput: adminUserSchema.extend({ password: z.string().min(12).max(128) }),
    RegisterInput: registerSchema,
    LoginInput: loginSchema,
    QuoteInput: quoteSchema,
    ListingInput: listingSchema,
    AdminListingInput: z.object({ ...listingSchema.shape, hostId: z.uuid() }).strict(),
    HoldInput: z.object({ quoteId: z.uuid() }).strict(),
    MessageInput: z
      .object({ body: z.string().min(1).max(4000), clientMessageId: z.uuid() })
      .strict(),
    BlockInput: z.object({
      checkIn: z.iso.date(),
      checkOut: z.iso.date(),
      reason: z.string().max(200).optional(),
    }),
    NightlyPriceInput: z.object({
      night: z.iso.date(),
      amount: z.number().int().min(100).max(10000000),
    }),
    ReviewInput: z.object({
      rating: z.number().int().min(1).max(5),
      body: z.string().min(10).max(2000),
    }),
    ResetRequest: z.object({ email: z.email() }),
    ResetConfirm: z.object({ token: z.string(), password: z.string().min(12).max(128) }),
    SupportInput: z.object({
      subject: z.string().min(5).max(150),
      body: z.string().min(20).max(5000),
      bookingId: z.uuid().optional(),
    }),
  };
  for (const [name, schema] of Object.entries(inputs))
    doc.components.schemas[name] = z.toJSONSchema(schema, {
      target: 'openapi-3.0',
    }) as SchemaObject;
  const bodies: Record<string, string> = {
    '/admin/agents': 'AgencyInput',
    '/admin/agents/{id}': 'AgencyUpdate',
    '/admin/agents/{id}/status': 'AgencyStatus',
    '/admin/agents/{id}/api-clients': 'ApiClientInput',
    '/admin/document-types': 'DocumentTypeInput',
    '/admin/document-types/{id}': 'DocumentTypeUpdate',
    '/admin/documents/{id}/scan': 'VersionInput',
    '/admin/documents/{id}/approve': 'DocumentReview',
    '/admin/documents/{id}/reject': 'DocumentReview',
    '/admin/content': 'ContentInput',
    '/admin/content/{id}': 'ContentUpdate',
    '/admin/settings/general': 'GeneralSettings',
    '/auth/mfa/setup': 'MfaSetup',
    '/auth/mfa/confirm': 'MfaConfirm',
    '/admin/itineraries/{id}/status': 'ItineraryStatusInput',
    '/admin/bookings/{id}/payout-hold': 'PayoutHoldInput',
    '/admin/properties/{id}/blocks': 'AdminBlockInput',
    '/admin/properties/{id}/nightly-prices': 'NightlyPriceInput',
    '/admin/itineraries': 'ItineraryInput',
    '/admin/itineraries/{id}': 'ItineraryUpdateInput',
    '/admin/users': 'AdminUserCreateInput',
    '/admin/users/{id}': 'AdminUserInput',
    '/auth/register': 'RegisterInput',
    '/auth/guest/register': 'RegisterInput',
    '/auth/mobile/register': 'RegisterInput',
    '/auth/login': 'LoginInput',
    '/auth/mobile/login': 'LoginInput',
    '/quotes': 'QuoteInput',
    '/booking-holds': 'HoldInput',
    '/host/properties': 'ListingInput',
    '/admin/properties': 'AdminListingInput',
    '/admin/properties/{id}': 'AdminListingInput',
    '/host/properties/{id}': 'ListingInput',
    '/host/properties/{id}/blocks': 'BlockInput',
    '/host/properties/{id}/nightly-prices': 'NightlyPriceInput',
    '/conversations/{id}/messages': 'MessageInput',
    '/bookings/{id}/reviews': 'ReviewInput',
    '/auth/password-reset/request': 'ResetRequest',
    '/auth/password-reset/confirm': 'ResetConfirm',
    '/support/tickets': 'SupportInput',
  };
  for (const [path, item] of Object.entries(doc.paths))
    for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      const op = item[method];
      if (!op) continue;
      const route = path.replace('/api/v1', '');
      const isPublic =
        route.startsWith('/health/') ||
        route.startsWith('/webhooks/') ||
        route === '/payments/config' ||
        route.startsWith('/properties') ||
        (method === 'get' && (route.startsWith('/itineraries') || route.startsWith('/content'))) ||
        (method === 'get' && route.startsWith('/media/images/')) ||
        (route.startsWith('/auth/') &&
          !route.startsWith('/auth/mfa') &&
          !['/auth/me', '/auth/logout'].includes(route));
      op.security = isPublic
        ? []
        : route.startsWith('/partner/')
          ? [{ bearer: [] }]
          : [{ cookie: [] }, { bearer: [] }];
      op.description =
        (op.description || '') +
        (route.startsWith('/admin/')
          ? ' Administrator role required.'
          : route.startsWith('/host/')
            ? ' Host role and resource ownership required.'
            : '');
      if (['post', 'put', 'patch'].includes(method) && bodies[route])
        op.requestBody = {
          required: true,
          content: {
            'application/json': { schema: { $ref: `#/components/schemas/${bodies[route]}` } },
          },
        };
      if (route === '/admin/documents' && method === 'post')
        op.requestBody = {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['typeId', 'ownerId', 'file'],
                properties: {
                  typeId: { type: 'string', format: 'uuid' },
                  ownerId: { type: 'string', format: 'uuid' },
                  issuedDate: { type: 'string', format: 'date' },
                  expiryDate: { type: 'string', format: 'date' },
                  file: { type: 'string', format: 'binary' },
                },
              },
            },
          },
        };
      if (method === 'post' && ['/auth/register', '/auth/guest/register', '/auth/mobile/register'].includes(route))
        op.requestBody = {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'password', 'profilePhoto', 'idProof'],
                properties: {
                  name: { type: 'string' },
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', format: 'password' },
                  profilePhoto: { type: 'string', format: 'binary' },
                  idProof: { type: 'string', format: 'binary' },
                },
              },
            },
          },
        };
      if (route === '/auth/me/id-proof' && method === 'post')
        op.requestBody = { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['idProof'], properties: { idProof: { type: 'string', format: 'binary' } } } } } };
      if (route === '/admin/reports/bookings' && method === 'get')
        op.responses = {
          '200': {
            description: 'CSV statement, monetary amounts in minor units, at most 10,000 rows',
            content: { 'text/csv': { schema: { type: 'string' } } },
          },
        };
      if (route === '/booking-holds' && method === 'post')
        op.parameters = [
          ...(op.parameters || []),
          {
            name: 'Idempotency-Key',
            in: 'header',
            required: true,
            schema: { type: 'string', minLength: 16, maxLength: 128 },
          },
        ];
    }
  doc.info.description =
    'Runnable v1 route inventory. Money uses integer minor units; stays are half-open date ranges. Payment confirmation requires verified provider events. See docs/runtime-api.md for response fields and permissions.';
  return doc;
}
