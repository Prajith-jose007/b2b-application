import { config } from 'dotenv';

config({ quiet: true });

const errors = [];
const checks = [];
const env = process.env;
const pass = (name, message) => checks.push({ name, message, ok: true });
const fail = (name, message) => errors.push({ name, message });
const required = (name, message = `Set ${name}.`) => {
  if (!env[name]?.trim()) fail(name, message);
  else pass(name, `${name} is configured.`);
};
const httpsUrl = (raw) => {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  } catch {
    return false;
  }
};
const httpsOrigin = (raw) => {
  if (!httpsUrl(raw)) return false;
  const url = new URL(raw);
  return url.pathname === '/' && !url.search && !url.hash;
};

if (env.NODE_ENV !== 'production')
  fail('NODE_ENV', 'Set NODE_ENV=production in the deployed services.');
else pass('NODE_ENV', 'Production mode is enabled.');
if (env.HOST !== '0.0.0.0')
  fail('HOST', 'Set HOST=0.0.0.0 so the API is reachable inside its container.');
else pass('HOST', 'API binds to the container network.');

required('WEB_ORIGIN', 'Set WEB_ORIGIN to the public HTTPS website origin(s), comma separated.');
if (env.WEB_ORIGIN && env.WEB_ORIGIN.split(',').some((origin) => !httpsOrigin(origin.trim()))) {
  fail('WEB_ORIGIN', 'Every WEB_ORIGIN must be a public HTTPS origin without a path.');
}
required('API_ORIGIN', 'Set API_ORIGIN to the API address reachable by the web service.');
required(
  'API_PUBLIC_URL',
  'Set API_PUBLIC_URL to the public HTTPS API URL for calendar links and callbacks.',
);
if (env.API_PUBLIC_URL && !httpsUrl(env.API_PUBLIC_URL))
  fail('API_PUBLIC_URL', 'API_PUBLIC_URL must be a public HTTPS URL.');

required(
  'DATABASE_URL',
  'Set DATABASE_URL to a managed/native PostgreSQL production database URL.',
);
if (env.DATABASE_URL) {
  try {
    const url = new URL(env.DATABASE_URL);
    if (!['postgres:', 'postgresql:'].includes(url.protocol))
      fail('DATABASE_URL', 'Use a PostgreSQL connection URL.');
    if (['localhost', '127.0.0.1', '::1'].includes(url.hostname) || url.port === '54329') {
      fail(
        'DATABASE_URL',
        'Production must use a separate native PostgreSQL database, not local PGlite/loopback.',
      );
    }
    if (
      !['require', 'verify-ca', 'verify-full'].includes(url.searchParams.get('sslmode') || '') &&
      url.searchParams.get('ssl') !== 'true'
    ) {
      fail(
        'DATABASE_URL',
        'Enable TLS for the production database with sslmode=require (or stronger).',
      );
    }
  } catch {
    fail('DATABASE_URL', 'DATABASE_URL is not a valid URL.');
  }
}

for (const name of ['PAYMENT_SECRET_KEY', 'PAYMENT_PUBLISHABLE_KEY', 'PAYMENT_WEBHOOK_SECRET'])
  required(name);
if (env.PAYMENT_SECRET_KEY && !env.PAYMENT_SECRET_KEY.startsWith('sk_live_'))
  fail('PAYMENT_SECRET_KEY', 'Use a live Stripe secret key for live charges.');
if (env.PAYMENT_PUBLISHABLE_KEY && !env.PAYMENT_PUBLISHABLE_KEY.startsWith('pk_live_'))
  fail('PAYMENT_PUBLISHABLE_KEY', 'Use a live Stripe publishable key.');
if (env.PAYMENT_WEBHOOK_SECRET && !env.PAYMENT_WEBHOOK_SECRET.startsWith('whsec_'))
  fail(
    'PAYMENT_WEBHOOK_SECRET',
    'Use the signing secret from the production Stripe webhook endpoint.',
  );

if (env.MEDIA_STORAGE === 's3') pass('MEDIA_STORAGE', 'Photo storage mode is s3.');
else if (env.MEDIA_STORAGE === 'local')
  pass('MEDIA_STORAGE', 'Photo storage mode is local; persist and back up .local/media.');
else
  fail('MEDIA_STORAGE', 'Use MEDIA_STORAGE=s3 or local explicitly for production.');
if (env.MEDIA_STORAGE === 's3') {
  for (const name of ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_PUBLIC_BASE_URL'])
    required(name);
  if (env.S3_PUBLIC_BASE_URL && !httpsUrl(env.S3_PUBLIC_BASE_URL))
    fail('S3_PUBLIC_BASE_URL', 'Use a public HTTPS CDN or object URL.');
}
for (const name of ['S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_PRIVATE_BUCKET']) required(name);
if (env.DOCUMENT_SCANNER !== 'clamdscan')
  fail(
    'DOCUMENT_SCANNER',
    'Set DOCUMENT_SCANNER=clamdscan and provide a healthy scanner in the API runtime.',
  );

for (const name of ['EMAIL_PROVIDER_API_KEY', 'EMAIL_FROM']) required(name);
for (const name of [
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_WHATSAPP_FROM',
  'TWILIO_WHATSAPP_CONTENT_SID',
  'TWILIO_WHATSAPP_DAY_BEFORE_CONTENT_SID',
  'TWILIO_WHATSAPP_CHECKIN_CONTENT_SID',
])
  required(name);

required(
  'ADMIN_MFA_ENCRYPTION_KEY',
  'Set ADMIN_MFA_ENCRYPTION_KEY to base64 for a random 32-byte key.',
);
if (env.ADMIN_MFA_ENCRYPTION_KEY) {
  const key = Buffer.from(env.ADMIN_MFA_ENCRYPTION_KEY, 'base64');
  if (key.length !== 32)
    fail('ADMIN_MFA_ENCRYPTION_KEY', 'The decoded MFA encryption key must be exactly 32 bytes.');
}
required(
  'AIRBNB_CALENDAR_ENCRYPTION_KEY',
  'Set AIRBNB_CALENDAR_ENCRYPTION_KEY to a random secret with at least 32 characters.',
);
if (env.AIRBNB_CALENDAR_ENCRYPTION_KEY && env.AIRBNB_CALENDAR_ENCRYPTION_KEY.length < 32) {
  fail('AIRBNB_CALENDAR_ENCRYPTION_KEY', 'Use at least 32 characters.');
}

console.log('Roam production release preflight');
for (const item of checks) console.log(`PASS  ${item.message}`);
for (const item of errors) console.log(`FAIL  ${item.message}`);
if (!env.REDIS_URL)
  console.log(
    'NOTE  REDIS_URL is unset; durable database jobs are used. Run one API instance unless shared dispatch is configured.',
  );
console.log(`\n${checks.length} configured, ${errors.length} release blocker(s).`);
if (errors.length) process.exitCode = 1;
