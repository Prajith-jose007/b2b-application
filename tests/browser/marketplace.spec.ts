import { test, expect } from '@playwright/test';
import { randomUUID, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { config } from 'dotenv';
import sharp from 'sharp';
import { unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
config({ quiet: true });
const db = new PrismaClient();
test.afterAll(async () => {
  // These addresses/names are reserved exclusively for this browser suite's fixtures.
  const users = await db.user.findMany({
      where: {
        name: 'Browser Guest',
        email: { startsWith: 'browser-', endsWith: '@test.local' },
        role: 'GUEST',
      },
      select: { id: true },
    }),
    userIds = users.map((u) => u.id);
  const bookings = await db.booking.findMany({
      where: { guestId: { in: userIds } },
      select: { id: true },
    }),
    bookingIds = bookings.map((b) => b.id);
  const conversations = await db.conversation.findMany({
    where: { bookingId: { in: bookingIds } },
    select: { id: true },
  });
  await db.message.deleteMany({
    where: { conversationId: { in: conversations.map((c) => c.id) } },
  });
  await db.conversation.deleteMany({ where: { bookingId: { in: bookingIds } } });
  await db.inventoryClaim.deleteMany({ where: { bookingId: { in: bookingIds } } });
  await db.idempotencyKey.deleteMany({ where: { resourceId: { in: bookingIds } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
  await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
  await db.quote.deleteMany({ where: { userId: { in: userIds } } });
  await db.savedProperty.deleteMany({ where: { userId: { in: userIds } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});
test('desktop collection, filters, map, and responsive layout', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Find your somewhere.' })).toBeVisible();
  await expect(page.locator('.property-card')).toHaveCount(8);
  await page.screenshot({ path: '.local/screenshots/roam-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Cabins', exact: true }).click();
  await expect(page.locator('.property-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'All stays', exact: true }).click();
  await expect(page.locator('.property-card')).toHaveCount(8);
  await page.getByRole('button', { name: 'Explore map' }).click();
  await expect(page.locator('.map-panel iframe')).toBeVisible();
  await page.getByRole('button', { name: 'Show collection' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: '.local/screenshots/roam-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(errors).toEqual([]);
});
test('registration, wishlist persistence, quote, hold, and cancellation', async ({ page }) => {
  const email = `browser-${randomUUID()}@test.local`,
    password = randomBytes(20).toString('base64url');
  await page.goto('/register');
  await page.getByLabel('Your name').fill('Browser Guest');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Create your account' }).click();
  await expect(page).toHaveURL('/');
  await page
    .locator('.property-card')
    .first()
    .getByRole('button', { name: 'Save to wishlist' })
    .click();
  await page.reload();
  await expect(
    page.locator('.property-card').first().getByRole('button', { name: 'Remove from wishlist' }),
  ).toBeVisible();
  await page.goto('/wishlists');
  await expect(page.locator('.property-card')).toHaveCount(1);
  await page.locator('.card-title').click();
  await expect(page.getByRole('heading', { name: 'A place to call your own.' })).toBeVisible();
  await page.getByLabel('CHECK IN', { exact: true }).fill('2027-12-10');
  await page.getByLabel('CHECK OUT', { exact: true }).fill('2027-12-13');
  await page.getByRole('button', { name: 'Check availability' }).click();
  await expect(page.locator('.quote-lines .total')).toContainText('Total');
  await page.getByRole('button', { name: 'Reserve these dates' }).click();
  await expect(page.getByRole('heading', { name: 'Your dates are held.' })).toBeVisible();
  await page.goto('/trips');
  await expect(page.locator('.trip-card')).toHaveCount(1);
  await expect(page.locator('.badge')).toHaveText('PENDING PAYMENT');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Cancel reservation' }).click();
  await expect(page.locator('.badge')).toHaveText('CANCELLED');
  await page.goto('/messages');
  await expect(page.locator('.conversation-list button')).toHaveCount(1);
  await page
    .getByRole('textbox', { name: 'Your message' })
    .fill('Hello, a quick browser verification.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('.chat-message')).toContainText('Hello, a quick browser verification.');
});
test('host and administrator workspaces enforce roles and render real data', async ({
  page,
  context,
}) => {
  for (const [email, url, heading] of [
    ['host@roam.local', '/host', 'Welcome home, Alex.'],
    ['admin@roam.local', '/admin', 'A wider perspective.'],
  ] as const) {
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    const token = randomBytes(32).toString('base64url');
    const session = await db.session.create({
      data: {
        userId: user.id,
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(Date.now() + 60000),
      },
    });
    await context.addCookies([
      {
        name: 'roam_session',
        value: token,
        url: 'http://127.0.0.1:3000',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto(url);
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    await page.screenshot({ path: `.local/screenshots/roam-${url.slice(1)}.png`, fullPage: true });
    await db.session.delete({ where: { id: session.id } });
    await context.clearCookies();
  }
});

test('administrator adds, edits, and publishes a listing from the dashboard', async ({
  page,
  context,
}) => {
  const admin = await db.user.findUniqueOrThrow({ where: { email: 'admin@roam.local' } }),
    host = await db.user.findUniqueOrThrow({ where: { email: 'host@roam.local' } }),
    token = randomBytes(32).toString('base64url'),
    title = `Admin listing ${randomUUID()}`;
  const session = await db.session.create({
    data: {
      userId: admin.id,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  const uploadedPaths: string[] = [];
  const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#70946a' } })
    .png()
    .toBuffer();
  try {
    await context.addCookies([
      {
        name: 'roam_session',
        value: token,
        url: 'http://127.0.0.1:3000',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Add listing', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add listing' });
    await dialog.getByLabel('Property host').selectOption(host.id);
    await dialog.getByLabel('Listing title').fill(title);
    await dialog
      .getByLabel('What makes it special?')
      .fill('A quiet and thoughtfully designed home created through the administrator dashboard.');
    await expect(dialog.getByLabel('Country', { exact: true })).toHaveValue('United Arab Emirates');
    await expect(dialog.getByLabel('Currency', { exact: true })).toHaveValue('AED');
    await expect(dialog.getByLabel('Time zone', { exact: true })).toHaveValue('Asia/Dubai');
    await expect(dialog.locator('#listing-uae-cities option')).toHaveCount(8);
    await dialog.getByLabel('City / emirate', { exact: true }).fill('Abu Dhabi');
    await expect(dialog.getByLabel('Approximate latitude', { exact: true })).toHaveValue('24.45');
    await dialog.getByLabel('City / emirate', { exact: true }).fill('Dubai');
    await dialog.getByLabel('Area / neighbourhood', { exact: true }).fill('Dubai Marina');
    await dialog.getByLabel('Bedrooms', { exact: true }).fill('3');
    await dialog.getByLabel('Beds', { exact: true }).fill('5');
    await dialog.getByLabel('Bathrooms', { exact: true }).fill('2');

    await dialog.getByLabel('Upload photos', { exact: true }).setInputFiles([
      { name: 'first.png', mimeType: 'image/png', buffer: png },
      { name: 'second.png', mimeType: 'image/png', buffer: png },
    ]);
    await expect(dialog.locator('.listing-photo')).toHaveCount(2);
    uploadedPaths.push(
      ...(await dialog.getByLabel('Image URLs (one per line)').inputValue()).split('\n'),
    );
    await dialog.getByRole('button', { name: 'Remove photo 1', exact: true }).click();
    await expect(dialog.locator('.listing-photo')).toHaveCount(1);
    await dialog.getByRole('button', { name: 'Create listing', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    const row = page
      .locator('.listing-row')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await expect(row).toBeVisible();
    await expect(row.locator('.badge')).toHaveText('SUBMITTED');
    page.once('dialog', (d) => d.accept());
    await row.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(row.locator('.badge')).toHaveText('PUBLISHED');
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Edit listing' });
    await expect(editor.getByLabel('Listing title')).toHaveValue(title);
    await expect(editor.getByLabel('Area / neighbourhood', { exact: true })).toHaveValue(
      'Dubai Marina',
    );
    await expect(editor.getByLabel('Bedrooms', { exact: true })).toHaveValue('3');
    await expect(editor.getByLabel('Beds', { exact: true })).toHaveValue('5');
    await expect(editor.getByLabel('Bathrooms', { exact: true })).toHaveValue('2');
    await editor.getByLabel('Bedrooms', { exact: true }).fill('0');
    await expect(editor.getByLabel('Property host')).toBeDisabled();
    await expect(editor.getByLabel('Property host')).toHaveValue(host.id);
    await editor.getByLabel('Nightly price (AED)', { exact: true }).fill('321');
    await expect(editor.locator('.listing-photo')).toHaveCount(1);
    await editor
      .getByLabel('Upload photos', { exact: true })
      .setInputFiles({ name: 'third.png', mimeType: 'image/png', buffer: png });
    await expect(editor.locator('.listing-photo')).toHaveCount(2);
    const editorPaths = (await editor.getByLabel('Image URLs (one per line)').inputValue()).split(
      '\n',
    );
    uploadedPaths.push(...editorPaths.filter((p) => !uploadedPaths.includes(p)));
    await editor.getByRole('button', { name: 'Remove photo 1', exact: true }).click();

    await editor.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(editor).not.toBeVisible();
    await expect(row.locator('.badge')).toHaveText('PUBLISHED');
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Edit listing' })
        .getByLabel('Nightly price (AED)', { exact: true }),
    ).toHaveValue('321');
    await expect(
      page.getByRole('dialog', { name: 'Edit listing' }).locator('.listing-photo'),
    ).toHaveCount(1);
    await expect(
      page.getByRole('dialog', { name: 'Edit listing' }).getByLabel('Image URLs (one per line)'),
    ).toHaveValue(editorPaths[1]);
    await expect(
      page.getByRole('dialog', { name: 'Edit listing' }).getByLabel('Bedrooms', { exact: true }),
    ).toHaveValue('0');
    await page.getByRole('button', { name: 'Close listing editor' }).click();
    const saved = await db.property.findFirstOrThrow({ where: { title, hostId: host.id } });
    expect(saved.currency).toBe('AED');
    expect(saved.timezone).toBe('Asia/Dubai');
    expect(saved.area).toBe('Dubai Marina');
    expect(saved.bedrooms).toBe(0);
    expect(saved.beds).toBe(5);
    expect(saved.bathrooms).toBe(2);
    await page.goto('/');
    await page.getByLabel('Destination', { exact: true }).fill(title);
    await page.getByRole('button', { name: 'Find a stay', exact: true }).click();
    await expect(page.locator('.property-card')).toHaveCount(1);
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByLabel('Filter country', { exact: true }).selectOption('United Arab Emirates');
    await page.getByLabel('Filter currency', { exact: true }).selectOption('AED');
    await page.getByLabel('Minimum bedrooms', { exact: true }).selectOption('0');
    await page.getByLabel('Minimum beds', { exact: true }).selectOption('5');
    await page.getByLabel('Minimum bathrooms', { exact: true }).selectOption('2');
    await page.getByLabel(/^Maximum nightly price/).fill('350');
    const filtered = page.waitForResponse(
      (r) =>
        r.url().includes('/api/v1/properties?') &&
        r.url().includes('currency=AED') &&
        r.url().includes('bedrooms=0') &&
        r.status() === 200,
    );
    await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
    await filtered;
    await expect(page.locator('.property-card')).toHaveCount(1);
    await expect(page.locator('.card-price')).toContainText(/AED\s*321/);
    await expect(page.locator('.card-meta')).toContainText('Studio');
    await expect(page.locator('.card-meta')).toContainText('5 beds');
    await expect(page.locator('.card-meta')).toContainText('2 bathrooms');
  } finally {
    const properties = await db.property.findMany({
      where: { title, hostId: host.id },
      select: { id: true },
    });
    for (const p of properties) {
      await db.auditLog.deleteMany({ where: { resourceId: p.id } });
      await db.property.delete({ where: { id: p.id } });
    }
    for (const path of uploadedPaths)
      if (path.startsWith('/api/v1/media/images/'))
        await unlink(resolve('.local/media', path.split('/').at(-1)!)).catch(() => {});
    await db.session.deleteMany({ where: { id: session.id } });
    await context.clearCookies();
  }
});

test('administrator creates and publishes a day-by-day itinerary', async ({ page, context }) => {
  const admin = await db.user.findUniqueOrThrow({ where: { email: 'admin@roam.local' } });
  const token = randomBytes(32).toString('base64url');
  const title = `Browser itinerary ${randomUUID()}`;
  const session = await db.session.create({
    data: {
      userId: admin.id,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 120000),
    },
  });
  try {
    await context.addCookies([
      {
        name: 'roam_session',
        value: token,
        url: 'http://127.0.0.1:3000',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Itineraries', exact: true }).click();
    await page.getByRole('button', { name: 'Create itinerary', exact: true }).click();
    await page.getByLabel('Itinerary title', { exact: true }).fill(title);
    await page
      .getByLabel('Plan summary')
      .fill('A beautiful day exploring Dubai museums and its historic neighbourhoods.');
    await page.getByLabel('Destination', { exact: true }).fill('Dubai');
    await page.getByLabel('Day 1 title', { exact: true }).fill('Discover historic Dubai');
    await page.getByLabel('Day 1 activity 1 title', { exact: true }).fill('Explore the museum');
    await page.getByRole('button', { name: 'Save draft itinerary', exact: true }).click();
    const card = page
      .locator('.itinerary-admin-card')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Publish itinerary', exact: true }).click();
    await expect(card.getByText('PUBLISHED', { exact: true })).toBeVisible();
    const plan = await db.itinerary.findFirstOrThrow({ where: { title } });
    await page.goto(`/itineraries/${plan.id}`);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(page.getByText('Explore the museum', { exact: true })).toBeVisible();
  } finally {
    const plans = await db.itinerary.findMany({ where: { title }, select: { id: true } });
    await db.itinerary.deleteMany({ where: { title } });
    await db.auditLog.deleteMany({ where: { resourceId: { in: plans.map((p) => p.id) } } });
    await db.session.deleteMany({ where: { id: session.id } });
  }
});

test('super admin blueprint manages agencies, private documents, CMS and role policies', async ({
  page,
  context,
}) => {
  const admin = await db.user.findUniqueOrThrow({ where: { email: 'admin@roam.local' } }),
    token = randomBytes(32).toString('base64url'),
    key = randomUUID();
  page.setDefaultTimeout(10000);
  const name = `Browser agency ${key}`,
    slug = `browser-${key}`,
    typeName = `Browser permit ${key}`,
    roleName = `Browser operations ${key}`;
  const session = await db.session.create({
    data: {
      userId: admin.id,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 120000),
    },
  });
  const privatePaths: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await context.addCookies([
      {
        name: 'roam_session',
        value: token,
        url: 'http://127.0.0.1:3000',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto('/admin');
    await expect(
      page.getByRole('heading', { name: 'Everything in view.', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Financial overview', exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: '.local/screenshots/super-admin-dashboard.png', fullPage: true });
    await page.getByRole('button', { name: 'Agents & agencies', exact: true }).click();
    await page.getByRole('button', { name: 'Add agency', exact: true }).click();
    const agency = page.getByRole('dialog', { name: 'Add agency', exact: true });
    await agency.getByLabel('Agency name', { exact: true }).fill(name);
    await agency.getByLabel('Contact name', { exact: true }).fill('Browser Partner');
    await agency.getByLabel('Contact email', { exact: true }).fill(`partner-${key}@test.local`);
    await agency.getByLabel('Country', { exact: true }).fill('Browser Testland');
    await agency.getByLabel('License number', { exact: true }).fill('BROWSER-LICENSE');
    await agency.getByLabel('Commission (%)', { exact: true }).fill('5');
    await agency.getByRole('button', { name: 'Save agency', exact: true }).click();
    await expect(agency).not.toBeVisible();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    const record = await db.agency.findFirstOrThrow({ where: { name } });
    expect(record.commissionBps).toBe(500);
    await page.getByRole('button', { name: 'Documents', exact: true }).click();
    await page.getByRole('button', { name: 'Add document type', exact: true }).click();
    const policy = page.getByRole('dialog', { name: 'Add document type', exact: true });
    await policy.getByLabel('Document type name', { exact: true }).fill(typeName);
    await policy.getByLabel('Country requirement').fill('Browser Testland');
    await policy.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(policy).not.toBeVisible();
    const type = await db.documentType.findFirstOrThrow({ where: { name: typeName } });
    await page.getByRole('button', { name: 'Upload document', exact: true }).click();
    const upload = page.getByRole('dialog', { name: 'Upload private document', exact: true });
    await upload.getByLabel('Document type', { exact: true }).selectOption(type.id);
    await upload.getByLabel('Document owner', { exact: true }).selectOption(record.id);
    await upload.getByLabel('Expiry date', { exact: true }).fill('2030-01-01');
    const png = await sharp({
      create: { width: 40, height: 40, channels: 3, background: '#66906a' },
    })
      .png()
      .toBuffer();
    await upload
      .getByLabel('Private file', { exact: true })
      .setInputFiles({ name: 'permit.png', mimeType: 'image/png', buffer: png });
    await upload.getByRole('button', { name: 'Submit document', exact: true }).click();
    await expect(upload).not.toBeVisible();
    const doc = await db.verificationDocument.findFirstOrThrow({ where: { ownerId: record.id } });
    if (doc.storageKey.startsWith('local:'))
      privatePaths.push(resolve('.local/private-documents', doc.storageKey.slice(6)));
    const docRow = page.getByRole('row').filter({ hasText: 'permit.png' });
    await expect(
      docRow.getByRole('link', { name: 'Download privately', exact: true }),
    ).toBeVisible();
    await expect(
      docRow.getByRole('button', { name: 'Approve document', exact: true }),
    ).toBeDisabled();
    page.once('dialog', (d) => void d.accept('Please submit a scanned document.'));
    await docRow.getByRole('button', { name: 'Reject document', exact: true }).click();
    await page.getByLabel('Document status filter').selectOption('REJECTED');
    await expect(
      page.getByText('Please submit a scanned document.', { exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'CMS & communications', exact: true }).click();
    await page.getByRole('button', { name: 'Create content', exact: true }).click();
    const cms = page.getByRole('dialog', { name: 'Create content', exact: true });
    await cms.getByLabel('Content title', { exact: true }).fill('Browser travel guide');
    await cms.getByLabel('URL slug').fill(slug);
    await cms
      .getByLabel('Content body')
      .fill('A thoughtful travel guide published through the Super Admin dashboard.');
    await cms.getByLabel('Publication status', { exact: true }).selectOption('PUBLISHED');
    await cms.getByRole('button', { name: 'Save content', exact: true }).click();
    await expect(cms).not.toBeVisible();
    await page.goto(`/pages/${slug}`);
    await expect(
      page.getByRole('heading', { name: 'Browser travel guide', exact: true }),
    ).toBeVisible();
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Access & roles', exact: true }).click();
    await page.getByRole('button', { name: 'Create admin role', exact: true }).click();
    const role = page.getByRole('dialog', { name: 'Create admin role', exact: true });
    await role.getByLabel('Role name', { exact: true }).fill(roleName);
    await role.getByLabel('bookings read', { exact: true }).check();
    await role.getByLabel('bookings write', { exact: true }).check();
    await role.getByRole('button', { name: 'Save admin role', exact: true }).click();
    await expect(role).not.toBeVisible();
    expect(
      (await db.adminRole.findUniqueOrThrow({ where: { name: roleName } })).permissions,
    ).toEqual(['bookings:read', 'bookings:write']);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Everything in view.', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: '.local/screenshots/super-admin-mobile.png', fullPage: true });
    expect(errors).toEqual([]);
  } finally {
    const agencies = await db.agency.findMany({ where: { name } }),
      types = await db.documentType.findMany({ where: { name: typeName } }),
      contents = await db.contentEntry.findMany({ where: { slug } }),
      roles = await db.adminRole.findMany({ where: { name: roleName } });
    const docs = await db.verificationDocument.findMany({
      where: { ownerId: { in: agencies.map((a) => a.id) } },
    });
    await db.verificationDocument.deleteMany({ where: { id: { in: docs.map((d) => d.id) } } });
    await db.documentType.deleteMany({ where: { id: { in: types.map((t) => t.id) } } });
    await db.agency.deleteMany({ where: { id: { in: agencies.map((a) => a.id) } } });
    await db.contentEntry.deleteMany({ where: { slug } });
    await db.adminRole.deleteMany({ where: { name: roleName } });
    await db.auditLog.deleteMany({
      where: {
        resourceId: {
          in: [...agencies, ...types, ...contents, ...roles, ...docs].map((r) => r.id),
        },
      },
    });
    for (const path of privatePaths) await unlink(path).catch(() => {});
    await db.session.deleteMany({ where: { id: session.id } });
  }
});
