import dotenv from 'dotenv';
import { createServer } from 'node:http';

const loaded = dotenv.config({ path: '.env.neon-demo', override: true });
if (loaded.error) throw new Error('Private .env.neon-demo was not found.');
if (String(process.env.DEMO_MODE).toLowerCase() !== 'true' || String(process.env.PUBLIC_REGISTRATION_ENABLED).toLowerCase() !== 'false')
  throw new Error('Neon demo flags are not configured safely.');

const pooled = new URL(process.env.DATABASE_URL ?? '');
const direct = new URL(process.env.DATABASE_URL_UNPOOLED ?? '');
const databaseName = decodeURIComponent(direct.pathname.slice(1));
if (!direct.hostname.endsWith('.neon.tech') || process.env.DEMO_TARGET_DATABASE !== databaseName || process.env.DEMO_TARGET_NEON_HOST !== direct.hostname.toLowerCase())
  throw new Error('Neon demo database identity check failed.');
if (decodeURIComponent(pooled.pathname.slice(1)) !== databaseName)
  throw new Error('Pooled and direct Neon URLs must target the same database.');

const tester = process.env.DEMO_ALLOWED_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (tester !== 'tester@example.com' || process.env.ADMIN_EMAIL?.trim().toLowerCase() !== tester || !password || password.length < 20)
  throw new Error('The seeded demo account configuration is incomplete.');

const { prisma } = await import('../backend/src/infrastructure/database/prisma.js');
const migrations = await prisma.$queryRawUnsafe(
  'SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL',
);
const [users, branches, agencies, customers, suppliers, employees, networks, sims, packages, stocks] = await Promise.all([
  prisma.user.count(), prisma.branch.count(), prisma.agency.count(), prisma.customer.count(),
  prisma.supplier.count(), prisma.employee.count(), prisma.network.count(), prisma.sim.count(),
  prisma.package.count(), prisma.stock.count(),
]);
const seededUser = await prisma.user.findUnique({ where: { email: tester }, select: { active: true, registrationStatus: true, role: true } });
if (migrations[0]?.count !== 24) throw new Error('Expected all 24 Prisma migrations to be applied.');
if (users !== 1 || !seededUser?.active || seededUser.registrationStatus !== 'APPROVED' || seededUser.role !== 'ADMIN')
  throw new Error('Expected exactly one active, approved demo administrator.');
if (!branches || !agencies || !customers || !suppliers || !employees || !networks || !sims || !packages || !stocks)
  throw new Error('Fictional demo seed verification failed.');

const { createApp } = await import('../backend/src/create-app.js');
const { businessRouter } = await import('../backend/src/business.js');
const server = createServer(createApp(businessRouter()));
await new Promise((resolveListen, rejectListen) => {
  server.once('error', rejectListen);
  server.listen(0, '127.0.0.1', resolveListen);
});
const address = server.address();
const base = `http://127.0.0.1:${address.port}/api/v1`;

try {
  const health = await fetch(`${base}/health`);
  if (!health.ok || (await health.json()).status !== 'ok') throw new Error('API health check failed.');

  const login = await fetch(`${base}/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: tester, password }),
  });
  if (!login.ok) throw new Error(`Demo login failed with HTTP ${login.status}.`);
  const session = await login.json();

  try {
    const me = await fetch(`${base}/me`, { headers: { authorization: `Bearer ${session.token}` } });
    if (!me.ok || (await me.json()).email !== tester || !me.headers.get('cache-control')?.includes('no-store'))
      throw new Error('Authenticated API access or response cache protection failed.');

    const rejected = await fetch(`${base}/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'unauthorized@example.invalid', password }),
    });
    if (rejected.status !== 401) throw new Error('Non-allowlisted email was not rejected.');

    const registration = await fetch(`${base}/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}),
    });
    if (registration.status !== 403) throw new Error('Public registration was not disabled.');

    const unauthenticated = await fetch(`${base}/me`);
    if (unauthenticated.status !== 401) throw new Error('Unauthenticated API access was not rejected.');
  } finally {
    await fetch(`${base}/logout`, { method: 'POST', headers: { authorization: `Bearer ${session.token}` } });
  }

  console.log(JSON.stringify({
    neonPooledConnectivity: 'PASS',
    directMigrationDatabase: 'PASS',
    appliedMigrations: migrations[0].count,
    fictionalSeed: 'PASS',
    testerLogin: 'PASS',
    authenticatedApi: 'PASS',
    unauthorizedEmail: 'REJECTED',
    unauthenticatedApi: 'REJECTED',
    publicRegistration: 'DISABLED',
    noStoreHeaders: 'PASS',
  }));
} finally {
  await new Promise((resolveClose) => server.close(resolveClose));
  await prisma.$disconnect();
}
