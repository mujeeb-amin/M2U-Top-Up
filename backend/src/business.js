import { post, dr, cr, balance, ensureLedger, accounts } from './finance.js';
import { accountingScope, assertBranchLedgerComplete } from './accounting-scope.js';
import { postingScope, verifiedCashBalance } from './organization.js';
import {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
  createHash,
} from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { Client as PgClient } from 'pg';
import { access, chmod, lstat, mkdir, readdir, rename, stat, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { json, Router } from 'express';
import packageJson from '../../package.json' with { type: 'json' };
import {
  readSettings, updateSettings, publicBranding, readDisplayPreferences,
  readSecuritySettings, registrationStatus, isDemoMode, needsSettingsReauthentication,
} from './system-settings.js';
import {
  canAccess,
  hasModulePermission,
  recordScope,
  stockScope as assignedStocks,
} from './access.js';
import {
  registerCorrectionRoutes,
  financeReversalReference,
  reverseFinanceOperation,
  reversePurchase,
  reverseTransfer,
} from './corrections.js';
import { buildListQuery, dateBoundary, listPage } from './list-query.js';
import { accrueSaleCommission } from './commission.js';
import { registerAllocationRoutes } from './allocations.js';
import { approveAllocation } from './allocations.js';
import { registerFxRoutes } from './fx.js';
import { approveFx } from './fx.js';
import { registerNotificationRoutes } from './notifications.js';
import { registerPeriodRoutes } from './periods.js';
import {
  emailOtpHmac,
  emailOtpMatches,
  generateEmailOtp,
  sendEmailOtp,
  normalizeEmail,
} from './email-otp.js';
import {
  authStateFingerprint, packOtpProof, unpackOtpProof, challengeUsable,
  legacyMigrationRequired, loginPurposes, changePurposes, OTP_LIFETIME_MS, CHALLENGE_LIFETIME_MS,
} from './auth-state.js';
import { prisma as db } from './infrastructure/database/prisma.js';
const hash = (v) => createHash('sha256').update(v).digest('hex');
export function passwordHash(v) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(v, salt, 64).toString('hex');
}
function verify(v, h) {
  const [salt, digest] = h.split(':');
  if (!salt || !digest || !/^[a-f0-9]{128}$/.test(digest)) return false;
  return timingSafeEqual(Buffer.from(digest, 'hex'), scryptSync(v, salt, 64));
}
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const str = (v, max = 160) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max)
    fail('Invalid required text');
  return v.trim();
};
const money = (v, zero = false) => {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(v))) fail('Invalid amount');
  const [a, b = ''] = String(v).split('.');
  const n = BigInt(a) * 100n + BigInt(b.padEnd(2, '0'));
  if (!zero && n === 0n) fail('Amount must be positive');
  return n;
};
const ref = (v) => str(v, 100);
const safeUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone ?? '',
  role: u.role,
  permissions: u.permissions ?? [],
  permissionsConfigured: Boolean(u.permissionsConfigured),
  branchId: u.branchId ?? null,
  agencyId: u.agencyId ?? null,
  employeeId: u.employeeId ?? null,
  active: u.active !== false,
  emailVerified: Boolean(u.emailVerifiedAt),
});
const permissionKeys = new Set([
  'sales', 'purchases', 'approvals', 'stocks', 'transfers',
  'stock-adjustments', 'movements', 'reconciliation', 'networks', 'sims',
  'packages', 'customers', 'suppliers', 'branches', 'agencies', 'finance',
  'statements', 'commissions', 'foreignExchange', 'journals', 'balances',
  'accountingPeriods', 'employees', 'reports', 'users', 'audit',
  'approval-settings', 'legacy-ledger-reconciliation',
]);
const userPermissions = (value) => {
  if (!Array.isArray(value) || value.some((permission) => !permissionKeys.has(permission)))
    fail('Invalid user permissions');
  return { permissions: [...new Set(value)], permissionsConfigured: true };
};
const canReadModule = (user, roles, permission) =>
  roles.includes(user.role) || hasModulePermission(user, permission);
const backupFolder = () => {
  if (process.env.NODE_ENV === 'production' && !process.env.BACKUP_DIR)
    fail('Private BACKUP_DIR must be configured', 503);
  return resolve(import.meta.dirname, '..', process.env.BACKUP_DIR || 'data/backups');
};
const backupIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let databaseBackupInProgress = false;
function backupEnvironment() {
  let connection;
  try {
    connection = new URL(process.env.DATABASE_URL);
  } catch {
    fail('Database connection is not configured for backups', 500);
  }
  if (!['postgres:', 'postgresql:'].includes(connection.protocol))
    fail('Database backups require PostgreSQL', 500);
  const database = decodeURIComponent(connection.pathname.replace(/^\//, ''));
  if (!database || !connection.hostname || !connection.username)
    fail('Database connection is not configured for backups', 500);
  const env = {
    ...process.env,
    PGHOST: connection.hostname.replace(/^\[|\]$/g, ''),
    PGPORT: connection.port || '5432',
    PGDATABASE: database,
    PGUSER: decodeURIComponent(connection.username),
    PGPASSWORD: decodeURIComponent(connection.password),
    PGCONNECT_TIMEOUT: '15',
  };
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'sslpassword']) {
    const value = connection.searchParams.get(key);
    if (value) env[`PG${key.toUpperCase()}`] = value;
  }
  return env;
}
async function pgDumpCommand() {
  if (process.env.PG_DUMP_PATH) return process.env.PG_DUMP_PATH;
  if (process.platform === 'win32') {
    const root = join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
    const versions = await readdir(root, { withFileTypes: true }).catch(() => []);
    versions.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
    for (const version of versions) {
      if (!version.isDirectory()) continue;
      const candidate = join(root, version.name, 'bin', 'pg_dump.exe');
      try { await access(candidate); return candidate; } catch { /* try the next installed client */ }
    }
  }
  return 'pg_dump';
}
async function pgRestoreCommand() {
  if (process.env.PG_RESTORE_PATH) return process.env.PG_RESTORE_PATH;
  if (process.platform === 'win32') {
    const root = join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
    const versions = await readdir(root, { withFileTypes: true }).catch(() => []);
    versions.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
    for (const version of versions) {
      if (!version.isDirectory()) continue;
      const candidate = join(root, version.name, 'bin', 'pg_restore.exe');
      try { await access(candidate); return candidate; } catch { /* try the next installed client */ }
    }
  }
  return 'pg_restore';
}
async function runPgDump(outputPath) {
  const command = await pgDumpCommand();
  return new Promise((resolveDump, rejectDump) => {
    let stderr = '';
    let child;
    try {
      child = spawn(
        command,
        ['--format=custom', '--no-owner', '--no-acl', '--file', outputPath],
        { env: backupEnvironment(), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
      );
    } catch (error) {
      rejectDump(error);
      return;
    }
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 12000) stderr += chunk;
    });
    child.once('error', rejectDump);
    child.once('close', (code) => {
      if (code === 0) resolveDump();
      else rejectDump(new Error(stderr.trim() || `pg_dump exited with code ${code}`));
    });
  });
}
async function listDatabaseBackups() {
  let names;
  try {
    names = await readdir(backupFolder());
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const rows = await Promise.all(names
    .filter((name) => name.endsWith('.dump') && backupIdPattern.test(name.slice(0, -5)))
    .map(async (name) => {
      const info = await lstat(join(backupFolder(), name));
      if (!info.isFile()) return null;
      return {
        id: name.slice(0, -5),
        createdAt: info.mtime.toISOString(),
        sizeBytes: info.size,
      };
    }));
  return rows.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
async function createDatabaseBackup() {
  const id = randomUUID();
  const directory = backupFolder();
  const destination = join(directory, `${id}.dump`);
  const temporary = join(directory, `.${id}.tmp`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (!(await lstat(directory)).isDirectory()) fail('Backup directory is not a private directory', 503);
  try {
    await runPgDump(temporary);
    if (process.platform !== 'win32') await chmod(temporary, 0o600);
    await rename(temporary, destination);
    const info = await stat(destination);
    return { id, createdAt: info.mtime.toISOString(), sizeBytes: info.size };
  } catch (error) {
    await unlink(temporary).catch(() => {});
    console.error('Database backup failed:', error.message);
    fail('Unable to create database backup. Confirm pg_dump is installed and the database is reachable.', 500);
  }
}
function maintenanceConnection(database = 'postgres') {
  const source = new URL(process.env.DATABASE_URL);
  source.pathname = `/${database}`;
  return source;
}
async function restoreIntoNewDatabase(id, targetDatabase) {
  const sourceUrl = new URL(process.env.DATABASE_URL);
  const activeDatabase = decodeURIComponent(sourceUrl.pathname.replace(/^\//, ''));
  if (targetDatabase === activeDatabase || ['postgres', 'template0', 'template1'].includes(targetDatabase))
    fail('Restore target must be a new isolated database', 400);
  const archive = join(backupFolder(), `${id}.dump`);
  let info;
  try { info = await lstat(archive); } catch (error) { if (error.code === 'ENOENT') fail('Backup not found', 404); throw error; }
  if (!info.isFile()) fail('Backup not found', 404);
  const maintenance = new PgClient({ connectionString: maintenanceConnection().href });
  let created = false;
  let maintenanceConnected = false;
  try {
    await maintenance.connect();
    maintenanceConnected = true;
    await maintenance.query(`CREATE DATABASE "${targetDatabase}"`);
    created = true;
  } catch (error) {
    console.error('Unable to create isolated restore database:', error.message);
    fail('Unable to create an isolated restore database.', 500);
  } finally { if (maintenanceConnected) await maintenance.end(); }
  const env = { ...backupEnvironment(), PGDATABASE: targetDatabase };
  const command = await pgRestoreCommand();
  try {
    await new Promise((resolveRestore, rejectRestore) => {
      let stderr = '';
      const child = spawn(command, ['--no-owner', '--no-acl', '--exit-on-error', '--dbname', targetDatabase, archive], {
        env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => { if (stderr.length < 12000) stderr += chunk; });
      child.once('error', rejectRestore);
      child.once('close', (code) => code === 0 ? resolveRestore() : rejectRestore(new Error(stderr.trim() || `pg_restore exited with code ${code}`)));
    });
  } catch (error) {
    if (created) {
      const cleanup = new PgClient({ connectionString: maintenanceConnection().href });
      await cleanup.connect();
      try {
        const active = await cleanup.query('SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = $1', [targetDatabase]);
        if (!active.rows[0]?.count) await cleanup.query(`DROP DATABASE "${targetDatabase}"`);
        else console.error('Failed restore database retained for manual cleanup.');
      } finally { await cleanup.end(); }
    }
    console.error('Database restore failed:', error.message);
    fail('Unable to restore this backup into an isolated database.', 500);
  }
  return { database: targetDatabase, restoredAt: new Date().toISOString() };
}
const assertStockScope = (stock, u) => {
  if (
    (u.role === 'BRANCH_MANAGER' && stock.branchId !== u.branchId) ||
    (u.role === 'AGENCY' && stock.agencyId !== u.agencyId)
  )
    fail('Record outside assigned scope', 403);
};
const tx = (fn) => db.$transaction(fn, { isolationLevel: 'Serializable' });
const audit = (t, u, action, reference) =>
  t.auditLog.create({ data: { actorId: u.id, action, reference } });
const movement = (t, u, stockId, reference, kind, amount) =>
  t.movement.create({
    data: { actorId: u.id, stockId, reference, kind, amount },
  });
const byId = async (t, model, id) => {
  const v = await t[model].findUnique({ where: { id: str(id) } });
  if (!v) fail('Record not found', 404);
  return v;
};
async function activeRecord(t, model, id) {
  const row = await byId(t, model, id);
  if (!row.active) fail('This record is inactive', 409);
  return row;
}

async function validateStockForPosting(t, stock) {
  if (!stock.active) fail('This record is inactive', 409);
  await activeRecord(t, 'branch', stock.branchId);
  if (stock.agencyId) await activeRecord(t, 'agency', stock.agencyId);
  const sim = await activeRecord(t, 'sim', stock.simId);
  await activeRecord(t, 'network', sim.networkId);
  return sim;
}

const optionalText = (value) =>
  value === undefined || value === null || value === '' ? '' : str(value);
const phoneText = (value, required = false) => {
  if ((value === undefined || value === null || value === '') && !required) return '';
  const phone = str(value, 32);
  const digits = phone.replace(/\D/g, '');
  if (!/^\+?[0-9](?:[0-9\s().-]*[0-9])?$/.test(phone) || digits.length < 7 || digits.length > 15) fail('Invalid phone number');
  return phone;
};
const activeFlag = (value) => {
  if (value === undefined || value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  fail('Invalid active flag');
};

const references = {
  branches: [
    ['agency', 'branchId'],
    ['stock', 'branchId'],
    ['user', 'branchId'],
    ['customer', 'branchId'],
  ],
  networks: [
    ['sim', 'networkId'],
    ['package', 'networkId'],
  ],
  sims: [['stock', 'simId']],
  suppliers: [
    ['purchase', 'supplierId'],
    ['journalLine', 'partyId'],
  ],
  customers: [
    ['sale', 'customerId'],
    ['journalLine', 'partyId'],
  ],
  agencies: [
    ['stock', 'agencyId'],
    ['user', 'agencyId'],
    ['agency', 'parentId'],
    ['customer', 'agencyId'],
  ],
  stocks: [
    ['purchase', 'stockId'],
    ['sale', 'stockId'],
    ['transfer', 'sourceId'],
    ['transfer', 'destinationId'],
    ['movement', 'stockId'],
  ],
  employees: [['journalLine', 'partyId']],
};

async function hasHistory(t, resource, id) {
  for (const [model, field] of references[resource] ?? []) {
    if (
      await t[model].findFirst({ where: { [field]: id }, select: { id: true } })
    )
      return true;
  }
  return false;
}

async function validateMaster(t, resource, user, data, current) {
  const changed = (key) =>
    !current || (Object.hasOwn(data, key) && data[key] !== current[key]);
  const value = (key) =>
    Object.hasOwn(data, key) ? data[key] : current?.[key];
  if (resource === 'branches' && current && changed('code'))
    fail('Branch code cannot change');
  if (['stocks', 'agencies', 'customers'].includes(resource)) {
    const agencyId = value('agencyId');
    const branchId = value('branchId');
    if (resource === 'customers') {
      if (
        user.role === 'AGENCY' &&
        ((agencyId && agencyId !== user.agencyId) ||
          (current && changed('agencyId')))
      )
        fail('Customer outside assigned scope', 403);
      if (
        user.role === 'BRANCH_MANAGER' &&
        ((branchId && branchId !== user.branchId) ||
          (current && changed('branchId')))
      )
        fail('Customer outside assigned scope', 403);
      if (user.role === 'AGENCY') {
        if (
          (data.creditLimit ?? 0n) !== (current?.creditLimit ?? 0n) &&
          Object.hasOwn(data, 'creditLimit')
        )
          fail('Agency users cannot change credit limits', 403);
        if (!current) data.agencyId = user.agencyId;
      }
      if (!current && user.role === 'BRANCH_MANAGER')
        data.branchId = user.branchId;
    }
    if (value('agencyId') && (changed('branchId') || changed('agencyId'))) {
      const agency = await activeRecord(t, 'agency', value('agencyId'));
      if (value('branchId') && agency.branchId !== value('branchId'))
        fail('Agency branch mismatch');
      if (user.role === 'BRANCH_MANAGER' && agency.branchId !== user.branchId)
        fail('Customer outside assigned scope', 403);
      if (resource === 'customers') data.branchId = agency.branchId;
    }
    if ((changed('branchId') || changed('agencyId')) && value('branchId'))
      await activeRecord(t, 'branch', value('branchId'));
    const scopeChanged =
      changed('branchId') ||
      changed('agencyId') ||
      (resource === 'stocks' && changed('simId'));
    if (current && scopeChanged && (await hasHistory(t, resource, current.id)))
      fail('A record with history cannot change its assignment', 409);
  }
  if (
    resource === 'agencies' &&
    value('parentId') &&
    (changed('parentId') || changed('branchId'))
  ) {
    let id = value('parentId');
    const visited = new Set(current ? [current.id] : []);
    while (id) {
      if (visited.has(id)) fail('Agency hierarchy contains a cycle');
      visited.add(id);
      const parent = await byId(t, 'agency', id);
      if (parent.branchId !== value('branchId')) fail('Parent branch mismatch');
      if (!parent.active) fail('This record is inactive', 409);
      id = parent.parentId;
    }
  }
  if (resource === 'stocks' && changed('simId'))
    await activeRecord(t, 'sim', value('simId'));
  if (['sims', 'packages'].includes(resource) && changed('networkId')) {
    if (
      current &&
      resource === 'sims' &&
      (await hasHistory(t, resource, current.id))
    )
      fail('A SIM with inventory cannot change its network', 409);
    await activeRecord(t, 'network', value('networkId'));
  }
}
const stockCost = (s, n) => {
  const total = s.available + s.reserved;
  if (total < n || total === 0n) fail('Insufficient inventory');
  return (s.value * n) / total;
};
const assignmentRelations = {
  branch: { select: { active: true } },
  agency: { select: { active: true, branch: { select: { active: true } } } },
};
function assertAssignment(user) {
  if (user.role === 'BRANCH_MANAGER' && !user.branch?.active)
    fail('An active branch assignment is required', 403);
  if (
    user.role === 'AGENCY' &&
    (!user.agency?.active || !user.agency.branch.active)
  )
    fail('An active agency assignment is required', 403);
}
const userRoles = [
  'ADMIN',
  'MANAGER',
  'ACCOUNTANT',
  'SALES',
  'PURCHASE',
  'AUDITOR',
  'BRANCH_MANAGER',
  'AGENCY',
];
async function userAssignment(t, role, input, current = {}) {
  if (!userRoles.includes(role)) fail('Unsupported role');
  const branchId =
    role === 'BRANCH_MANAGER' ? str(input.branchId ?? current.branchId) : null;
  const agencyId =
    role === 'AGENCY' ? str(input.agencyId ?? current.agencyId) : null;
  if (branchId) await activeRecord(t, 'branch', branchId);
  if (agencyId) {
    const agency = await activeRecord(t, 'agency', agencyId);
    await activeRecord(t, 'branch', agency.branchId);
  }
  return { branchId, agencyId };
}

function passwordInput(value, minimum) {
  if (typeof value !== 'string' || value.length < minimum || value.length > 256)
    fail(`Use a password between ${minimum} and 256 characters`);
  return value;
}

async function reauthenticateSettings(t, actor, credentials, requireEmailOtp) {
  if (typeof credentials?.password !== 'string' || credentials.password.length > 256 ||
      !verify(credentials.password, actor.passwordHash))
    fail('Reauthentication failed', 403);
  if (requireEmailOtp && !actor.emailVerifiedAt) fail('Verify your email address before changing security settings', 403);
}
function redact(path, row, user) {
  if (path === 'sales' && row.status === 'DRAFT')
    row.canEditDraft =
      ['ADMIN', 'MANAGER'].includes(user.role) || row.actorId === user.id;
  if (user.role !== 'AGENCY') return row;
  if (path === 'stocks') delete row.value;
  if (path === 'agencies') delete row.parentId;
  if (path === 'sales') {
    if (row.status !== 'DRAFT' || row.actorId !== user.id) delete row.paid;
    delete row.cost;
  }
  delete row.actorId;
  return row;
}
let lastAuthStateCleanup = 0;
async function cleanupAuthState() {
  if (Date.now() - lastAuthStateCleanup < 5 * 60_000) return;
  lastAuthStateCleanup = Date.now();
  const expiredBefore = new Date(Date.now() - 5 * 60_000);
  await Promise.all([
    db.authRateLimit.deleteMany({ where: { expiresAt: { lt: expiredBefore } } }),
    db.loginChallenge.deleteMany({ where: { expiresAt: { lt: expiredBefore } } }),
  ]);
}
async function consumeRateLimit(key, maximum, windowMs) {
  await cleanupAuthState();
  const rows = await db.$queryRawUnsafe(
    `INSERT INTO "AuthRateLimit" ("key", "count", "expiresAt", "updatedAt")
     VALUES ($1, 1, now() + ($3::double precision * interval '1 millisecond'), now())
     ON CONFLICT ("key") DO UPDATE SET
       "count" = CASE WHEN "AuthRateLimit"."expiresAt" <= now() THEN 1 ELSE "AuthRateLimit"."count" + 1 END,
       "expiresAt" = CASE WHEN "AuthRateLimit"."expiresAt" <= now() THEN now() + ($3::double precision * interval '1 millisecond') ELSE "AuthRateLimit"."expiresAt" END,
       "updatedAt" = now()
     RETURNING "count", ("count" <= $2::integer) AS "allowed"`,
    hash(key), maximum, windowMs,
  );
  if (!rows[0]?.allowed)
    fail('Too many attempts. Try again later.', 429);
}
function maskEmail(value) {
  const [local = '', domain = ''] = value.split('@');
  const [host = '', ...suffix] = domain.split('.');
  return `${local.slice(0, 1)}${local.length > 1 ? '***' : '**'}@${host.slice(0, 1)}***${suffix.length ? `.${suffix.join('.')}` : ''}`;
}
async function requireChangeSession(t, token, userId) {
  if (!token) fail('Login required', 401);
  const session = await t.session.findUnique({ where: { tokenHash: hash(token) } });
  if (!session || session.userId !== userId || session.expiresAt <= new Date())
    fail('Session expired', 401);
  return session;
}
const bearerToken = (req) => req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];

async function startEmailOtp(user, purpose, ip, recipientEmail = user.email, emailSender = sendEmailOtp, options = {}) {
  const destination = normalizeEmail(recipientEmail);
  const deliveryAddress = purpose === 'EMAIL_CHANGE_OLD' ? normalizeEmail(user.email) : destination;
  if (!destination || !deliveryAddress) fail('Invalid email address');
  if (legacyMigrationRequired(user)) fail('Account requires authorized migration', 403);
  await consumeRateLimit(`email-otp-send-user:${user.id}`, 10, 15 * 60_000);
  await consumeRateLimit(`email-otp-send-ip:${ip}`, 30, 15 * 60_000);
  // The second mailbox is contacted immediately only after successful
  // consumption of the first mailbox challenge.
  if (!options.verifiedOld)
    await consumeRateLimit(`email-otp-cooldown:${user.id}`, 1, 60_000);
  const challenge = randomBytes(32).toString('hex');
  const challengeHash = hash(challenge);
  const now = new Date();
  const rowAndCode = await tx(async (t) => {
    const current = await t.user.findUnique({ where: { id: user.id } });
    if (!current?.active || current.registrationStatus !== 'APPROVED' || legacyMigrationRequired(current))
      fail('Invalid credentials', 401);
    const session = changePurposes.includes(purpose)
      ? await requireChangeSession(t, options.token, user.id) : null;
    const state = authStateFingerprint(current, session?.id);
    if (state !== authStateFingerprint(user, session?.id)) fail('Invalid credentials', 401);
    if (options.verifiedOld && options.verifiedOld.state !== state) fail('Invalid credentials', 401);
    let previous = null;
    if (options.previousHash) {
      previous = await t.loginChallenge.findUnique({ where: { tokenHash: options.previousHash } });
      if (!challengeUsable(previous, +now, ip, { resend: true }) ||
          previous.userId !== current.id || previous.purpose !== purpose ||
          previous.recipientEmail !== destination || !unpackOtpProof(previous.otpHmac, state))
        fail('Invalid credentials', 401);
    }
    const createdAt = previous?.createdAt ?? options.verifiedOld?.createdAt ?? now;
    const expiresAt = new Date(Math.min(+now + OTP_LIFETIME_MS, +createdAt + CHALLENGE_LIFETIME_MS));
    if (expiresAt <= now) fail('Invalid credentials', 401);
    let code;
    do {
      code = generateEmailOtp();
    } while (previous && emailOtpMatches(unpackOtpProof(previous.otpHmac, state), code, {
      challengeHash: previous.tokenHash, userId: current.id, recipient: destination, purpose, state,
    }));
    const digest = emailOtpHmac({ challengeHash, userId: current.id, recipient: destination, purpose, state, code });
    const purposes = changePurposes.includes(purpose) ? changePurposes : loginPurposes;
    await t.loginChallenge.deleteMany({ where: { userId: user.id, purpose: { in: purposes } } });
    const row = await t.loginChallenge.create({ data: {
      tokenHash: challengeHash, otpHmac: packOtpProof(state, digest), purpose,
      sentAt: now, createdAt, recipientEmail: destination, userId: user.id, ip, expiresAt,
    } });
    await audit(t, current, changePurposes.includes(purpose) ? 'EMAIL_CHANGE_OTP_REQUESTED' : 'EMAIL_OTP_REQUESTED', purpose);
    return { row, code };
  });
  try {
    const settings = await db.systemSettings.findUnique({
      where: { id: 1 },
      select: { systemName: true, companyName: true, defaultLanguage: true },
    });
    await emailSender({
      to: deliveryAddress, code: rowAndCode.code,
      language: settings?.defaultLanguage ?? 'en',
      systemName: settings?.systemName, companyName: settings?.companyName,
    });
  } catch {
    await db.loginChallenge.deleteMany({ where: { tokenHash: challengeHash } });
    await tx((t) => audit(t, user, 'EMAIL_OTP_DELIVERY_FAILED', purpose)).catch(() => {});
    fail('Unable to send a verification email. Try again later.', 503);
  }
  return {
    challenge, email: maskEmail(deliveryAddress), expiresAt: rowAndCode.row.expiresAt,
    resendAt: new Date(now.getTime() + 60_000), purpose,
  };
}
function challengeResponse(res, result) {
  return res.status(202).json({
    emailOtpRequired: true,
    challenge: result.challenge,
    maskedEmail: result.email,
    expiresAt: result.expiresAt,
    resendAt: result.resendAt,
    purpose: result.purpose,
  });
}
export function businessRouter({ sendOtp = sendEmailOtp } = {}) {
  const r = Router();
  r.get('/branding', async (_req, res) => {
    res.json(publicBranding(await readSettings(db)));
  });
  r.get('/display-preferences', async (_req, res) => {
    res.json(await readDisplayPreferences(db));
  });
  r.get('/registration-status', async (_req, res) => {
    const policy = await readSecuritySettings(db);
    const { enabled, requireApproval } = registrationStatus(policy);
    res.json({ enabled, requireApproval, passwordMinLength: policy.passwordMinLength });
  });
  r.post('/register', async (req, res) => {
    if (!registrationStatus(await readSecuritySettings(db)).enabled) fail('Public registration is disabled', 403);
    const ip = req.ip || 'unknown';
    await consumeRateLimit(`registration:${ip}`, 5, 60 * 60_000);
    const name = str(req.body?.name, 160);
    const email = normalizeEmail(req.body?.email);
    const phone = phoneText(req.body?.phone, true);
    if (!email) fail('Invalid email address');
    const requiresApproval = await tx(async (t) => {
      const policy = await readSecuritySettings(t);
      const status = registrationStatus(policy);
      if (!status.enabled) fail('Public registration is disabled', 403);
      const password = passwordInput(req.body?.password, policy.passwordMinLength);
      if (password !== req.body?.confirmPassword) fail('Passwords do not match');
      // The same response is returned for a new or existing email.
      await t.user.createMany({ skipDuplicates: true, data: {
        name, email, phone, passwordHash: passwordHash(password), role: 'SALES',
        permissions: [], permissionsConfigured: true, active: !status.requireApproval,
        registrationStatus: status.requireApproval ? 'PENDING' : 'APPROVED',
      } });
      return status.requireApproval;
    });
    res.status(202).json({ code: requiresApproval ? 'REGISTRATION_PENDING' : 'REGISTRATION_APPROVED' });
  });
  r.post('/login', async (req, res) => {
    const email = normalizeEmail(req.body?.email),
      password = req.body?.password;
    const demoMode = isDemoMode();
    const demoAllowedEmail = process.env.DEMO_ALLOWED_EMAIL?.trim().toLowerCase();
    if (demoMode && (!demoAllowedEmail || email !== demoAllowedEmail))
      fail('Invalid credentials', 401);
    if (!email || typeof password !== 'string' || password.length > 256)
      fail('Invalid credentials', 401);
    const now = Date.now();
    const policy = await readSecuritySettings(db);
    for (const [key, max] of [
      [`ip:${req.ip}`, 100],
      [`user:${email}`, policy.loginAttemptLimit],
    ]) {
      await consumeRateLimit(`login:${key}`, max, 60_000);
    }
    const u = await db.user.findUnique({
      where: { email },
      include: assignmentRelations,
    });
    if (!u || !u.active || u.registrationStatus !== 'APPROVED' || !verify(password, u.passwordHash))
      fail('Invalid credentials', 401);
    assertAssignment(u);
    if (legacyMigrationRequired(u)) fail('Account requires authorized migration', 403);
    if (u.role === 'ADMIN' || policy.requireEmailOtp || !u.emailVerifiedAt) {
      const purpose = u.emailVerifiedAt ? 'LOGIN' : 'VERIFY_EMAIL';
      return challengeResponse(res, await startEmailOtp(u, purpose, req.ip || 'unknown', u.email, sendOtp));
    }
    const token = randomBytes(32).toString('hex');
    const signedIn = await tx(async (t) => {
      const current = await t.user.findUnique({ where: { id: u.id }, include: assignmentRelations });
      if (!current?.active || current.registrationStatus !== 'APPROVED' || authStateFingerprint(current) !== authStateFingerprint(u) || !current.emailVerifiedAt)
        fail('Invalid credentials', 401);
      const currentPolicy = await readSecuritySettings(t);
      if (current.role === 'ADMIN' || currentPolicy.requireEmailOtp || legacyMigrationRequired(current))
        fail('Sign in again to verify your email', 401);
      const { sessionTimeoutMinutes } = currentPolicy;
      await t.session.create({
        data: { tokenHash: hash(token), userId: current.id, createdAt: new Date(now), expiresAt: new Date(now + sessionTimeoutMinutes * 60_000) },
      });
      await audit(t, current, 'PASSWORD_LOGIN', current.id);
      return current;
    });
    res.json({ token, user: safeUser(signedIn) });
  });
  r.post('/login/verify-email-otp', async (req, res) => {
    const challenge = req.body?.challenge;
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (typeof challenge !== 'string' || !/^[a-f0-9]{64}$/.test(challenge) || !/^\d{6}$/.test(code))
      fail('Invalid credentials', 401);
    const ip = req.ip || 'unknown';
    const challengeHash = hash(challenge);
    await consumeRateLimit(`email-otp-verify-ip:${ip}`, 30, 15 * 60_000);
    const pending = await db.loginChallenge.findUnique({ where: { tokenHash: challengeHash } });
    if (!challengeUsable(pending, Date.now(), ip)) fail('Invalid credentials', 401);
    await consumeRateLimit(`email-otp-verify-user:${pending.userId}`, 15, 15 * 60_000);
    const token = randomBytes(32).toString('hex');
    const outcome = await tx(async (t) => {
      const row = await t.loginChallenge.findUnique({ where: { tokenHash: challengeHash } });
      const now = Date.now();
      if (!challengeUsable(row, now, ip)) return null;
      const current = await t.user.findUnique({ where: { id: row.userId }, include: assignmentRelations });
      if (!current?.active || current.registrationStatus !== 'APPROVED' || legacyMigrationRequired(current) ||
          (isDemoMode() && current.email.toLowerCase() !== process.env.DEMO_ALLOWED_EMAIL?.trim().toLowerCase())) return null;
      assertAssignment(current);
      const changing = changePurposes.includes(row.purpose);
      const session = changing ? await requireChangeSession(t, bearerToken(req), current.id) : null;
      const state = authStateFingerprint(current, session?.id);
      const digest = unpackOtpProof(row.otpHmac, state);
      if (!digest || !normalizeEmail(row.recipientEmail)) return null;
      const attempt = await t.loginChallenge.updateMany({
        where: { tokenHash: challengeHash, expiresAt: { gt: new Date(now) }, attempts: { lt: 5 } },
        data: { attempts: { increment: 1 } },
      });
      if (!attempt.count || !emailOtpMatches(digest, code, {
        challengeHash, userId: current.id, recipient: row.recipientEmail, purpose: row.purpose, state,
      })) return null;
      const consumed = await t.loginChallenge.deleteMany({ where: { tokenHash: challengeHash, otpHmac: row.otpHmac } });
      if (consumed.count !== 1) return null;
      if (row.purpose === 'EMAIL_CHANGE_OLD') {
        await audit(t, current, 'OLD_EMAIL_OWNERSHIP_VERIFIED', current.id);
        return { next: true, current, destination: row.recipientEmail, state, createdAt: row.createdAt };
      }
      if (row.purpose === 'EMAIL_CHANGE_NEW') {
        const emailOwner = await t.user.findUnique({ where: { email: row.recipientEmail } });
        if (emailOwner && emailOwner.id !== current.id) return null;
        await t.user.update({ where: { id: current.id }, data: { email: row.recipientEmail, emailVerifiedAt: new Date() } });
        await t.session.deleteMany({ where: { userId: current.id } });
        await t.loginChallenge.deleteMany({ where: { userId: current.id } });
        await audit(t, current, 'EMAIL_ADDRESS_CHANGED', current.id);
        return { emailChanged: true };
      }
      if (!loginPurposes.includes(row.purpose) || current.email.toLowerCase() !== row.recipientEmail) return null;
      if (!current.emailVerifiedAt) {
        current.emailVerifiedAt = new Date();
        await t.user.update({ where: { id: current.id }, data: { emailVerifiedAt: current.emailVerifiedAt } });
        await audit(t, current, 'EMAIL_OWNERSHIP_VERIFIED', current.id);
      }
      const { sessionTimeoutMinutes } = await readSecuritySettings(t);
      await t.session.create({
        data: { tokenHash: hash(token), userId: current.id, createdAt: new Date(now), expiresAt: new Date(now + sessionTimeoutMinutes * 60_000) },
      });
      await audit(t, current, 'EMAIL_OTP_LOGIN_VERIFIED', current.id);
      return { token, user: safeUser(current) };
    });
    if (!outcome) fail('Invalid credentials', 401);
    if (outcome.next) return challengeResponse(res, await startEmailOtp(
      outcome.current, 'EMAIL_CHANGE_NEW', ip, outcome.destination, sendOtp,
      { token: bearerToken(req), verifiedOld: { state: outcome.state, createdAt: outcome.createdAt } },
    ));
    res.json(outcome);
  });
  r.post('/login/resend-email-otp', async (req, res) => {
    const challenge = req.body?.challenge;
    if (typeof challenge !== 'string' || !/^[a-f0-9]{64}$/.test(challenge)) fail('Invalid credentials', 401);
    const ip = req.ip || 'unknown';
    await consumeRateLimit(`email-otp-resend-ip:${ip}`, 30, 15 * 60_000);
    const previousHash = hash(challenge);
    const previous = await db.loginChallenge.findUnique({ where: { tokenHash: previousHash } });
    if (!challengeUsable(previous, Date.now(), ip, { resend: true })) fail('Invalid credentials', 401);
    if (Date.now() - +previous.sentAt < 60_000) fail('Too many attempts. Try again later.', 429);
    const user = await db.user.findUnique({ where: { id: previous.userId } });
    if (!user?.active || user.registrationStatus !== 'APPROVED' || legacyMigrationRequired(user) ||
        (isDemoMode() && user.email.toLowerCase() !== process.env.DEMO_ALLOWED_EMAIL?.trim().toLowerCase()))
      fail('Invalid credentials', 401);
    return challengeResponse(res, await startEmailOtp(user, previous.purpose, ip, previous.recipientEmail, sendOtp,
      { previousHash, token: bearerToken(req) }));
  });
  r.post('/login/cancel-email-otp', async (req, res) => {
    const challenge = req.body?.challenge;
    if (typeof challenge === 'string' && /^[a-f0-9]{64}$/.test(challenge))
      await db.loginChallenge.deleteMany({ where: { tokenHash: hash(challenge), ip: req.ip || 'unknown' } });
    res.json({ cancelled: true });
  });
  r.use(async (req, res, next) => {
    const token = req.headers.authorization?.match(
      /^Bearer ([a-f0-9]{64})$/,
    )?.[1];
    if (!token) fail('Login required', 401);
    const s = await db.session.findUnique({
      where: { tokenHash: hash(token) },
      include: { user: { include: assignmentRelations } },
    });
    if (!s || s.expiresAt < new Date() || !s.user.active || s.user.registrationStatus !== 'APPROVED' || !s.user.emailVerifiedAt || legacyMigrationRequired(s.user))
      fail('Session expired', 401);
    if (String(process.env.DEMO_MODE ?? '').trim().toLowerCase() === 'true' && s.user.email.toLowerCase() !== process.env.DEMO_ALLOWED_EMAIL?.trim().toLowerCase())
      fail('Session expired', 401);
    if (req.path !== '/logout') assertAssignment(s.user);
    req.user = s.user;
    req.session = s;
    next();
  });
  r.use(async (req, _res, next) => {
    if (isDemoMode() && req.method !== 'GET' && req.method !== 'HEAD' &&
        /^\/(?:me\/(?:profile|password|email)|users)(?:\/|$)/i.test(req.path))
      fail('Account security changes are unavailable in demo mode', 403);
    if (
      req.method === 'POST' &&
      (req.path.startsWith('/me/email-otp/') || req.path === '/me/password' || req.path === '/me/email/change')
    ) {
      const key = req.user.id;
      await consumeRateLimit(`authenticated-security:${key}`, 10, 300_000);
    }
    next();
  });
  r.get('/me', (req, res) => res.json(safeUser(req.user)));
  r.put('/me/profile', async (req, res) => {
    const name = str(req.body?.name);
    const email = normalizeEmail(req.body?.email);
    if (!email) fail('Invalid email');
    const saved = await tx(async (t) => {
      const current = await byId(t, 'user', req.user.id);
      if (email !== current.email.toLowerCase()) fail('Use the verified email-change workflow to change your address', 409);
      const emailOwner = await t.user.findUnique({ where: { email } });
      if (emailOwner && emailOwner.id !== current.id)
        fail('Email is already in use', 409);
      const user = await t.user.update({
        where: { id: current.id },
        data: { name },
      });
      await audit(t, req.user, 'UPDATE_OWN_PROFILE', current.id);
      return safeUser(user);
    });
    res.json(saved);
  });
  r.get('/me/email-otp/status', async (req, res) => {
    const policy = await readSecuritySettings(db);
    res.json({
      emailVerified: Boolean(req.user.emailVerifiedAt),
      emailOtpRequired: req.user.role === 'ADMIN' || policy.requireEmailOtp,
      requiredForAdministrator: req.user.role === 'ADMIN',
    });
  });
  r.post('/me/email/change', async (req, res) => {
    const nextEmail = normalizeEmail(req.body?.email);
    if (!nextEmail) fail('Invalid email address');
    if (typeof req.body?.password !== 'string' || req.body.password.length > 256 || !verify(req.body.password, req.user.passwordHash))
      fail('Reauthentication failed', 403);
    if (nextEmail === req.user.email.toLowerCase()) fail('Enter a different email address');
    if (await db.user.findUnique({ where: { email: nextEmail } })) fail('Email is already in use', 409);
    await tx((t) => audit(t, req.user, 'EMAIL_CHANGE_REQUESTED', req.user.id));
    return challengeResponse(res, await startEmailOtp(req.user, 'EMAIL_CHANGE_OLD', req.ip || 'unknown', nextEmail, sendOtp, { token: bearerToken(req) }));
  });
  r.post('/logout', async (req, res) => {
    await db.session.delete({ where: { id: req.session.id } });
    res.json({ ok: true });
  });
  r.post('/me/password', async (req, res) => {
    const oldPassword = req.body?.currentPassword;
    if (typeof oldPassword !== 'string' || oldPassword.length > 256)
      fail('Invalid credentials', 401);
    await tx(async (t) => {
      const user = await byId(t, 'user', req.user.id);
      if (!verify(oldPassword, user.passwordHash))
        fail('Invalid credentials', 401);
      const { passwordMinLength } = await readSecuritySettings(t);
      const newHash = passwordHash(passwordInput(req.body?.password, passwordMinLength));
      await t.user.update({
        where: { id: user.id },
        data: { passwordHash: newHash },
      });
      await t.session.deleteMany({
        where: { userId: user.id },
      });
      await t.loginChallenge.deleteMany({ where: { userId: user.id } });
      await audit(t, user, 'CHANGE_PASSWORD', user.id);
    });
    res.json({ ok: true });
  });
  r.use((req, _res, next) => {
    if (!canAccess(req.user, req.method, req.path)) fail('Forbidden', 403);
    next();
  });
  registerNotificationRoutes(r, db, audit);
  r.get('/backups', async (req, res) => {
    if (process.env.VERCEL || String(process.env.DEMO_MODE ?? '').trim().toLowerCase() === 'true') fail('Database backups are unavailable in hosted demo mode', 404);
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    res.json({ backups: await listDatabaseBackups() });
  });
  r.post('/backups', async (req, res) => {
    if (process.env.VERCEL || String(process.env.DEMO_MODE ?? '').trim().toLowerCase() === 'true') fail('Database backups are unavailable in hosted demo mode', 404);
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    if (databaseBackupInProgress) fail('A database backup is already running', 409);
    databaseBackupInProgress = true;
    try {
      const backup = await createDatabaseBackup();
      await tx((t) => audit(t, req.user, 'CREATE_DATABASE_BACKUP', backup.id))
        .catch((error) => console.error('Unable to record database backup audit:', error.message));
      res.status(201).json(backup);
    } finally {
      databaseBackupInProgress = false;
    }
  });
  r.get('/backups/:id/download', async (req, res) => {
    if (process.env.VERCEL || String(process.env.DEMO_MODE ?? '').trim().toLowerCase() === 'true') fail('Database backups are unavailable in hosted demo mode', 404);
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    if (!backupIdPattern.test(req.params.id)) fail('Backup not found', 404);
    const filePath = join(backupFolder(), `${req.params.id}.dump`);
    let info;
    try {
      info = await lstat(filePath);
    } catch (error) {
      if (error.code === 'ENOENT') fail('Backup not found', 404);
      throw error;
    }
    if (!info.isFile()) fail('Backup not found', 404);
    await tx((t) => audit(t, req.user, 'DOWNLOAD_DATABASE_BACKUP', req.params.id))
      .catch((error) => console.error('Unable to record database backup download audit:', error.message));
    const stamp = info.mtime.toISOString().replace(/[:.]/g, '-');
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="m2u-topup-backup-${stamp}.dump"`,
      'Content-Length': String(info.size),
    });
    createReadStream(filePath).on('error', () => {
      if (!res.headersSent) res.status(500).json({ error: 'Unable to download database backup' });
      else res.destroy();
    }).pipe(res);
  });
  r.post('/backups/:id/restore', async (req, res) => {
    if (process.env.VERCEL || isDemoMode()) fail('Database backups are unavailable in hosted demo mode', 404);
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    if (!backupIdPattern.test(req.params.id)) fail('Backup not found', 404);
    if (req.body?.confirmation !== 'RESTORE TO NEW DATABASE') fail('Restore confirmation is required', 400);
    if (databaseBackupInProgress) fail('A database operation is already running', 409);
    const id = `m2u_restore_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    databaseBackupInProgress = true;
    try {
      await tx(async (t) => {
        const actor = await t.user.findUnique({ where: { id: req.user.id } });
        if (!actor?.active || actor.role !== 'ADMIN') fail('Forbidden', 403);
        const policy = await readSecuritySettings(t);
        await reauthenticateSettings(t, actor, req.body, policy.requireAdminEmailOtp);
      });
      const result = await restoreIntoNewDatabase(req.params.id, id);
      await tx((t) => audit(t, req.user, 'RESTORE_DATABASE_BACKUP_TO_NEW_DATABASE', `${req.params.id}:${id}`));
      res.status(201).json(result);
    } finally { databaseBackupInProgress = false; }
  });
  r.get('/admin/legacy-assignments', async (req, res) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    const [users, customers] = await Promise.all([
      db.user.findMany({
        where: {
          OR: [
            { role: 'BRANCH_MANAGER', branchId: null },
            { role: 'AGENCY', agencyId: null },
          ],
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          branchId: true,
          agencyId: true,
        },
        take: 100,
        orderBy: { createdAt: 'asc' },
      }),
      db.customer.findMany({
        where: { branchId: null },
        select: {
          id: true,
          name: true,
          phone: true,
          branchId: true,
          agencyId: true,
        },
        take: 100,
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    res.json({ users, customers });
  });
  r.post('/admin/legacy-assignments/users/:id', async (req, res) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    const reason = str(req.body?.reason, 500);
    const user = await tx(async (t) => {
      const target = await byId(t, 'user', req.params.id);
      if (!(
        (target.role === 'BRANCH_MANAGER' && !target.branchId) ||
        (target.role === 'AGENCY' && !target.agencyId)
      ))
        fail('This user has no missing assignment', 409);
      const assignment = await userAssignment(t, target.role, req.body);
      const saved = await t.user.update({
        where: { id: target.id },
        data: assignment,
      });
      await t.session.deleteMany({ where: { userId: target.id } });
      await t.loginChallenge.deleteMany({ where: { userId: target.id } });
      await audit(
        t,
        req.user,
        'LEGACY_USER_ASSIGNMENT',
        JSON.stringify({ id: target.id, reason }),
      );
      return safeUser(saved);
    });
    res.json(user);
  });
  r.post('/admin/legacy-assignments/customers/:id', async (req, res) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    const reason = str(req.body?.reason, 500);
    const customer = await tx(async (t) => {
      const target = await byId(t, 'customer', req.params.id);
      if (target.branchId)
        fail('Customer already has a branch assignment', 409);
      const branchId = str(req.body?.branchId);
      const agencyId = req.body?.agencyId ? str(req.body.agencyId) : null;
      await activeRecord(t, 'branch', branchId);
      if (agencyId) {
        const agency = await activeRecord(t, 'agency', agencyId);
        if (agency.branchId !== branchId) fail('Agency branch mismatch');
      }
      const [sales, ledger] = await Promise.all([
        t.sale.findMany({
          where: { customerId: target.id },
          select: { stock: { select: { branchId: true, agencyId: true } } },
        }),
        t.journalLine.findFirst({
          where: { partyId: target.id },
          select: { id: true },
        }),
      ]);
      if (
        sales.length &&
        sales.some(
          ({ stock }) =>
            stock.branchId !== branchId || stock.agencyId !== agencyId,
        )
      )
        fail('Historical sales do not match the proposed assignment', 409);
      if (ledger && !sales.length)
        fail('Historical customer ledger needs accountant reconciliation', 409);
      const saved = await t.customer.update({
        where: { id: target.id },
        data: { branchId, agencyId },
      });
      await audit(
        t,
        req.user,
        'LEGACY_CUSTOMER_ASSIGNMENT',
        JSON.stringify({ id: target.id, reason }),
      );
      return saved;
    });
    res.json(customer);
  });
  registerCorrectionRoutes(r, db);
  registerAllocationRoutes(r, db);
  registerFxRoutes(r, db);
  registerPeriodRoutes(r, db);
  r.get('/legacy-ledger-reconciliation', async (req, res) => {
    if (!canReadModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'], 'legacy-ledger-reconciliation'))
      fail('Forbidden', 403);
    const { page, pageSize, skip, take } = listPage(req.query);
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const where = { branchId: null, scopeAssignment: null, ...(query ? { reference: { contains: query, mode: 'insensitive' } } : {}) };
    const [rows, total] = await Promise.all([
      db.journal.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip, take,
        select: { id: true, reference: true, kind: true, currency: true, createdAt: true } }),
      db.journal.count({ where }),
    ]);
    res.json({ rows: rows.map((row) => ({ ...row, attribution: 'UNRESOLVED' })), total, page, pageSize,
      message: 'Journal records lack immutable organizational attribution; authorized reconciliation is required before scoped ledger totals can be relied upon.' });
  });
  r.get('/legacy-ledger-reconciliation/options', async (req, res) => {
    if (!canReadModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'], 'legacy-ledger-reconciliation')) fail('Forbidden', 403);
    const [branches, agencies] = await Promise.all([
      db.branch.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 1000 }),
      db.agency.findMany({ where: { active: true, branch: { active: true } }, select: { id: true, name: true, branchId: true }, orderBy: { name: 'asc' }, take: 1000 }),
    ]);
    res.json({ branches, agencies });
  });
  async function reviewedCashJournal(t, id) {
    const journal = await t.journal.findUnique({ where: { id }, include: { lines: true, scopeAssignment: true, cashOwnershipReview: true } });
    if (!journal || !['PURCHASE', 'SALE', 'ALLOCATION'].includes(journal.kind)) fail('Unsupported cash ownership record', 404);
    if (journal.cashOwnershipReview) fail('Cash ownership was already reviewed', 409);
    if (!journal.branchId && !journal.scopeAssignment) fail('Classify the original journal before reviewing cash ownership', 409);
    const lines = journal.lines.filter((line) => line.account === 'CASH');
    if (lines.length !== 1 || lines[0].partyId || (lines[0].debit > 0n) === (lines[0].credit > 0n)) fail('Cash journal needs reconciliation', 409);
    const cash = lines[0];
    const amount = cash.debit + cash.credit;
    if (journal.lines.reduce((sum, line) => sum + line.debit - line.credit, 0n) !== 0n) fail('Cash journal is unbalanced', 409);
    let original;
    let expectedDebit;
    if (journal.kind === 'PURCHASE' && journal.reference.startsWith('PURCHASE:')) {
      original = await t.purchase.findUnique({ where: { reference: journal.reference.slice('PURCHASE:'.length) }, select: { paid: true } });
      expectedDebit = false;
    } else if (journal.kind === 'SALE' && journal.reference.startsWith('SALE:')) {
      original = await t.sale.findUnique({ where: { reference: journal.reference.slice('SALE:'.length) }, select: { paid: true, status: true } });
      if (original?.status !== 'SUCCESS') fail('Sale is not successful', 409);
      expectedDebit = true;
    } else if (journal.kind === 'ALLOCATION' && journal.reference.startsWith('ALLOC:')) {
      const allocation = await t.paymentAllocation.findUnique({ where: { reference: journal.reference.slice('ALLOC:'.length) }, select: { amount: true, method: true, invoiceType: true } });
      if (allocation?.method !== 'CASH') fail('Only cash allocations can be reviewed here', 409);
      original = allocation ? { paid: allocation.amount } : null;
      if (!['SALE', 'PURCHASE'].includes(allocation?.invoiceType)) fail('Invalid allocation type', 409);
      expectedDebit = allocation.invoiceType === 'SALE';
    }
    if (!original || original.paid !== amount || (cash.debit > 0n) !== expectedDebit) fail('Cash transaction and journal do not match', 409);
    return { journal, cash, amount };
  }
  r.get('/cash-ownership-reconciliation', async (req, res) => {
    if (!canReadModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'], 'finance')) fail('Forbidden', 403);
    const { page, pageSize, skip, take } = listPage(req.query);
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const where = { kind: { in: ['PURCHASE', 'SALE', 'ALLOCATION'] }, cashOwnershipReview: null,
      lines: { some: { account: 'CASH' } }, OR: [{ branchId: { not: null } }, { scopeAssignment: { isNot: null } }],
      ...(query ? { reference: { contains: query, mode: 'insensitive' } } : {}) };
    const [rows, total] = await Promise.all([
      db.journal.findMany({ where, select: { id: true, reference: true, kind: true, currency: true, createdAt: true, branchId: true, agencyId: true, scopeAssignment: { select: { classification: true, branchId: true, agencyId: true } }, lines: { where: { account: 'CASH' }, select: { debit: true, credit: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip, take }),
      db.journal.count({ where }),
    ]);
    res.json({ rows, total, page, pageSize });
  });
  r.post('/cash-ownership-reconciliation/:id/request', async (req, res) => {
    const classification = str(req.body?.classification, 20);
    const reason = str(req.body?.reason, 500);
    const evidenceReference = str(req.body?.evidenceReference, 160);
    if (!['COMPANY', 'BRANCH', 'AGENCY'].includes(classification)) fail('Invalid cash owner classification');
    const row = await tx(async (t) => {
      const { journal, cash, amount } = await reviewedCashJournal(t, req.params.id);
      await validateSalePostingPeriod(t, journal);
      if (classification === 'COMPANY' && (req.body?.branchId || req.body?.agencyId)) fail('Company classification cannot include a branch or agency');
      const target = await postingScope(t, req.body, req.user);
      if ((classification === 'BRANCH' && (!target || target.agencyId)) || (classification === 'AGENCY' && !target?.agencyId)) fail('Classification does not match the selected cash owner');
      if (await t.approvalRequest.findFirst({ where: { kind: 'CASH_OWNERSHIP', status: 'PENDING', payload: { path: ['journalId'], equals: journal.id } } })) fail('A cash ownership request is already pending', 409);
      const sourceBranchId = journal.branchId ?? journal.scopeAssignment?.branchId ?? null;
      const sourceAgencyId = journal.branchId ? journal.agencyId : journal.scopeAssignment?.agencyId ?? null;
      const request = await t.approvalRequest.create({ data: {
        kind: 'CASH_OWNERSHIP', reference: `CASHOWNER:${randomBytes(12).toString('hex')}`, amount, currency: journal.currency,
        approverRoles: ['MANAGER'], requesterId: req.user.id,
        payload: { journalId: journal.id, journalReference: journal.reference, classification, branchId: target?.branchId ?? null, agencyId: target?.agencyId ?? null, sourceBranchId, sourceAgencyId, cashDebit: cash.debit.toString(), cashCredit: cash.credit.toString(), evidenceReference, reason },
      } });
      await t.approvalEvent.create({ data: { requestId: request.id, actorId: req.user.id, action: 'REQUESTED', reason } });
      await audit(t, req.user, 'CASH_OWNERSHIP_REQUESTED', JSON.stringify({ requestId: request.id, journalId: journal.id, classification, evidenceReference, reason }));
      return request;
    });
    res.status(202).json(row);
  });
  r.post('/legacy-ledger-reconciliation/:id/request', async (req, res) => {
    const classification = str(req.body?.classification, 20);
    const reason = str(req.body?.reason, 500);
    const evidenceReference = str(req.body?.evidenceReference, 160);
    if (!['COMPANY', 'BRANCH', 'AGENCY'].includes(classification)) fail('Invalid attribution classification');
    const row = await tx(async (t) => {
      const journal = await t.journal.findUnique({ where: { id: req.params.id }, include: { lines: true, scopeAssignment: true } });
      if (!journal) fail('Journal not found', 404);
      if (journal.branchId || journal.scopeAssignment) fail('Journal is already attributed', 409);
      if (classification === 'COMPANY' && (req.body?.branchId || req.body?.agencyId)) fail('Company classification cannot include a branch or agency');
      const scope = await postingScope(t, req.body, req.user);
      if ((classification === 'BRANCH' && (!scope || scope.agencyId)) || (classification === 'AGENCY' && !scope?.agencyId)) fail('Classification does not match the selected organization');
      await validateSalePostingPeriod(t, journal);
      if (await t.approvalRequest.findFirst({ where: { kind: 'LEDGER_ATTRIBUTION', status: 'PENDING', payload: { path: ['journalId'], equals: journal.id } } })) fail('An attribution request is already pending', 409);
      const amount = journal.lines.reduce((sum, line) => sum + line.debit, 0n);
      if (amount <= 0n || journal.lines.reduce((sum, line) => sum + line.debit - line.credit, 0n) !== 0n) fail('Journal must be balanced before attribution', 409);
      const request = await t.approvalRequest.create({ data: {
        kind: 'LEDGER_ATTRIBUTION', reference: `ATTR:${randomBytes(12).toString('hex')}`, amount, currency: journal.currency,
        approverRoles: ['MANAGER'], requesterId: req.user.id,
        payload: { journalId: journal.id, journalReference: journal.reference, classification, branchId: scope?.branchId ?? null, agencyId: scope?.agencyId ?? null, evidenceReference, reason },
      } });
      await t.approvalEvent.create({ data: { requestId: request.id, actorId: req.user.id, action: 'REQUESTED', reason } });
      await audit(t, req.user, 'LEDGER_ATTRIBUTION_REQUESTED', JSON.stringify({ requestId: request.id, journalId: journal.id, classification, evidenceReference, reason }));
      return request;
    });
    res.status(202).json(row);
  });
  const models = {
    branches: 'branch',
    networks: 'network',
    sims: 'sim',
    packages: 'package',
    suppliers: 'supplier',
    customers: 'customer',
    agencies: 'agency',
    stocks: 'stock',
    purchases: 'purchase',
    sales: 'sale',
    transfers: 'transfer',
    movements: 'movement',
    employees: 'employee',
    finance: 'financeOperation',
    audit: 'auditLog',
  };
  for (const [path, model] of Object.entries(models))
    r.get('/' + path, async (req, res) => {
      const { where, page, pageSize, orderBy, skip, take } = buildListQuery(
        path,
        req.query,
        recordScope(path, req.user),
        req.user.role,
      );
      const [rows, total] = await Promise.all([
        db[model].findMany({
          where,
          orderBy,
          skip,
          take,
        }),
        db[model].count({ where }),
      ]);
      for (const row of rows) redact(path, row, req.user);
      const links = {
        networkId: 'network',
        branchId: 'branch',
        parentId: 'agency',
        agencyId: 'agency',
        simId: 'sim',
        supplierId: 'supplier',
        stockId: 'stock',
        customerId: 'customer',
        sourceId: 'stock',
        destinationId: 'stock',
        actorId: 'user',
      };
      const labels = {};
      await Promise.all(
        Object.entries(links).map(async ([key, m]) => {
          const ids = [...new Set(rows.map((v) => v[key]).filter(Boolean))];
          if (!ids.length) return;
          const field =
            m === 'sim' ? 'number' : m === 'stock' ? 'code' : 'name';
          const found = await db[m].findMany({
            where: { id: { in: ids } },
            select: { id: true, [field]: true },
          });
          for (const v of found) labels[v.id] = v[field];
        }),
      );
      if (path === 'networks') {
        await Promise.all(
          rows.map(async (row) => {
            const x = await db.stock.aggregate({
              where: {
                sim: { networkId: row.id },
                ...assignedStocks(req.user),
              },
              _sum: { available: true, reserved: true },
            });
            row.available = x._sum.available ?? 0n;
            row.reserved = x._sum.reserved ?? 0n;
          }),
        );
      }
      if (path === 'agencies') {
        const branchIds = [...new Set(rows.map((row) => row.branchId))];
        const branches = await db.branch.findMany({
          where: { id: { in: branchIds } },
          select: { id: true, province: true },
        });
        const provinceById = Object.fromEntries(
          branches.map((b) => [b.id, b.province]),
        );
        for (const row of rows) row.province = provinceById[row.branchId] ?? '';
      }
      const summary =
        path === 'finance'
          ? {
              afn: await balance(db, 'CASH', 'AFN'),
              usd: await balance(db, 'CASH', 'USD'),
            }
          : undefined;
      if (path === 'finance') {
        const reversals = await db.journal.findMany({
          where: {
            reference: {
              in: rows.map((row) => financeReversalReference(row.reference)),
            },
          },
          select: { reference: true },
        });
        const reversed = new Set(reversals.map((row) => row.reference));
        for (const row of rows)
          row.reversed = reversed.has(financeReversalReference(row.reference));
      }
      if (['finance', 'purchases', 'transfers'].includes(path)) {
        const reversalReference =
          path === 'finance'
            ? financeReversalReference
            : (reference) =>
                `REV:${path === 'purchases' ? 'PURCHASE' : 'TRANSFER'}:${reference}`;
        const pending = await db.approvalRequest.findMany({
          where: {
            kind: 'REVERSAL',
            status: 'PENDING',
            reference: {
              in: rows.map((row) => reversalReference(row.reference)),
            },
          },
          select: { reference: true },
        });
        const pendingReferences = new Set(
          pending.map((request) => request.reference),
        );
        for (const row of rows)
          row.pendingReversal = pendingReferences.has(
            reversalReference(row.reference),
          );
      }
      res.json({ rows, total, page, pageSize, labels, summary });
    });
  const definitions = {
    employees: {
      name: str,
      phone: phoneText,
      salary: (v) => money(v, true),
      active: activeFlag,
    },
    branches: {
      name: str,
      code: str,
      province: optionalText,
      district: optionalText,
      active: activeFlag,
    },
    networks: {
      name: str,
      code: str,
      lowStock: (v) => money(v || '0', true),
      active: activeFlag,
    },
    sims: { number: str, networkId: str, active: activeFlag },
    packages: {
      name: str,
      networkId: str,
      price: money,
      validity: str,
      dataAllowance: str,
    },
    suppliers: {
      name: str,
      phone: phoneText,
      active: activeFlag,
    },
    customers: {
      name: str,
      phone: phoneText,
      creditLimit: (v) => money(v || '0', true),
      active: activeFlag,
      branchId: (v) => (v ? str(v) : null),
      agencyId: (v) => (v ? str(v) : null),
    },
    agencies: {
      name: str,
      code: str,
      phone: phoneText,
      branchId: str,
      parentId: (v) => (v ? str(v) : null),
      active: activeFlag,
    },
    stocks: {
      code: str,
      simId: str,
      branchId: str,
      agencyId: (v) => (v ? str(v) : null),
      active: activeFlag,
    },
  };
  for (const [path, fields] of Object.entries(definitions))
    r.post('/' + path, async (req, res) => {
      const data = Object.fromEntries(
        Object.entries(fields).map(([k, f]) => [k, f(req.body[k])]),
      );
      const row = await tx(async (t) => {
        await validateMaster(t, path, req.user, data);
        const v = await t[models[path]].create({ data });
        await audit(t, req.user, 'CREATE_' + path, v.id);
        return v;
      });
      res.status(201).json(row);
    });
  const safeEditable = new Set([
    'branches',
    'networks',
    'sims',
    'packages',
    'suppliers',
    'customers',
    'agencies',
    'stocks',
    'employees',
  ]);
  function adjustmentView(row, user, names = {}) {
    const payload = row.payload;
    const { snapshotValue, unitCost, ...safePayload } = payload;
    return {
      id: row.id,
      reference: row.reference,
      status: row.status,
      createdAt: row.createdAt,
      decidedAt: row.decidedAt,
      requesterId: row.requesterId,
      approverId: row.approverId,
      requesterName: names[row.requesterId] ?? '',
      approverName: names[row.approverId] ?? '',
      reason: row.reason,
      ...safePayload,
      ...(user.role === 'AGENCY' ? {} : { cost: row.amount, snapshotValue, unitCost }),
      events: row.events.map((event) => ({ ...event, actorName: names[event.actorId] ?? '' })),
    };
  }
  async function scopedAdjustment(t, id, user) {
    const row = await t.approvalRequest.findFirst({
      where: { id, kind: 'STOCK_ADJUSTMENT' },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
    if (!row) fail('Stock adjustment not found', 404);
    const stock = await t.stock.findFirst({
      where: { id: row.payload.stockId, ...assignedStocks(user) },
    });
    if (!stock) fail('Record outside assigned scope', 403);
    return row;
  }
  async function adjustmentReversalReference(t, id) {
    const reversal = await t.approvalRequest.findFirst({ where: { kind: 'REVERSAL', payload: { path: ['targetId'], equals: id } }, orderBy: { createdAt: 'desc' }, select: { id: true, reference: true, status: true } });
    return reversal;
  }
  r.get('/stock-adjustments', async (req, res) => {
    const stocks = await db.stock.findMany({
      where: assignedStocks(req.user), select: { id: true },
    });
    const allowed = new Set(stocks.map((stock) => stock.id));
    const status = req.query.status ? str(req.query.status, 20) : '';
    if (status && !['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(status)) fail('Invalid status');
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100).toLowerCase() : '';
    const page = Math.max(1, Math.min(100000, Number(req.query.page) || 1));
    const pageSize = Math.max(1, Math.min(100, Number(req.query.pageSize) || 25));
    const rows = (await db.approvalRequest.findMany({
      where: { kind: 'STOCK_ADJUSTMENT', ...(status ? { status } : {}) },
      include: { events: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    })).filter((row) => allowed.has(row.payload.stockId) && (!search || row.reference.toLowerCase().includes(search) || String(row.payload.reason).toLowerCase().includes(search)));
    const sort = req.query.sort || 'createdAt';
    const order = req.query.order === 'asc' ? 1 : -1;
    if (!['reference', 'status', 'createdAt', 'difference'].includes(sort)) fail('Invalid sort');
    rows.sort((a, b) => {
      const left = sort === 'difference' ? BigInt(a.payload.difference) : sort === 'createdAt' ? a.createdAt.getTime() : a[sort];
      const right = sort === 'difference' ? BigInt(b.payload.difference) : sort === 'createdAt' ? b.createdAt.getTime() : b[sort];
      return (left < right ? -1 : left > right ? 1 : 0) * order;
    });
    const actors = await db.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((row) => [row.requesterId, row.approverId, ...row.events.map((event) => event.actorId)]).filter(Boolean))] } }, select: { id: true, name: true } });
    const names = Object.fromEntries(actors.map((actor) => [actor.id, actor.name]));
    res.json({ rows: rows.slice((page - 1) * pageSize, page * pageSize).map((row) => adjustmentView(row, req.user, names)), total: rows.length, page, pageSize,
      summary: { pending: rows.filter((row) => row.status === 'PENDING').length, shortages: rows.filter((row) => BigInt(row.payload.difference) < 0n).length, surpluses: rows.filter((row) => BigInt(row.payload.difference) > 0n).length } });
  });
  r.get('/stock-adjustments/:id', async (req, res) => {
    const row = await scopedAdjustment(db, req.params.id, req.user);
    const actors = await db.user.findMany({ where: { id: { in: [row.requesterId, row.approverId, ...row.events.map((event) => event.actorId)].filter(Boolean) } }, select: { id: true, name: true } });
    res.json({ ...adjustmentView(row, req.user, Object.fromEntries(actors.map((actor) => [actor.id, actor.name]))), reversal: await adjustmentReversalReference(db, row.id) });
  });
  r.post('/stock-adjustments/:id/reverse', async (req, res) => {
    const reason = str(req.body?.reason, 500);
    const row = await tx(async (t) => {
      const original = await scopedAdjustment(t, req.params.id, req.user);
      if (original.status !== 'APPROVED') fail('Only approved stock adjustments can be reversed', 409);
      if (await adjustmentReversalReference(t, original.id)) fail('A reversal request already exists', 409);
      await validateSalePostingPeriod(t, { createdAt: new Date() });
      const reference = `REV:ADJ:${original.reference}`;
      const request = await t.approvalRequest.create({ data: {
        kind: 'REVERSAL', reference, amount: original.amount, currency: 'AFN', requesterId: req.user.id,
        approverRoles: ['MANAGER'], payload: { operationType: 'STOCK_ADJUSTMENT', targetType: 'STOCK_ADJUSTMENT', targetId: original.id, reason },
      } });
      await t.approvalEvent.create({ data: { requestId: request.id, actorId: req.user.id, action: 'REQUESTED', reason } });
      await audit(t, req.user, 'STOCK_ADJUSTMENT_REVERSAL_REQUESTED', reference);
      return request;
    });
    res.status(202).json({ id: row.id, reference: row.reference, status: row.status });
  });
  r.post('/stock-adjustments', async (req, res) => {
    const b = req.body ?? {};
    const row = await tx(async (t) => {
      const stock = await byId(t, 'stock', b.stockId);
      assertStockScope(stock, req.user);
      const sim = await validateStockForPosting(t, stock);
      const total = stock.available + stock.reserved;
      const actual = money(b.actualBalance, true);
      if (actual === total) fail('Verified balance equals system balance');
      if (actual < stock.reserved) fail('Verified stock cannot be below reserved stock', 409);
      if (!total || stock.value <= 0n) fail('Authorized valuation is required before this adjustment', 409);
      const difference = actual - total;
      const units = difference < 0n ? -difference : difference;
      const cost = (stock.value * units) / total;
      if (cost <= 0n || (difference < 0n && cost > stock.value)) fail('A reliable positive valuation is required', 409);
      const reason = str(b.reason, 500);
      const reference = ref(b.reference);
      const evidenceReference = optionalText(b.evidenceReference);
      await validateSalePostingPeriod(t, { createdAt: new Date() });
      const request = await t.approvalRequest.create({
        data: { kind: 'STOCK_ADJUSTMENT', reference, amount: cost, currency: 'AFN', status: 'PENDING', requesterId: req.user.id, approverRoles: ['MANAGER'], payload: {
          stockId: stock.id, branchId: stock.branchId, agencyId: stock.agencyId, simId: stock.simId, networkId: sim.networkId,
          systemTotal: String(total), reserved: String(stock.reserved), available: String(stock.available), snapshotValue: String(stock.value),
          actual: String(actual), difference: String(difference), reason, evidenceReference,
        } },
      });
      await t.approvalEvent.create({ data: { requestId: request.id, actorId: req.user.id, action: 'REQUESTED', reason } });
      await audit(t, req.user, 'STOCK_ADJUSTMENT_REQUESTED', reference);
      return request;
    });
    res.status(201).json({ id: row.id, reference: row.reference, status: row.status });
  });
  async function executeStockAdjustment(t, request, requester, approver) {
    await validateSalePostingPeriod(t, request);
    const p = request.payload;
    const stock = await byId(t, 'stock', p.stockId);
    assertStockScope(stock, requester);
    const sim = await validateStockForPosting(t, stock);
    if (stock.branchId !== p.branchId || stock.agencyId !== p.agencyId || stock.simId !== p.simId || sim.networkId !== p.networkId) fail('Stock assignment changed; request a new verified balance', 409);
    if (stock.available !== BigInt(p.available) || stock.reserved !== BigInt(p.reserved) || stock.value !== BigInt(p.snapshotValue)) fail('Stock balance changed; request a new verified balance', 409);
    const difference = BigInt(p.difference);
    const actual = BigInt(p.actual);
    if (actual < stock.reserved || stock.available + difference < 0n) fail('Verified stock cannot be below reserved stock', 409);
    const units = difference < 0n ? -difference : difference;
    const cost = (stock.value * units) / (stock.available + stock.reserved);
    if (cost <= 0n || cost !== request.amount) fail('Inventory valuation changed; request a new verified balance', 409);
    const changed = await t.stock.updateMany({ where: { id: stock.id, available: stock.available, reserved: stock.reserved, value: stock.value }, data: { available: { increment: difference }, value: { increment: difference < 0n ? -cost : cost } } });
    if (changed.count !== 1) fail('Stock changed during approval', 409);
    await post(t, approver, request.reference, 'STOCK_ADJUSTMENT', 'AFN', difference < 0n ? [dr('INVENTORY_LOSS', cost), cr('INVENTORY', cost)] : [dr('INVENTORY', cost), cr('INVENTORY_ADJUSTMENT', cost)], p.reason, stock);
    await movement(t, approver, stock.id, request.reference, difference < 0n ? 'STOCK_SHORTAGE' : 'STOCK_SURPLUS', difference);
    await audit(t, approver, 'STOCK_ADJUSTMENT_APPROVED', request.reference);
    return { reference: request.reference, difference, cost };
  }
  async function reverseStockAdjustment(t, request, requester, approver) {
    await validateSalePostingPeriod(t, request);
    const original = await scopedAdjustment(t, request.payload.targetId, requester);
    if (original.status !== 'APPROVED') fail('Original adjustment is no longer approved', 409);
    const p = original.payload;
    const stock = await byId(t, 'stock', p.stockId);
    assertStockScope(stock, requester);
    await validateStockForPosting(t, stock);
    const later = await t.movement.findFirst({ where: { stockId: stock.id, createdAt: { gt: original.decidedAt } } });
    if (later) fail('Later stock movements require manual reconciliation', 409);
    const originalDifference = BigInt(p.difference);
    const adjustmentValue = originalDifference < 0n ? -original.amount : original.amount;
    if (stock.available !== BigInt(p.available) + originalDifference || stock.reserved !== BigInt(p.reserved) || stock.value !== BigInt(p.snapshotValue) + adjustmentValue)
      fail('Stock changed after adjustment; manual reconciliation required', 409);
    const inverse = -originalDifference;
    if (stock.available + inverse < 0n || stock.value - adjustmentValue < 0n) fail('Reversal would produce negative stock or value', 409);
    const changed = await t.stock.updateMany({ where: { id: stock.id, available: stock.available, reserved: stock.reserved, value: stock.value }, data: { available: { increment: inverse }, value: { decrement: adjustmentValue } } });
    if (changed.count !== 1) fail('Stock changed during reversal', 409);
    await post(t, approver, request.reference, 'STOCK_ADJUSTMENT_REVERSAL', 'AFN', originalDifference < 0n ? [dr('INVENTORY', original.amount), cr('INVENTORY_LOSS', original.amount)] : [dr('INVENTORY_ADJUSTMENT', original.amount), cr('INVENTORY', original.amount)], request.payload.reason, stock);
    await movement(t, approver, stock.id, request.reference, 'STOCK_ADJUSTMENT_REVERSAL', inverse);
    await audit(t, approver, 'STOCK_ADJUSTMENT_REVERSED', request.reference);
    return { reference: request.reference, originalReference: original.reference };
  }
  r.get('/:resource/:id', async (req, res, next) => {
    const { resource, id } = req.params;
    if (resource === 'users') return next();
    if (!Object.hasOwn(models, resource))
      fail('Record details unavailable', 404);
    const scope = recordScope(resource, req.user);
    if (scope === null) fail('Forbidden', 403);
    const row = await db[models[resource]].findFirst({
      where: { id, ...scope },
    });
    if (!row) fail('Record not found', 404);
    res.json(redact(resource, row, req.user));
  });
  r.put('/:resource/:id', async (req, res, next) => {
    const { resource, id } = req.params;
    if (['users', 'sales'].includes(resource)) return next();
    if (!safeEditable.has(resource)) fail('Direct editing is not allowed', 403);
    const fields = definitions[resource],
      data = Object.fromEntries(
        Object.entries(fields)
          .filter(([key]) => Object.hasOwn(req.body, key))
          .map(([key, parse]) => [key, parse(req.body[key])]),
      );
    if (!Object.keys(data).length) fail('No editable fields supplied');
    const row = await tx(async (t) => {
      const scope = recordScope(resource, req.user);
      if (scope === null) fail('Forbidden', 403);
      const current = await t[models[resource]].findFirst({
        where: { id, ...scope },
      });
      if (!current) fail('Record not found', 404);
      await validateMaster(t, resource, req.user, data, current);
      const saved = await t[models[resource]].update({ where: { id }, data });
      await audit(t, req.user, 'UPDATE_' + resource, id);
      return saved;
    });
    res.json(row);
  });
  r.delete('/:resource/:id', async (req, res, next) => {
    const { resource, id } = req.params;
    if (['users', 'sales'].includes(resource)) return next();
    if (!safeEditable.has(resource))
      fail('Direct deletion is not allowed', 403);
    const row = await tx(async (t) => {
      const scope = recordScope(resource, req.user);
      if (scope === null) fail('Forbidden', 403);
      const current = await t[models[resource]].findFirst({
        where: { id, ...scope },
      });
      if (!current) fail('Record not found', 404);
      const referenced = await hasHistory(t, resource, id);
      let result;
      if (referenced) {
        if (!Object.hasOwn(current, 'active'))
          fail('Record has history and cannot be archived', 409);
        result = await t[models[resource]].update({
          where: { id },
          data: { active: false },
        });
      } else result = await t[models[resource]].delete({ where: { id } });
      await audit(
        t,
        req.user,
        referenced ? 'ARCHIVE_' + resource : 'DELETE_' + resource,
        id,
      );
      return { id: result.id, archived: referenced };
    });
    res.json(row);
  });
  async function executePurchase(t, b, u) {
    const amount = money(b.amount),
      cost = money(b.cost),
      paid = money(b.paid, true),
      reference = ref(b.reference);
    if (paid > cost) fail('Paid exceeds cost');
    const s = await byId(t, 'stock', b.stockId);
    assertStockScope(s, u);
    const supplier = await t.supplier.findFirst({
      where: { id: str(b.supplierId), ...recordScope('suppliers', u) },
    });
    if (!supplier) fail('Supplier outside assigned scope', 404);
    if (!supplier.active) fail('This record is inactive', 409);
    await validateStockForPosting(t, s);
    await ensureLedger(t);
    await post(t, u, 'PURCHASE:' + reference, 'PURCHASE', 'AFN', [
      dr('INVENTORY', cost),
      cr('CASH', paid),
      cr('AP', cost - paid, str(b.supplierId)),
    ], '', {
      branchId: s.branchId,
      agencyId: s.agencyId ?? null,
      enforceCash: true,
    });
    const p = await t.purchase.create({
      data: {
        reference,
        supplierId: str(b.supplierId),
        stockId: s.id,
        amount,
        cost,
        paid,
        actorId: u.id,
      },
    });
    await t.stock.update({
      where: { id: s.id },
      data: { available: { increment: amount }, value: { increment: cost } },
    });
    await movement(t, u, s.id, reference, 'PURCHASE', amount);
    await audit(t, u, 'PURCHASE', reference);
    return p;
  }
  r.post('/purchases', async (req, res) => {
    const result = await tx(async (t) => {
      const policy = await t.approvalPolicy.findUnique({
        where: { id: 'FINANCE:PURCHASE:AFN' },
      });
      const amount = money(req.body.cost);
      if (
        policy?.enabled &&
        (policy.threshold === null || amount >= policy.threshold)
      ) {
        const stock = await byId(t, 'stock', str(req.body.stockId));
        assertStockScope(stock, req.user);
        const reference = ref(req.body.reference);
        const request = await t.approvalRequest.create({
          data: {
            kind: 'PURCHASE',
            reference,
            payload: {
              reference,
              stockId: str(req.body.stockId),
              supplierId: str(req.body.supplierId),
              amount: String(req.body.amount),
              cost: String(req.body.cost),
              paid: String(req.body.paid),
            },
            amount,
            currency: 'AFN',
            approverRoles: policy.approverRoles,
            requesterId: req.user.id,
          },
        });
        await t.approvalEvent.create({
          data: {
            requestId: request.id,
            actorId: req.user.id,
            action: 'REQUESTED',
            reason: '',
          },
        });
        await audit(t, req.user, 'PURCHASE_APPROVAL_REQUESTED', reference);
        return { pending: true, row: request };
      }
      return {
        pending: false,
        row: await executePurchase(t, req.body, req.user),
      };
    });
    res.status(result.pending ? 202 : 201).json(result.row);
  });
  function saleFields(body) {
    const amount = money(body.amount);
    const price = money(body.price);
    const paid = money(body.paid, true);
    const destination = phoneText(body.destination, true);
    if (paid > price) fail('Paid exceeds price');
    if (!['M2U', 'TOPUP', 'INTERNET'].includes(body.kind))
      fail('Invalid sale type');
    return {
      amount,
      price,
      paid,
      destination,
      kind: body.kind,
      stockId: str(body.stockId),
      customerId: str(body.customerId),
    };
  }
  async function saleParties(t, user, fields) {
    const stock = await byId(t, 'stock', fields.stockId);
    assertStockScope(stock, user);
    const customer = await byId(t, 'customer', fields.customerId);
    if (
      (user.role === 'AGENCY' && customer.agencyId !== user.agencyId) ||
      (user.role === 'BRANCH_MANAGER' && customer.branchId !== user.branchId)
    )
      fail('Customer outside assigned scope', 403);
    if (!customer.active) fail('This record is inactive', 409);
    if (
      (customer.branchId && customer.branchId !== stock.branchId) ||
      (customer.agencyId && customer.agencyId !== stock.agencyId)
    )
      fail('Customer and inventory assignments do not match');
    await validateStockForPosting(t, stock);
    return { stock, customer };
  }
  async function reserveSale(t, user, fields, parties) {
    const { stock, customer } = parties;
    if (stock.available < fields.amount) fail('Insufficient inventory');
    await ensureLedger(t);
    const totals = await t.sale.aggregate({
      where: { customerId: customer.id, status: 'PENDING' },
      _sum: { price: true, paid: true },
    });
    const debt = await balance(t, 'AR', 'AFN', customer.id);
    const pendingDebt = (totals._sum.price ?? 0n) - (totals._sum.paid ?? 0n);
    if (debt + pendingDebt + fields.price - fields.paid > customer.creditLimit)
      fail('Credit limit exceeded');
    await t.stock.update({
      where: { id: stock.id },
      data: {
        available: { decrement: fields.amount },
        reserved: { increment: fields.amount },
      },
    });
    await movement(
      t,
      user,
      stock.id,
      fields.reference,
      'RESERVE',
      -fields.amount,
    );
    await audit(t, user, 'SALE_PENDING', fields.reference);
  }
  async function editableDraft(t, user, id) {
    const where = { id, ...recordScope('sales', user) };
    if (!['ADMIN', 'MANAGER'].includes(user.role)) where.actorId = user.id;
    const row = await t.sale.findFirst({ where });
    if (!row) fail('Record not found', 404);
    if (row.status !== 'DRAFT') fail('Only drafts can be changed', 409);
    return row;
  }
  async function queueSaleApproval(t, user, sale) {
    const policy = await t.approvalPolicy.findUnique({
      where: { id: 'FINANCE:SALE:AFN' },
    });
    if (
      !policy?.enabled ||
      (policy.threshold !== null && sale.price < policy.threshold)
    )
      return false;
    const request = await t.approvalRequest.create({
      data: {
        kind: 'SALE',
        reference: sale.reference,
        payload: { saleId: sale.id },
        amount: sale.price,
        currency: 'AFN',
        approverRoles: policy.approverRoles,
        requesterId: user.id,
      },
    });
    await t.approvalEvent.create({
      data: {
        requestId: request.id,
        actorId: user.id,
        action: 'REQUESTED',
        reason: '',
      },
    });
    await audit(t, user, 'SALE_APPROVAL_REQUESTED', sale.reference);
    return true;
  }
  async function validateSalePostingPeriod(t, sale) {
    const now = new Date();
    if (
      await t.accountingPeriod.findFirst({
        where: {
          OR: [
            { startsAt: { lte: now }, endsAt: { gt: now } },
            {
              startsAt: { lte: sale.createdAt },
              endsAt: { gt: sale.createdAt },
            },
          ],
        },
      })
    )
      fail('Accounting period is closed', 409);
  }
  r.post('/sales', async (req, res) => {
    const user = req.user;
    const fields = {
      ...saleFields(req.body),
      reference: ref(req.body.reference),
    };
    const draft = req.body.draft === true;
    const row = await tx(async (t) => {
      const parties = await saleParties(t, user, fields);
      const sale = await t.sale.create({
        data: {
          ...fields,
          actorId: user.id,
          status: 'DRAFT',
        },
      });
      if (draft) {
        await audit(t, user, 'SALE_DRAFT_CREATE', fields.reference);
        return sale;
      }
      await validateSalePostingPeriod(t, sale);
      if (await queueSaleApproval(t, user, sale))
        return t.sale.update({
          where: { id: sale.id },
          data: { status: 'AWAITING_APPROVAL' },
        });
      await reserveSale(t, user, fields, parties);
      return t.sale.update({
        where: { id: sale.id },
        data: { status: 'PENDING' },
      });
    });
    res.status(201).json(redact('sales', row, user));
  });
  r.put('/sales/:id', async (req, res) => {
    const fields = saleFields(req.body);
    const row = await tx(async (t) => {
      const draft = await editableDraft(t, req.user, req.params.id);
      await saleParties(t, req.user, fields);
      await audit(t, req.user, 'SALE_DRAFT_UPDATE', draft.reference);
      return t.sale.update({ where: { id: draft.id }, data: fields });
    });
    res.json(redact('sales', row, req.user));
  });
  r.delete('/sales/:id', async (req, res) => {
    const row = await tx(async (t) => {
      const draft = await editableDraft(t, req.user, req.params.id);
      await audit(t, req.user, 'SALE_DRAFT_DELETE', draft.reference);
      await t.sale.delete({ where: { id: draft.id } });
      return { id: draft.id, archived: false };
    });
    res.json(row);
  });
  r.post('/sales/:id/submit', async (req, res) => {
    const row = await tx(async (t) => {
      const draft = await editableDraft(t, req.user, req.params.id);
      const parties = await saleParties(t, req.user, draft);
      await validateSalePostingPeriod(t, draft);
      if (await queueSaleApproval(t, req.user, draft))
        return t.sale.update({
          where: { id: draft.id },
          data: { status: 'AWAITING_APPROVAL' },
        });
      await reserveSale(t, req.user, draft, parties);
      return t.sale.update({
        where: { id: draft.id },
        data: { status: 'PENDING' },
      });
    });
    res.json(redact('sales', row, req.user));
  });
  r.post('/sales/:id/resolve', async (req, res) => {
    const b = req.body,
      u = req.user;
    if (!['SUCCESS', 'FAILED'].includes(b.status)) fail('Invalid final status');
    const providerReference = str(b.providerReference);
    const v = await tx(async (t) => {
      const sale = await t.sale.findFirst({
        where: { id: req.params.id, ...(recordScope('sales', u) ?? {}) },
      });
      if (!sale) fail('Record not found', 404);
      if (sale.status !== 'PENDING') fail('Already resolved', 409);
      const s = await byId(t, 'stock', sale.stockId);
      if (s.reserved < sale.amount) fail('Reservation mismatch');
      const success = b.status === 'SUCCESS',
        cost = success ? stockCost(s, sale.amount) : 0n;
      await ensureLedger(t);
      if (success)
        await post(t, u, 'SALE:' + sale.reference, 'SALE', 'AFN', [
          dr('CASH', sale.paid),
          dr('AR', sale.price - sale.paid, sale.customerId),
          cr('REVENUE', sale.price),
          dr('COGS', cost),
          cr('INVENTORY', cost),
        ], '', s);
      if (success) await accrueSaleCommission(t, sale, s, cost, u);
      await t.stock.update({
        where: { id: s.id },
        data: {
          reserved: { decrement: sale.amount },
          ...(success
            ? { value: { decrement: cost } }
            : { available: { increment: sale.amount } }),
        },
      });
      await movement(
        t,
        u,
        s.id,
        sale.reference,
        success ? 'SALE' : 'RELEASE',
        success ? -sale.amount : sale.amount,
      );
      await audit(t, u, 'SALE_' + b.status, sale.reference);
      return t.sale.update({
        where: { id: sale.id },
        data: { status: b.status, providerReference, cost },
      });
    });
    res.json(v);
  });
  async function executeTransfer(t, b, u) {
    const amount = money(b.amount),
      reference = ref(b.reference);
    const a = await byId(t, 'stock', b.sourceId),
      z = await byId(t, 'stock', b.destinationId);
    assertStockScope(a, u);
    assertStockScope(z, u);
    if (a.id === z.id || a.available < amount)
      fail('Invalid transfer or insufficient stock');
    const sa = await validateStockForPosting(t, a);
    const sz = await validateStockForPosting(t, z);
    if (sa.networkId !== sz.networkId) fail('Network mismatch');
    const cost = stockCost(a, amount);
    if (a.branchId !== z.branchId && cost > 0n) {
      await post(t, u, `TRANSFER:OUT:${reference}`, 'TRANSFER_CLEARING_OUT', 'AFN', [dr('TRANSFER_CLEARING', cost), cr('INVENTORY', cost)], `Inventory transfer ${reference}`, a);
      await post(t, u, `TRANSFER:IN:${reference}`, 'TRANSFER_CLEARING_IN', 'AFN', [dr('INVENTORY', cost), cr('TRANSFER_CLEARING', cost)], `Inventory transfer ${reference}`, z);
    }
    await t.stock.update({
      where: { id: a.id },
      data: { available: { decrement: amount }, value: { decrement: cost } },
    });
    await t.stock.update({
      where: { id: z.id },
      data: { available: { increment: amount }, value: { increment: cost } },
    });
    const row = await t.transfer.create({
      data: {
        reference,
        sourceId: a.id,
        destinationId: z.id,
        amount,
        cost,
        actorId: u.id,
      },
    });
    await movement(t, u, a.id, reference, 'TRANSFER_OUT', -amount);
    await movement(t, u, z.id, reference, 'TRANSFER_IN', amount);
    await audit(t, u, 'TRANSFER', reference);
    return row;
  }
  r.post('/transfers', async (req, res) => {
    const b = req.body,
      u = req.user;
    const result = await tx(async (t) => {
      const amount = money(b.amount),
        reference = ref(b.reference);
      const source = await byId(t, 'stock', str(b.sourceId));
      const destination = await byId(t, 'stock', str(b.destinationId));
      assertStockScope(source, u);
      assertStockScope(destination, u);
      if (source.id === destination.id || source.available < amount)
        fail('Invalid transfer or insufficient stock');
      const a = await validateStockForPosting(t, source),
        z = await validateStockForPosting(t, destination);
      if (a.networkId !== z.networkId) fail('Network mismatch');
      await validateSalePostingPeriod(t, { createdAt: new Date() });
      const cost = stockCost(source, amount);
      const policy = await t.approvalPolicy.findUnique({
        where: { id: 'FINANCE:TRANSFER:AFN' },
      });
      if (
        policy?.enabled &&
        (policy.threshold === null || cost >= policy.threshold)
      ) {
        if (cost <= 0n) fail('A valued transfer is required for approval', 409);
        const request = await t.approvalRequest.create({
          data: {
            kind: 'TRANSFER',
            reference,
            payload: {
              reference,
              amount: String(b.amount),
              sourceId: source.id,
              destinationId: destination.id,
            },
            amount: cost,
            currency: 'AFN',
            approverRoles: policy.approverRoles,
            requesterId: u.id,
          },
        });
        await t.approvalEvent.create({
          data: {
            requestId: request.id,
            actorId: u.id,
            action: 'REQUESTED',
            reason: '',
          },
        });
        await audit(t, u, 'TRANSFER_APPROVAL_REQUESTED', reference);
        return { pending: true, row: request };
      }
      return { pending: false, row: await executeTransfer(t, b, u) };
    });
    res.status(result.pending ? 202 : 201).json(result.row);
  });
  function statementDates(query) {
    const from = query.from ? dateBoundary(str(query.from, 10), 'from') : null;
    const to = query.to ? dateBoundary(str(query.to, 10), 'to', 1) : null;
    if (from && to && from >= to) fail('Invalid statement date range');
    return { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) };
  }
  async function statementJournalScope(client, user, customerIds, requested = {}) {
    const branchId = user.role === 'BRANCH_MANAGER' ? user.branchId : requested.branchId;
    const agencyId = user.role === 'AGENCY' ? user.agencyId : requested.agencyId;
    const scope = { ...(branchId ? { branchId } : {}), ...(agencyId ? { agencyId } : {}) };
    if (!Object.keys(scope).length || !customerIds.length) return { stock: scope, journal: scope };
    const agency = agencyId ? await client.agency.findUnique({ where: { id: agencyId }, select: { branchId: true } }) : null;
    if (agencyId && !agency) fail('Agency assignment is unavailable', 409);
    const unresolved = await client.journalLine.findFirst({
      where: { partyId: { in: customerIds }, account: { in: ['AR', 'CUSTOMER_ADVANCE'] }, journal: agencyId ? { OR: [{ branchId: null, scopeAssignment: null }, { branchId: agency.branchId, agencyId: null, scopeAssignment: null }] } : { branchId: null, scopeAssignment: null } },
      select: { id: true },
    });
    if (unresolved) fail('Customer balances require reconciliation of entries without verified organizational attribution', 409);
    return { stock: scope, journal: { OR: [scope, { branchId: null, scopeAssignment: { is: scope } }] } };
  }
  r.get(['/statements', '/statements/summary'], async (req, res) => {
    const result = await db.$transaction(async (t) => {
    const where = recordScope('customers', req.user);
    if (where === null) fail('Forbidden', 403);
    if (req.query.branchId) {
      const branchId = str(req.query.branchId);
      if (
        req.user.role === 'AGENCY' ||
        (req.user.role === 'BRANCH_MANAGER' && branchId !== req.user.branchId)
      )
        fail('Forbidden', 403);
      where.branchId = branchId;
    }
    if (req.query.agencyId) {
      const agencyId = str(req.query.agencyId);
      if (
        req.user.role === 'BRANCH_MANAGER' ||
        (req.user.role === 'AGENCY' && agencyId !== req.user.agencyId)
      )
        fail('Forbidden', 403);
      where.agencyId = agencyId;
    }
    const customers = await t.customer.findMany({
      where,
      select: { id: true, name: true },
      take: 10000,
    });
    const ids = customers.map((customer) => customer.id);
    const journalScope = await statementJournalScope(t, req.user, ids, { branchId: where.branchId, agencyId: where.agencyId });
    const entries = ids.length
      ? await t.journalLine.groupBy({
          by: ['partyId', 'account'],
          where: {
            partyId: { in: ids },
            account: { in: ['AR', 'CUSTOMER_ADVANCE'] },
            journal: { currency: 'AFN', ...journalScope.journal },
          },
          _sum: { debit: true, credit: true },
        })
      : [];
    const totals = new Map(
      ids.map((id) => [id, { receivable: 0n, advance: 0n }]),
    );
    for (const entry of entries) {
      const amount = (entry._sum.debit ?? 0n) - (entry._sum.credit ?? 0n);
      if (entry.account === 'AR')
        totals.get(entry.partyId).receivable += amount;
      else totals.get(entry.partyId).advance -= amount;
    }
    const date = statementDates(req.query);
    const salesScope = recordScope('sales', req.user);
    const sales = ids.length
      ? await t.sale.aggregate({
          where: {
            customerId: { in: ids },
            ...(salesScope ?? {}),
            ...(Object.keys(journalScope.stock).length ? { stock: journalScope.stock } : {}),
            status: 'SUCCESS',
            ...(Object.keys(date).length ? { createdAt: date } : {}),
          },
          _sum: { price: true },
          _count: true,
        })
      : { _sum: { price: 0n }, _count: 0 };
    return {
      scope:
        req.user.role === 'AGENCY'
          ? 'AGENCY'
          : req.user.role === 'BRANCH_MANAGER'
            ? 'BRANCH'
            : 'FILTERED',
      currency: 'AFN',
      customers: customers.map((customer) => ({
        ...customer,
        ...totals.get(customer.id),
      })),
      receivable: [...totals.values()].reduce(
        (sum, row) => sum + row.receivable,
        0n,
      ),
      customerAdvances: [...totals.values()].reduce(
        (sum, row) => sum + row.advance,
        0n,
      ),
      successfulSales: sales._count,
      salesRevenue: sales._sum.price ?? 0n,
      limitation:
        'Customer accounts only; branch or agency cash and supplier payables require posting attribution.',
    };
    }, { isolationLevel: 'RepeatableRead' });
    res.json(result);
  });
  r.get('/statements/customers/:id', async (req, res) => {
    const result = await db.$transaction(async (t) => {
    const scope = recordScope('customers', req.user);
    if (scope === null) fail('Forbidden', 403);
    const customer = await t.customer.findFirst({
      where: { id: req.params.id, ...scope },
    });
    if (!customer) fail('Record not found', 404);
    const journalScope = await statementJournalScope(t, req.user, [customer.id]);
    const date = statementDates(req.query);
    const journalWhere = {
      partyId: customer.id,
      account: { in: ['AR', 'CUSTOMER_ADVANCE'] },
      journal: {
        currency: 'AFN',
        ...journalScope.journal,
        ...(Object.keys(date).length ? { createdAt: date } : {}),
      },
    };
    const [receivable, advance, total, entries, sales] = await Promise.all([
      t.journalLine.aggregate({ where: { partyId: customer.id, account: 'AR', journal: { currency: 'AFN', ...journalScope.journal } }, _sum: { debit: true, credit: true } }).then((row) => (row._sum.debit ?? 0n) - (row._sum.credit ?? 0n)),
      t.journalLine.aggregate({ where: { partyId: customer.id, account: 'CUSTOMER_ADVANCE', journal: { currency: 'AFN', ...journalScope.journal } }, _sum: { debit: true, credit: true } }).then((row) => (row._sum.debit ?? 0n) - (row._sum.credit ?? 0n)),
      t.journalLine.count({ where: journalWhere }),
      t.journalLine.findMany({
        where: journalWhere,
        include: {
          journal: { select: { reference: true, kind: true, createdAt: true } },
        },
        orderBy: { journal: { createdAt: 'desc' } },
        take: 100,
      }),
      t.sale.findMany({
        where: {
          customerId: customer.id,
          ...(recordScope('sales', req.user) ?? {}),
          ...(Object.keys(date).length ? { createdAt: date } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          reference: true,
          status: true,
          price: true,
          paid: true,
          createdAt: true,
        },
      }),
    ]);
    const allocations = sales.length
      ? await t.paymentAllocation.findMany({
          where: {
            invoiceType: 'SALE',
            invoiceId: { in: sales.map((sale) => sale.id) },
            partyId: customer.id,
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        })
      : [];
    return {
      customer: {
        id: customer.id,
        name: customer.name,
        branchId: customer.branchId,
        agencyId: customer.agencyId,
      },
      currency: 'AFN',
      receivable,
      advance: -advance,
      entries,
      total,
      sales,
      allocations,
    };
    }, { isolationLevel: 'RepeatableRead' });
    res.json(result);
  });
  r.get('/statements/agencies/:id', async (req, res) => {
    if (!canReadModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR', 'BRANCH_MANAGER', 'AGENCY'], 'statements')) fail('Forbidden', 403);
    const result = await db.$transaction(async (t) => {
    const agency = await t.agency.findUnique({ where: { id: req.params.id }, select: { id: true, name: true, branchId: true } });
    if (!agency || (req.user.role === 'AGENCY' && agency.id !== req.user.agencyId) || (req.user.role === 'BRANCH_MANAGER' && agency.branchId !== req.user.branchId)) fail('Agency not found', 404);
    await ensureLedger(t);
    await assertBranchLedgerComplete(t, agency.branchId);
    const agencyScope = { OR: [{ agencyId: agency.id }, { branchId: null, scopeAssignment: { is: { agencyId: agency.id } } }] };
    const allowedAccounts = ['CASH', 'AR', 'CUSTOMER_ADVANCE'];
    const date = statementDates(req.query);
    const [totals, entries] = await Promise.all([
      t.journalLine.groupBy({ by: ['account'], where: { account: { in: allowedAccounts }, journal: { currency: 'AFN', ...agencyScope } }, _sum: { debit: true, credit: true } }),
      t.journalLine.findMany({
        where: {
          AND: [
            { OR: [
              { account: { in: ['AR', 'CUSTOMER_ADVANCE'] } },
              { account: 'CASH', journal: { kind: { in: ['SALE', 'CUSTOMER_PAYMENT', 'CUSTOMER_ADVANCE', 'FX_IN', 'FX_OUT'] } } },
              { account: 'CASH', journal: { kind: 'ALLOCATION', note: { startsWith: 'SALE:' } } },
            ] },
            { journal: { ...agencyScope, ...(Object.keys(date).length ? { createdAt: date } : {}) } },
          ],
        },
        select: { id: true, account: true, partyId: true, debit: true, credit: true, journal: { select: { reference: true, kind: true, currency: true, createdAt: true } } },
        orderBy: [{ journal: { createdAt: 'desc' } }, { id: 'asc' }], take: 100,
      }),
    ]);
    const value = (account) => {
      const row = totals.find((item) => item.account === account);
      return (row?._sum.debit ?? 0n) - (row?._sum.credit ?? 0n);
    };
    const usdCash = await t.journalLine.aggregate({ where: { account: 'CASH', journal: { currency: 'USD', ...agencyScope } }, _sum: { debit: true, credit: true } });
    return { agency, currency: 'AFN', cash: value('CASH'), cashUsd: (usdCash._sum.debit ?? 0n) - (usdCash._sum.credit ?? 0n), receivable: value('AR'), customerAdvances: -value('CUSTOMER_ADVANCE'), entries,
      limitation: 'Balances use attributed agency accounts. History shows customer and exchange activity only; confidential cost and supplier transactions are excluded, so it does not reconstruct cash balances. Entries are limited to the most recent 100.' };
    }, { isolationLevel: 'RepeatableRead' });
    res.json(result);
  });
  r.get('/statements/suppliers/:id', async (req, res) => {
    if (!canReadModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'], 'statements'))
      fail('Forbidden', 403);
    const supplier = await db.supplier.findUnique({
      where: { id: req.params.id },
      select: { id: true, name: true },
    });
    if (!supplier) fail('Record not found', 404);
    const date = statementDates(req.query);
    const [payable, advance, entries, purchases] = await Promise.all([
      balance(db, 'AP', 'AFN', supplier.id),
      balance(db, 'SUPPLIER_ADVANCE', 'AFN', supplier.id),
      db.journalLine.findMany({
        where: {
          partyId: supplier.id,
          account: { in: ['AP', 'SUPPLIER_ADVANCE'] },
          journal: {
            currency: 'AFN',
            ...(Object.keys(date).length ? { createdAt: date } : {}),
          },
        },
        include: {
          journal: { select: { reference: true, kind: true, createdAt: true } },
        },
        orderBy: { journal: { createdAt: 'desc' } },
        take: 100,
      }),
      db.purchase.findMany({
        where: {
          supplierId: supplier.id,
          ...(Object.keys(date).length ? { createdAt: date } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          reference: true,
          cost: true,
          paid: true,
          createdAt: true,
        },
      }),
    ]);
    res.json({
      supplier,
      currency: 'AFN',
      payable: -payable,
      advance,
      entries,
      purchases,
    });
  });
  r.get('/dashboard', async (req, res) => {
    // Dashboard periods use Afghanistan local-day boundaries (UTC+04:30).
    const dayLength = 86400000;
    const offset = 270 * 60000;
    const now = new Date();
    const localNow = new Date(now.getTime() + offset);
    const today = new Date(Date.UTC(
      localNow.getUTCFullYear(),
      localNow.getUTCMonth(),
      localNow.getUTCDate(),
    ) - offset);
    const period = req.query.period ? str(req.query.period, 20) : '';
    let day = today;
    let end = new Date(+today + dayLength);
    let where = { createdAt: { gte: today, lt: end } };

    if (period === 'all') {
      where = {};
      end = now;
    } else if (period === 'last-month') {
      const monthStart = new Date(Date.UTC(
        localNow.getUTCFullYear(),
        localNow.getUTCMonth(),
        1,
      ));
      const previousMonthStart = new Date(Date.UTC(
        localNow.getUTCFullYear(),
        localNow.getUTCMonth() - 1,
        1,
      ));
      const rangeStart = new Date(+previousMonthStart - offset);
      const rangeEnd = new Date(+monthStart - offset);
      where = { createdAt: { gte: rangeStart, lt: rangeEnd } };
      end = rangeEnd;
      day = new Date(+rangeEnd - dayLength);
    } else if (period === 'custom') {
      const rangeStart = dateBoundary(str(req.query.from, 10), 'dashboard from');
      const rangeEnd = dateBoundary(str(req.query.to, 10), 'dashboard to', 1);
      if (rangeEnd <= rangeStart) fail('Invalid dashboard date range');
      where = { createdAt: { gte: rangeStart, lt: rangeEnd } };
      end = rangeEnd;
      day = new Date(+rangeEnd - dayLength);
    } else if (period) {
      fail('Invalid dashboard period');
    } else if (req.query.date) {
      day = dateBoundary(str(req.query.date, 10), 'dashboard');
      end = new Date(+day + dayLength);
      where = { createdAt: { gte: day, lt: end } };
    }
    const selectedModule = (permission) =>
      req.user.role === 'ADMIN' ||
      !req.user.permissionsConfigured ||
      req.user.permissions?.includes(permission);
    const customFinanceAccess = req.user.permissionsConfigured &&
      ['finance', 'reports', 'statements', 'approvals', 'commissions'].some(selectedModule);
    const financialRole = [
      'ADMIN',
      'MANAGER',
      'ACCOUNTANT',
      'AUDITOR',
    ].includes(req.user.role) || customFinanceAccess;
    const stockScope = assignedStocks(req.user);
    if (req.query.branchId) {
      const branchId = str(req.query.branchId);
      if (!financialRole && req.user.branchId !== branchId)
        fail('Forbidden', 403);
      stockScope.branchId = branchId;
    }
    const dataScope = { stock: stockScope };
    const purchaseScope = dataScope;
    const financial = financialRole && !stockScope.branchId;
    const [
      sales,
      purchases,
      stock,
      pending,
      failed,
      agencies,
      customers,
      networks,
      recent,
      series,
    ] = await Promise.all([
      db.sale.aggregate({
        where: { ...dataScope, ...where, status: 'SUCCESS' },
        _sum: { price: true },
        _count: true,
      }),
      db.purchase.aggregate({
        where: { ...purchaseScope, ...where },
        _sum: { cost: true },
      }),
      db.stock.aggregate({
        where: stockScope,
        _sum: { available: true, reserved: true },
      }),
      db.sale.count({ where: { ...dataScope, status: 'PENDING' } }),
      db.sale.count({ where: { ...dataScope, status: 'FAILED' } }),
      db.agency.count({
        where: {
          active: true,
          ...(stockScope.branchId ? { branchId: stockScope.branchId } : {}),
          ...(stockScope.agencyId ? { id: stockScope.agencyId } : {}),
        },
      }),
      db.customer.count({ where: { ...stockScope, active: true } }),
      db.network.findMany({
        select: {
          id: true,
          name: true,
          code: true,
          active: true,
          lowStock: true,
        },
        orderBy: { name: 'asc' },
      }),
      db.sale.findMany({
        where: { ...dataScope, createdAt: { ...(where.createdAt ?? {}), lt: end } },
        take: 5,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          kind: true,
          price: true,
          status: true,
          createdAt: true,
          stock: {
            select: {
              sim: {
                select: { network: { select: { name: true, code: true } } },
              },
            },
          },
        },
      }),
      Promise.all(
        Array.from({ length: 7 }, (_, i) => {
          const d = new Date(+day - (6 - i) * 86400000),
            range = { createdAt: { gte: d, lt: new Date(+d + 86400000) } };
          return Promise.all([
            db.sale.aggregate({
              where: { ...dataScope, ...range, status: 'SUCCESS' },
              _sum: { price: true },
            }),
            db.purchase.aggregate({
              where: { ...purchaseScope, ...range },
              _sum: { cost: true },
            }),
            financial
              ? db.journalLine.groupBy({
                  by: ['account'],
                  where: {
                    account: { in: ['REVENUE', 'COGS', 'EXPENSE', 'COMMISSION', 'SALARY', 'INVENTORY_LOSS', 'INVENTORY_ADJUSTMENT'] },
                    journal: { currency: 'AFN', ...range },
                  },
                  _sum: { debit: true, credit: true },
                })
              : Promise.resolve(null),
          ]).then(([a, b, ledgerRows]) => {
            const ledger = new Map((ledgerRows ?? []).map((row) => [row.account, row._sum]));
            const amount = (account) => ledger.get(account) ?? { debit: 0n, credit: 0n };
            const income = amount('REVENUE').credit - amount('REVENUE').debit;
            const expenseAccounts = ['COGS', 'EXPENSE', 'COMMISSION', 'SALARY', 'INVENTORY_LOSS', 'INVENTORY_ADJUSTMENT'];
            const expenses = expenseAccounts.reduce((sum, account) => sum + amount(account).debit - amount(account).credit, 0n);
            return {
              date: new Date(+d + offset).toISOString().slice(0, 10),
              sales: a._sum.price ?? 0n,
              purchases: financialRole ? (b._sum.cost ?? 0n) : null,
              profit: financial ? income - expenses : null,
              income: financial ? income : null,
              expenses: financial ? expenses : null,
            };
          });
        }),
      ),
    ]);
    const networkStats = await Promise.all(
      networks.map(async (n) => {
        const [a, b] = await Promise.all([
          db.stock.aggregate({
            where: { sim: { networkId: n.id }, ...stockScope },
            _sum: { available: true, reserved: true },
          }),
          db.sale.aggregate({
            where: {
              ...dataScope,
              ...where,
              status: 'SUCCESS',
              stock: { sim: { networkId: n.id }, ...stockScope },
            },
            _sum: { price: true },
          }),
        ]);
        return {
          ...n,
          available: a._sum.available ?? 0n,
          reserved: a._sum.reserved ?? 0n,
          sales: b._sum.price ?? 0n,
        };
      }),
    );
    const simTotals = await db.stock.groupBy({
      by: ['simId'],
      where: stockScope,
      _sum: { available: true, reserved: true },
      orderBy: [{ _sum: { available: 'desc' } }, { simId: 'asc' }],
      take: 8,
    });
    const sims = await db.sim.findMany({
      where: { id: { in: simTotals.map((row) => row.simId) } },
      select: { id: true, number: true },
    });
    const simNames = new Map(sims.map((sim) => [sim.id, sim.number]));
    const [activeSims, packageCount, suppliers, branches, employees, serviceSales] = await Promise.all([
      db.sim.count({ where: { active: true, stocks: { some: stockScope } } }),
      db.package.count(),
      financialRole && !stockScope.branchId ? db.supplier.count({ where: { active: true } }) : Promise.resolve(null),
      stockScope.branchId
        ? db.branch.count({ where: { id: stockScope.branchId, active: true } })
        : financialRole ? db.branch.count({ where: { active: true } }) : Promise.resolve(null),
      financialRole && !stockScope.branchId ? db.employee.count({ where: { active: true } }) : Promise.resolve(null),
      db.sale.groupBy({
        by: ['kind'],
        where: { ...dataScope, ...where, status: 'SUCCESS' },
        _sum: { price: true },
        _count: true,
      }),
    ]);
    const canSeeApprovalQueue = financial && (
      ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'].includes(req.user.role) ||
      (req.user.permissionsConfigured && selectedModule('approvals'))
    );
    const [approvalRows, approvalTotal, recentActivities] = await Promise.all([
      canSeeApprovalQueue
        ? db.approvalRequest.findMany({
            where: { status: 'PENDING', approverRoles: { has: req.user.role }, requesterId: { not: req.user.id } },
            select: { id: true, reference: true, kind: true, amount: true, currency: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 5,
          })
        : Promise.resolve([]),
      canSeeApprovalQueue
        ? db.approvalRequest.count({ where: { status: 'PENDING', approverRoles: { has: req.user.role }, requesterId: { not: req.user.id } } })
        : Promise.resolve(null),
      db.auditLog.findMany({
        where: { createdAt: { ...(where.createdAt ?? {}), lt: end }, ...(!financial || stockScope.branchId ? { actorId: req.user.id } : {}) },
        select: { id: true, actorId: true, action: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
    ]);
    const activityActors = await db.user.findMany({
      where: { id: { in: [...new Set(recentActivities.map((row) => row.actorId))] } },
      select: { id: true, name: true },
    });
    const actorNames = new Map(activityActors.map((actor) => [actor.id, actor.name]));
    const agencySalesByCustomer = financial
      ? await db.sale.groupBy({
          by: ['customerId'],
          where: { ...dataScope, ...where, status: 'SUCCESS' },
          _sum: { price: true },
        })
      : [];
    const agencyCustomers = agencySalesByCustomer.length
      ? await db.customer.findMany({
          where: { id: { in: agencySalesByCustomer.map((row) => row.customerId) }, agencyId: { not: null } },
          select: { id: true, agencyId: true },
        })
      : [];
    const customerAgencies = new Map(agencyCustomers.map((row) => [row.id, row.agencyId]));
    const agencyTotals = new Map();
    for (const row of agencySalesByCustomer) {
      const agencyId = customerAgencies.get(row.customerId);
      if (agencyId) agencyTotals.set(agencyId, (agencyTotals.get(agencyId) ?? 0n) + (row._sum.price ?? 0n));
    }
    const topAgencyIds = [...agencyTotals.entries()].sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0)).slice(0, 5);
    const topAgencyRows = topAgencyIds.length
      ? await db.agency.findMany({ where: { id: { in: topAgencyIds.map(([id]) => id) } }, select: { id: true, name: true } })
      : [];
    const agencyNames = new Map(topAgencyRows.map((row) => [row.id, row.name]));
    let finance = null;
    if (financial) {
      const [afn, usd, ar, ap, profit, expenses, commissions, availableCredit, [agency]] = await Promise.all([
        balance(db, 'CASH', 'AFN'),
        balance(db, 'CASH', 'USD'),
        db.journalLine.aggregate({
          where: { account: 'AR', journal: { currency: 'AFN' } },
          _sum: { debit: true, credit: true },
        }),
        db.journalLine.aggregate({
          where: { account: 'AP', journal: { currency: 'AFN' } },
          _sum: { debit: true, credit: true },
        }),
        db.journalLine.aggregate({
          where: {
            account: {
              in: ['REVENUE', 'COGS', 'EXPENSE', 'COMMISSION', 'SALARY', 'INVENTORY_LOSS', 'INVENTORY_ADJUSTMENT'],
            },
            journal: { currency: 'AFN', ...where },
          },
          _sum: { debit: true, credit: true },
        }),
        db.journalLine.aggregate({
          where: { account: 'EXPENSE', journal: { currency: 'AFN', ...where } },
          _sum: { debit: true, credit: true },
        }),
        db.journalLine.aggregate({
          where: { account: 'COMMISSION', journal: { currency: 'AFN', ...where } },
          _sum: { debit: true, credit: true },
        }),
        db.$queryRaw`
          SELECT COALESCE(SUM(GREATEST(
            c."creditLimit"
            - COALESCE((SELECT SUM(l.debit - l.credit) FROM "JournalLine" l
              INNER JOIN "Journal" j ON j.id = l."journalId"
              WHERE l.account = 'AR' AND l."partyId" = c.id AND j.currency = 'AFN'), 0)
            - COALESCE((SELECT SUM(s.price - s.paid) FROM "Sale" s
              WHERE s."customerId" = c.id AND s.status = 'PENDING'), 0),
            0
          )), 0)::text AS balance
          FROM "Customer" c
          WHERE c.active = TRUE
        `,
        db.$queryRaw`
          SELECT COALESCE(SUM(l.debit - l.credit), 0)::text AS balance
          FROM "JournalLine" l INNER JOIN "Journal" j ON j.id = l."journalId"
          INNER JOIN "Customer" c ON c.id = l."partyId"
          WHERE l.account = 'AR' AND j.currency = 'AFN' AND c."agencyId" IS NOT NULL
        `,
      ]);
      finance = {
        afn,
        usd,
        availableCredit: BigInt(availableCredit[0]?.balance ?? '0'),
        receivables: (ar._sum.debit ?? 0n) - (ar._sum.credit ?? 0n),
        agencyReceivables: agency.balance,
        payables: (ap._sum.credit ?? 0n) - (ap._sum.debit ?? 0n),
        profit: (profit._sum.credit ?? 0n) - (profit._sum.debit ?? 0n),
        expenses: (expenses._sum.debit ?? 0n) - (expenses._sum.credit ?? 0n),
        commissions: (commissions._sum.debit ?? 0n) - (commissions._sum.credit ?? 0n),
      };
    }
    const dashboardSeries = series.map((row) => ({
      ...row,
      sales: selectedModule('sales') ? row.sales : null,
      purchases: selectedModule('purchases') ? row.purchases : null,
      profit: selectedModule('reports') ? row.profit : null,
      income: selectedModule('reports') ? row.income : null,
      expenses: selectedModule('reports') ? row.expenses : null,
    }));
    const dashboardNetworks = selectedModule('networks') || selectedModule('stocks')
      ? networkStats.map((network) => ({
          ...network,
          available: selectedModule('stocks') ? network.available : null,
          reserved: selectedModule('stocks') ? network.reserved : null,
          lowStock: selectedModule('stocks') ? network.lowStock : null,
          sales: selectedModule('sales') ? network.sales : null,
        }))
      : [];
    const dashboardFinance = selectedModule('finance')
      ? finance
      : finance && (selectedModule('reports') || selectedModule('commissions') || selectedModule('statements'))
        ? {
            ...(selectedModule('reports') ? { profit: finance.profit, expenses: finance.expenses } : {}),
            ...(selectedModule('commissions') ? { commissions: finance.commissions } : {}),
            ...(selectedModule('statements') ? { receivables: finance.receivables } : {}),
          }
        : null;
    res.json({
      date: new Date(+day + offset).toISOString().slice(0, 10),
      sales: selectedModule('sales') ? (sales._sum.price ?? 0n) : null,
      purchases: selectedModule('purchases') ? (purchases._sum.cost ?? 0n) : null,
      available: selectedModule('stocks') ? (stock._sum.available ?? 0n) : null,
      reserved: selectedModule('stocks') ? (stock._sum.reserved ?? 0n) : null,
      pending: selectedModule('sales') ? pending : null,
      failed: selectedModule('sales') ? failed : null,
      agencies: selectedModule('agencies') ? agencies : null,
      customers: selectedModule('customers') ? customers : null,
      summary: {
        suppliers: selectedModule('suppliers') ? suppliers : null,
        branches: selectedModule('branches') ? branches : null,
        employees: selectedModule('employees') ? employees : null,
        activeSims: selectedModule('sims') ? activeSims : null,
        networks: selectedModule('networks') ? networks.length : null,
        packages: selectedModule('packages') ? packageCount : null,
        pendingApprovals: selectedModule('approvals') ? approvalTotal : null,
        successfulTransactions: selectedModule('sales') ? sales._count : null,
        failedTransactions: selectedModule('sales') ? failed : null,
        pendingTransactions: selectedModule('sales') ? pending : null,
      },
      pendingApprovals: selectedModule('approvals') ? approvalRows : [],
      recentActivities: selectedModule('audit') ? recentActivities.map((row) => ({ ...row, actorName: actorNames.get(row.actorId) ?? '' })) : [],
      topAgencies: selectedModule('agencies') ? topAgencyIds.map(([id, value]) => ({ id, name: agencyNames.get(id) ?? '', sales: value })) : [],
      salesByService: selectedModule('sales') ? serviceSales.map((row) => ({ kind: row.kind, amount: row._sum.price ?? 0n, count: row._count })) : [],
      saleCount: selectedModule('sales') ? sales._count : null,
      networks: dashboardNetworks,
      simBalances: selectedModule('stocks') ? simTotals.map((row) => ({
        id: row.simId,
        number: simNames.get(row.simId),
        available: row._sum.available ?? 0n,
        reserved: row._sum.reserved ?? 0n,
      })) : [],
      recent: selectedModule('sales') ? recent.map(({ stock, ...v }) => ({
        ...v,
        network: stock.sim.network.name,
      })) : [],
      series: dashboardSeries,
      finance: dashboardFinance,
    });
  });

  r.get('/users', async (req, res) => {
    const { where, page, pageSize, orderBy, skip, take } = buildListQuery(
      'users',
      req.query,
    );
    const rows = await db.user.findMany({
      where,
      orderBy,
      skip,
      take,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        branchId: true,
        agencyId: true,
        employeeId: true,
        active: true,
        createdAt: true,
        branch: { select: { name: true } },
        agency: { select: { name: true } },
        employee: { select: { name: true } },
      },
    });
    const labels = {};
    for (const row of rows) {
      if (row.branch) labels[row.branchId] = row.branch.name;
      if (row.agency) labels[row.agencyId] = row.agency.name;
      if (row.employee) labels[row.employeeId] = row.employee.name;
      delete row.branch;
      delete row.agency;
      delete row.employee;
    }
    res.json({
      rows,
      total: await db.user.count({ where }),
      page,
      pageSize,
      labels,
    });
  });
  r.post('/users', async (req, res) => {
    const b = req.body,
      role = str(b.role);
    if (!normalizeEmail(b.email)) fail('Invalid email');
    const v = await tx(async (t) => {
      const { passwordMinLength } = await readSecuritySettings(t);
      const password = passwordInput(b.password, passwordMinLength);
      const u = await t.user.create({
        data: {
          name: str(b.name),
          email: normalizeEmail(b.email),
          phone: phoneText(b.phone),
          passwordHash: passwordHash(password),
          role,
          ...(b.permissions !== undefined ? userPermissions(b.permissions) : {}),
          ...(await userAssignment(t, role, b)),
          ...(b.employeeId
            ? {
                employeeId: (
                  await activeRecord(t, 'employee', str(b.employeeId))
                ).id,
              }
            : {}),
          active: activeFlag(b.active),
        },
      });
      await audit(t, req.user, 'CREATE_USER', u.id);
      return safeUser(u);
    });
    res.status(201).json(v);
  });
  r.get('/users/:id', async (req, res) => {
    const u = await db.user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        permissions: true,
        permissionsConfigured: true,
        branchId: true,
        agencyId: true,
        employeeId: true,
        active: true,
        createdAt: true,
      },
    });
    if (!u) fail('User not found', 404);
    res.json(u);
  });
  r.put('/users/:id', async (req, res) => {
    const b = req.body;
    if (b.email && !normalizeEmail(b.email))
      fail('Invalid email');
    const row = await tx(async (t) => {
      const existing = await byId(t, 'user', req.params.id);
      if (b.email && normalizeEmail(b.email) !== existing.email.toLowerCase())
        fail('Use the verified email-change workflow or authorized offline recovery', 409);
      if (existing.registrationStatus === 'PENDING') fail('Decide this registration in Approvals first', 409);
      if (existing.id === req.user.id && b.password) fail('Use your account password-change workflow', 409);
      const password = b.password ? passwordInput(b.password, (await readSecuritySettings(t)).passwordMinLength) : null;
      const role = b.role ?? existing.role;
      const assignment = await userAssignment(t, role, b, existing);
      const employeeId =
        b.employeeId === undefined
          ? existing.employeeId
          : b.employeeId
            ? (await activeRecord(t, 'employee', str(b.employeeId))).id
            : null;
      const active =
        b.active === undefined ? existing.active : activeFlag(b.active);
      if (
        existing.role === 'ADMIN' &&
        existing.active &&
        (!active || role !== 'ADMIN') &&
        (await t.user.count({ where: { role: 'ADMIN', active: true } })) <= 1
      )
        fail('Cannot disable or demote the last active administrator', 409);
      const data = {
        name: b.name ? str(b.name) : existing.name,
        email: existing.email,
        ...(b.phone !== undefined ? { phone: phoneText(b.phone) } : {}),
        role,
        ...assignment,
        employeeId,
        active,
        ...(b.permissions !== undefined ? userPermissions(b.permissions) : {}),
        ...(password ? { passwordHash: passwordHash(password) } : {}),
      };
      const updatedPermissions = b.permissions !== undefined && (
        !existing.permissionsConfigured ||
        JSON.stringify([...existing.permissions].sort()) !== JSON.stringify([...data.permissions].sort())
      );
      const saved = await t.user.update({ where: { id: existing.id }, data });
      if (
        !active ||
        password ||
        role !== existing.role ||
        updatedPermissions ||
        assignment.branchId !== existing.branchId ||
        assignment.agencyId !== existing.agencyId ||
        employeeId !== existing.employeeId
      ) {
        await t.session.deleteMany({ where: { userId: existing.id } });
        await t.loginChallenge.deleteMany({ where: { userId: existing.id } });
      }
      await audit(t, req.user, 'UPDATE_USER', existing.id);
      return safeUser(saved);
    });
    res.json(row);
  });
  r.delete('/users/:id', async (req, res) => {
    const row = await tx(async (t) => {
      const existing = await byId(t, 'user', req.params.id);
      if (existing.id === req.user.id)
        fail('Cannot deactivate your own account', 409);
      if (
        existing.role === 'ADMIN' &&
        existing.active &&
        (await t.user.count({ where: { role: 'ADMIN', active: true } })) <= 1
      )
        fail('Cannot deactivate the last active administrator', 409);
      const saved = await t.user.update({
        where: { id: existing.id },
        data: { active: false },
      });
      await t.session.deleteMany({ where: { userId: existing.id } });
      await t.loginChallenge.deleteMany({ where: { userId: existing.id } });
      await audit(t, req.user, 'DEACTIVATE_USER', existing.id);
      return { id: saved.id, archived: true };
    });
    res.json(row);
  });
  async function createFinance(t, b, u) {
    const kind = str(b.kind),
      currency = str(b.currency),
      amount = money(b.amount),
      reference = ref(b.reference),
      note = str(b.note, 500),
      partyId = b.partyId ? str(b.partyId) : '';
    if (!['AFN', 'USD'].includes(currency)) fail('Invalid currency');
    if (currency !== 'AFN' && !['CAPITAL', 'DRAW', 'EXPENSE'].includes(kind))
      fail('AFN required');
    const scope = await postingScope(t, b, u);
    if (scope && ['CUSTOMER_PAYMENT', 'CUSTOMER_ADVANCE'].includes(kind)) {
      const customer = await byId(t, 'customer', partyId);
      if (customer.branchId !== scope.branchId || (customer.agencyId ?? null) !== scope.agencyId)
        fail('Customer is outside the requested organization', 409);
    }
    await ensureLedger(t);
    let lines;
    const pair = (a, z) => [dr(a, amount), cr(z, amount)];
    switch (kind) {
      case 'CAPITAL':
        lines = pair('CASH', 'CAPITAL');
        break;
      case 'DRAW':
        lines = pair('DRAW', 'CASH');
        break;
      case 'EXPENSE':
        lines = pair('EXPENSE', 'CASH');
        break;
      case 'COMMISSION':
        lines = pair('COMMISSION', 'CASH');
        break;
      case 'COMMISSION_PAYOUT':
        if (
          !(await t.commissionContract.findFirst({
            where: {
              targetId: partyId,
              status: { in: ['APPROVED', 'INACTIVE'] },
            },
          }))
        )
          fail('Commission recipient not found');
        if (-(await balance(t, 'COMMISSION_PAYABLE', 'AFN', partyId)) < amount)
          fail('Exceeds accrued commission payable');
        lines = [dr('COMMISSION_PAYABLE', amount, partyId), cr('CASH', amount)];
        break;
      case 'CUSTOMER_PAYMENT':
        await byId(t, 'customer', partyId);
        if ((await balance(t, 'AR', 'AFN', partyId)) < amount)
          fail('Exceeds receivable');
        lines = [dr('CASH', amount), cr('AR', amount, partyId)];
        break;
      case 'SUPPLIER_PAYMENT':
        await byId(t, 'supplier', partyId);
        if (-(await balance(t, 'AP', 'AFN', partyId)) < amount)
          fail('Exceeds payable');
        lines = [dr('AP', amount, partyId), cr('CASH', amount)];
        break;
      case 'CUSTOMER_ADVANCE':
        await byId(t, 'customer', partyId);
        lines = [dr('CASH', amount), cr('CUSTOMER_ADVANCE', amount, partyId)];
        break;
      case 'SUPPLIER_ADVANCE':
        await byId(t, 'supplier', partyId);
        lines = [dr('SUPPLIER_ADVANCE', amount, partyId), cr('CASH', amount)];
        break;
      case 'SALARY_ACCRUAL':
        await byId(t, 'employee', partyId);
        lines = [dr('SALARY', amount), cr('SALARY_PAYABLE', amount, partyId)];
        break;
      case 'SALARY_PAYMENT':
        await byId(t, 'employee', partyId);
        if (-(await balance(t, 'SALARY_PAYABLE', 'AFN', partyId)) < amount)
          fail('Exceeds salary payable');
        lines = [dr('SALARY_PAYABLE', amount, partyId), cr('CASH', amount)];
        break;
      case 'EMPLOYEE_ADVANCE':
        await byId(t, 'employee', partyId);
        lines = [dr('EMPLOYEE_ADVANCE', amount, partyId), cr('CASH', amount)];
        break;
      default:
        fail('Unsupported operation');
    }
    await post(t, u, 'FIN:' + reference, kind, currency, lines, note, scope ? { ...scope, enforceCash: true } : null);
    const row = await t.financeOperation.create({
      data: {
        reference,
        kind,
        currency,
        amount,
        partyId,
        note,
        actorId: u.id,
      },
    });
    await audit(t, u, kind, reference);
    return row;
  }
  function approvalPolicyId(kind, currency) {
    if (!kind && !currency) return 'FINANCE';
    const reversalKinds = [
      'REVERSAL_PURCHASE',
      'REVERSAL_TRANSFER',
      'REVERSAL_STOCK_ADJUSTMENT',
      'REVERSAL_CAPITAL',
      'REVERSAL_DRAW',
      'REVERSAL_EXPENSE',
      'REVERSAL_COMMISSION',
      'REVERSAL_COMMISSION_PAYOUT',
      'REVERSAL_CUSTOMER_PAYMENT',
      'REVERSAL_SUPPLIER_PAYMENT',
      'REVERSAL_CUSTOMER_ADVANCE',
      'REVERSAL_SUPPLIER_ADVANCE',
      'REVERSAL_SALARY_ACCRUAL',
      'REVERSAL_SALARY_PAYMENT',
      'REVERSAL_EMPLOYEE_ADVANCE',
    ];
    const allowed = [
      'STOCK_ADJUSTMENT',
      'PURCHASE',
      'SALE',
      'TRANSFER',
      'ALLOCATION',
      'FX',
      'ALLOCATION',
      'FX_AFN',
      'FX_USD',
      'CAPITAL',
      'DRAW',
      'EXPENSE',
      'COMMISSION',
      'COMMISSION_PAYOUT',
      'CUSTOMER_PAYMENT',
      'SUPPLIER_PAYMENT',
      'CUSTOMER_ADVANCE',
      'SUPPLIER_ADVANCE',
      'SALARY_ACCRUAL',
      'SALARY_PAYMENT',
      'EMPLOYEE_ADVANCE',
      ...reversalKinds,
    ];
    if (
      !allowed.includes(kind) ||
      !['AFN', 'USD'].includes(currency) ||
      (currency === 'USD' && !['CAPITAL', 'DRAW', 'EXPENSE', 'FX', 'FX_USD', 'REVERSAL_CAPITAL', 'REVERSAL_DRAW', 'REVERSAL_EXPENSE'].includes(kind)) ||
      (kind === 'FX_USD' && currency !== 'USD') ||
      (kind.startsWith('REVERSAL_') &&
        currency === 'USD' &&
        !['REVERSAL_CAPITAL', 'REVERSAL_DRAW', 'REVERSAL_EXPENSE'].includes(
          kind,
        ))
    )
      fail('Invalid approval operation or currency');
    return `FINANCE:${kind}:${currency}`;
  }
  r.get('/approval-policy', async (req, res) => {
    if (!canReadModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'], 'approvals') && !hasModulePermission(req.user, 'approval-settings'))
      fail('Forbidden', 403);
    const id = approvalPolicyId(req.query.kind, req.query.currency);
    let policy = await db.approvalPolicy.findUnique({
      where: { id },
    });
    if (!policy) {
      const kind = req.query.kind;
      const fallbackId = ['FX_AFN', 'FX_USD'].includes(kind)
        ? `FINANCE:FX:${req.query.currency}`
        : ['CAPITAL', 'DRAW', 'EXPENSE', 'COMMISSION', 'COMMISSION_PAYOUT', 'CUSTOMER_PAYMENT', 'SUPPLIER_PAYMENT', 'CUSTOMER_ADVANCE', 'SUPPLIER_ADVANCE', 'SALARY_ACCRUAL', 'SALARY_PAYMENT', 'EMPLOYEE_ADVANCE'].includes(kind)
          ? 'FINANCE' : null;
      if (fallbackId) {
        const inherited = await db.approvalPolicy.findUnique({ where: { id: fallbackId } });
        if (inherited) policy = { ...inherited, id, inheritedFrom: fallbackId };
      }
    }
    res.json(
      policy ?? {
        id,
        enabled: String(req.query.kind ?? '').startsWith('REVERSAL_') || req.query.kind === 'STOCK_ADJUSTMENT',
        threshold: null,
        approverRoles: ['STOCK_ADJUSTMENT', 'REVERSAL_STOCK_ADJUSTMENT'].includes(req.query.kind) ? ['MANAGER'] : ['ADMIN', 'MANAGER'],
      },
    );
  });
  r.put('/approval-policy', async (req, res) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    const id = approvalPolicyId(req.body?.kind, req.body?.currency);
    const enabled = req.body?.enabled;
    if (typeof enabled !== 'boolean') fail('Invalid approval status');
    const mandatory = String(req.body?.kind ?? '').startsWith('REVERSAL_') || req.body?.kind === 'STOCK_ADJUSTMENT';
    if (mandatory && !enabled) fail('Independent approval is mandatory for this operation');
    const roles = req.body?.approverRoles;
    if (
      !Array.isArray(roles) ||
      roles.length === 0 ||
      new Set(roles).size !== roles.length ||
      roles.some(
        (role) =>
          !['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(role) ||
          (['REVERSAL_PURCHASE', 'REVERSAL_TRANSFER'].includes(
            req.body?.kind,
          ) &&
            role === 'ACCOUNTANT'),
      )
    )
      fail('Invalid approval roles');
    if (['STOCK_ADJUSTMENT', 'REVERSAL_STOCK_ADJUSTMENT'].includes(req.body?.kind) && (roles.length !== 1 || roles[0] !== 'MANAGER')) fail('Stock adjustments require independent manager approval');
    const threshold =
      req.body?.threshold === null || req.body?.threshold === ''
        ? null
        : money(req.body?.threshold, true);
    if (
      mandatory &&
      threshold !== null
    )
      fail('Mandatory approvals do not support amount thresholds');
    const reason = str(req.body?.reason, 500);
    const row = await tx(async (t) => {
      const actor = await byId(t, 'user', req.user.id);
      if (!actor.active || actor.role !== 'ADMIN') fail('Forbidden', 403);
      if (
        typeof req.body?.password !== 'string' ||
        !verify(req.body.password, actor.passwordHash)
      )
        fail('Invalid credentials', 401);
      const previous = await t.approvalPolicy.findUnique({ where: { id } });
      const policy = await t.approvalPolicy.upsert({
        where: { id },
        create: {
          id,
          enabled,
          threshold,
          approverRoles: roles,
          updatedById: actor.id,
          reason,
        },
        update: {
          enabled,
          threshold,
          approverRoles: roles,
          updatedById: actor.id,
          reason,
        },
      });
      await audit(
        t,
        actor,
        'APPROVAL_POLICY_CHANGED',
        JSON.stringify({
          id,
          enabled,
          threshold: threshold?.toString() ?? null,
          previous: previous ? { enabled: previous.enabled, threshold: previous.threshold?.toString() ?? null, roles: previous.approverRoles } : null,
          roles,
          reason,
        }),
      );
      return policy;
    });
    res.json(row);
  });
  r.get('/system-settings', async (req, res) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    const readOnly = String(process.env.DEMO_MODE ?? '').trim().toLowerCase() === 'true';
    res.json({ ...await readSettings(db), readOnly });
  });
  r.get('/system-information', async (req, res) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    const settings = await db.systemSettings.findUnique({ where: { id: 1 }, select: { updatedAt: true } });
    let databaseConnected = false;
    try { await db.$queryRaw`SELECT 1`; databaseConnected = true; } catch { /* report health without leaking the driver error */ }
    const hostedDemo = Boolean(process.env.VERCEL) || isDemoMode();
    const environment = hostedDemo ? 'hosted-demo'
      : process.env.NODE_ENV === 'production' ? 'production'
        : process.env.NODE_ENV === 'test' ? 'test' : 'development';
    res.json({
      version: packageJson.version, environment, backend: 'healthy', database: databaseConnected ? 'connected' : 'unavailable',
      lastSettingsUpdate: settings?.updatedAt?.toISOString() ?? null,
      capabilities: { databaseBackups: !hostedDemo, isolatedRestore: !hostedDemo, automaticScheduling: false, themes: true, rtlLanguages: true },
    });
  });
  r.patch('/system-settings', (req, _res, next) => {
    if (req.user.role !== 'ADMIN' || String(process.env.DEMO_MODE ?? '').trim().toLowerCase() === 'true')
      fail('Forbidden', 403);
    next();
  }, json({ limit: '2800kb', inflate: false }), async (req, res) => {
    if (needsSettingsReauthentication(req.body))
      await consumeRateLimit(`settings-reauth:${req.user.id}`, 10, 300_000);
    res.json(await updateSettings(tx, audit, req.user, req.body,
      (t, actor, required) => reauthenticateSettings(t, actor, req.body, required)));
  });
  r.get('/registration-requests', async (req, res) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    const rows = await db.user.findMany({
      where: { registrationStatus: 'PENDING' },
      select: { id: true, name: true, email: true, phone: true, createdAt: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    res.json({ rows, total: await db.user.count({ where: { registrationStatus: 'PENDING' } }), readOnly: isDemoMode() });
  });
  r.post('/registration-requests/:id/:decision', async (req, res) => {
    if (req.user.role !== 'ADMIN' || isDemoMode()) fail('Forbidden', 403);
    const decision = req.params.decision;
    if (!['approve', 'reject'].includes(decision)) fail('Unsupported decision', 404);
    await consumeRateLimit(`settings-reauth:${req.user.id}`, 10, 300_000);
    const result = await tx(async (t) => {
      const actor = await t.user.findUnique({ where: { id: req.user.id } });
      if (!actor?.active || actor.role !== 'ADMIN') fail('Forbidden', 403);
      await reauthenticateSettings(t, actor, req.body, (await readSecuritySettings(t)).requireAdminEmailOtp);
      const applicant = await t.user.findUnique({ where: { id: req.params.id } });
      if (!applicant || applicant.registrationStatus !== 'PENDING') fail('Registration request already decided', 409);
      const approved = decision === 'approve';
      if (approved && (applicant.role !== 'SALES' || applicant.permissions.length || !applicant.permissionsConfigured ||
          applicant.branchId || applicant.agencyId || applicant.employeeId || applicant.active))
        fail('Registration no longer matches the restricted account policy', 409);
      const saved = await t.user.update({
        where: { id: applicant.id },
        data: { registrationStatus: approved ? 'APPROVED' : 'REJECTED', active: approved },
      });
      await audit(t, actor, approved ? 'APPROVE_REGISTRATION' : 'REJECT_REGISTRATION', applicant.id);
      return { id: saved.id, registrationStatus: saved.registrationStatus, active: saved.active };
    });
    res.json(result);
  });
  r.get('/approvals', async (req, res) => {
    if (!canReadModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'], 'approvals'))
      fail('Forbidden', 403);
    const status = req.query.status ? str(req.query.status, 16) : null;
    if (
      status &&
      !['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(status)
    )
      fail('Invalid status');
    const page = Math.max(1, Math.min(10000, Number(req.query.page) || 1));
    const pageSize = Math.max(
      1,
      Math.min(100, Number(req.query.pageSize) || 25),
    );
    const q = req.query.q ? str(req.query.q, 100) : null;
    const where = {
      ...(status ? { status } : {}),
      ...(q ? { reference: { contains: q, mode: 'insensitive' } } : {}),
    };
    const rows = await db.approvalRequest.findMany({
      where,
      include: { events: { orderBy: { createdAt: 'asc' } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const reversalRows = rows.filter((row) => row.kind === 'REVERSAL');
    const targetIds = (targetType) =>
      reversalRows
        .filter((row) => row.payload?.targetType === targetType)
        .map((row) => row.payload?.targetId)
        .filter((id) => typeof id === 'string');
    const [financeTargets, purchaseTargets, transferTargets, stockAdjustmentTargets, saleTargets, saleVerificationRows] = await Promise.all([
      db.financeOperation.findMany({
        where: { id: { in: targetIds('FINANCE') } },
        select: { id: true, reference: true },
      }),
      db.purchase.findMany({
        where: { id: { in: targetIds('PURCHASE') } },
        select: { id: true, reference: true },
      }),
      db.transfer.findMany({
        where: { id: { in: targetIds('TRANSFER') } },
        select: { id: true, reference: true },
      }),
      db.approvalRequest.findMany({
        where: { id: { in: targetIds('STOCK_ADJUSTMENT') }, kind: 'STOCK_ADJUSTMENT' },
        select: { id: true, reference: true },
      }),
      db.sale.findMany({ where: { id: { in: targetIds('SALE') } }, select: { id: true, reference: true } }),
      db.saleReversalVerification.findMany({ where: { approvalRequestId: { in: reversalRows.filter((row) => row.payload?.targetType === 'SALE').map((row) => row.id) } }, select: { approvalRequestId: true, providerReference: true, evidenceReference: true, evidenceDigest: true, requesterId: true, verifierId: true, createdAt: true } }),
    ]);
    const targetMaps = {
      FINANCE: new Map(financeTargets.map((row) => [row.id, row.reference])),
      PURCHASE: new Map(purchaseTargets.map((row) => [row.id, row.reference])),
      TRANSFER: new Map(transferTargets.map((row) => [row.id, row.reference])),
      STOCK_ADJUSTMENT: new Map(stockAdjustmentTargets.map((row) => [row.id, row.reference])),
      SALE: new Map(saleTargets.map((row) => [row.id, row.reference])),
    };
    const expectedReversalReferences = reversalRows.map((row) => row.reference);
    const [reversalJournals, reversalMovements] = await Promise.all([
      db.journal.findMany({
        where: { reference: { in: expectedReversalReferences } },
        select: { reference: true },
      }),
      db.movement.findMany({
        where: { reference: { in: expectedReversalReferences } },
        select: { reference: true },
      }),
    ]);
    const completedReversals = new Set([
      ...reversalJournals.map((row) => row.reference),
      ...reversalMovements.map((row) => row.reference),
    ]);
    const eventActorIds = rows.flatMap((row) =>
      row.events.map((event) => event.actorId),
    );
    const actors = await db.user.findMany({
      where: {
        id: {
          in: [
            ...new Set(
              [...rows.flatMap((row) => [row.requesterId, row.approverId]), ...eventActorIds]
                .filter(Boolean),
            ),
          ],
        },
      },
      select: { id: true, name: true },
    });
    const names = Object.fromEntries(
      actors.map((actor) => [actor.id, actor.name]),
    );
    res.json({
      rows: rows.map((row) => ({
        ...row,
        requesterName: names[row.requesterId] ?? '',
        approverName: names[row.approverId] ?? '',
        events: row.events.map((event) => ({
          ...event,
          actorName: names[event.actorId] ?? '',
        })),
        ...(row.kind === 'REVERSAL'
          ? {
              originalTransactionReference:
                targetMaps[row.payload?.targetType]?.get(row.payload?.targetId) ??
                '',
              reversalTransactionReference: row.reference,
              reversalCompleted: completedReversals.has(row.reference),
              ...(row.payload?.targetType === 'SALE' ? { providerVerificationRecorded: saleVerificationRows.some((entry) => entry.approvalRequestId === row.id), providerVerification: saleVerificationRows.find((entry) => entry.approvalRequestId === row.id) ?? null, executionBlocked: true } : {}),
            }
          : {}),
      })),
      total: await db.approvalRequest.count({ where }),
      page,
      pageSize,
    });
  });
  r.post('/approvals/:id/:decision', async (req, res) => {
    const decision = req.params.decision;
    if (!['approve', 'reject', 'cancel'].includes(decision))
      fail('Unsupported decision', 404);
    const reason = str(req.body?.reason, 500);
    const result = await tx(async (t) => {
      const request = await t.approvalRequest.findUnique({
        where: { id: req.params.id },
      });
      if (!request) fail('Approval request not found', 404);
      if (request.status !== 'PENDING') fail('Approval already decided', 409);
      if (
        decision === 'cancel'
          ? request.requesterId !== req.user.id
          : !request.approverRoles.includes(req.user.role)
      )
        fail('Forbidden', 403);
      if (decision !== 'cancel' && request.requesterId === req.user.id)
        fail('A requester cannot approve or reject their own transaction', 403);
      const requester = await t.user.findUnique({
        where: { id: request.requesterId },
        include: assignmentRelations,
      });
      const requesterPath =
        request.kind === 'CASH_OWNERSHIP'
          ? '/cash-ownership-reconciliation/record/request'
          : request.kind === 'LEDGER_ATTRIBUTION'
          ? '/legacy-ledger-reconciliation/record/request'
          : request.kind === 'STOCK_ADJUSTMENT'
          ? '/stock-adjustments'
          : request.kind === 'REVERSAL'
          ? {
              FINANCE: '/finance',
              PURCHASE: '/purchases',
              TRANSFER: '/transfers',
              STOCK_ADJUSTMENT: '/stock-adjustments',
              SALE: '/sales',
            }[request.payload?.targetType]
          : request.kind === 'TRANSFER'
            ? '/transfers'
            : request.kind === 'ALLOCATION'
              ? '/allocations'
              : request.kind === 'FX'
                ? '/fx'
                : request.kind === 'PURCHASE'
                  ? '/purchases'
                  : request.kind === 'SALE'
                    ? '/sales'
                    : '/finance';
      if (!requesterPath) fail('Unsupported approval request', 409);
      if (!requester?.active || !canAccess(requester, 'POST', requesterPath))
        fail('Requester no longer has permission', 409);
      assertAssignment(requester);
      let operation = null;
      if (decision === 'approve') {
        if (request.kind === 'CASH_OWNERSHIP') {
          const p = request.payload;
          if (req.user.role !== 'MANAGER') fail('Independent manager approval required', 403);
          const { journal, cash, amount } = await reviewedCashJournal(t, p.journalId);
          await validateSalePostingPeriod(t, journal);
          await validateSalePostingPeriod(t, request);
          const source = journal.branchId ? { branchId: journal.branchId, agencyId: journal.agencyId } : journal.scopeAssignment?.branchId ? { branchId: journal.scopeAssignment.branchId, agencyId: journal.scopeAssignment.agencyId } : null;
          if ((source?.branchId ?? null) !== p.sourceBranchId || (source?.agencyId ?? null) !== p.sourceAgencyId || journal.reference !== p.journalReference || journal.currency !== request.currency || amount !== request.amount || cash.debit.toString() !== p.cashDebit || cash.credit.toString() !== p.cashCredit) fail('Cash journal changed; submit a new review', 409);
          const target = await postingScope(t, p, requester);
          if ((p.classification === 'COMPANY' && target) || (p.classification === 'BRANCH' && (!target || target.agencyId)) || (p.classification === 'AGENCY' && !target?.agencyId) || !['COMPANY', 'BRANCH', 'AGENCY'].includes(p.classification)) fail('Cash owner classification is invalid', 409);
          if ((source?.branchId ?? null) !== (target?.branchId ?? null) || (source?.agencyId ?? null) !== (target?.agencyId ?? null)) {
            const delta = cash.debit - cash.credit;
            const entries = [
              { suffix: 'ORIGIN', scope: source, delta: -delta },
              { suffix: 'OWNER', scope: target, delta },
            ].sort((a, b) => a.delta > b.delta ? -1 : a.delta < b.delta ? 1 : 0);
            for (const entry of entries) {
              if (entry.delta < 0n && (await verifiedCashBalance(t, journal.currency, entry.scope)) < amount)
                fail('Verified cash owner has insufficient attributed cash; reconcile funding before posting', 409);
              const lines = entry.delta > 0n ? [dr('CASH', amount), cr('TRANSFER_CLEARING', amount)] : [dr('TRANSFER_CLEARING', amount), cr('CASH', amount)];
              const correction = await post(t, req.user, `CASHOWNER:${entry.suffix}:${journal.id}`, 'CASH_OWNERSHIP_CLEARING', journal.currency, lines, p.reason, entry.scope);
              if (!entry.scope) await t.journalScopeAssignment.create({ data: {
                journalId: correction.id, classification: 'COMPANY', evidenceReference: str(p.evidenceReference), reason: str(p.reason, 500), requesterId: requester.id, approverId: req.user.id, approvalRequestId: request.id,
              } });
            }
          } else if ((await verifiedCashBalance(t, journal.currency, source)) < 0n) {
            fail('Cash owner has a negative attributed balance; reconcile funding before approval', 409);
          }
          operation = await t.journalCashOwnershipReview.create({ data: {
            journalId: journal.id, classification: p.classification, branchId: target?.branchId ?? null, agencyId: target?.agencyId ?? null,
            evidenceReference: str(p.evidenceReference), reason: str(p.reason, 500), requesterId: requester.id, approverId: req.user.id, approvalRequestId: request.id,
          } });
          await audit(t, req.user, 'CASH_OWNERSHIP_APPROVED', JSON.stringify({ journalId: journal.id, requestId: request.id, reviewId: operation.id, classification: p.classification, reason }));
        } else if (request.kind === 'LEDGER_ATTRIBUTION') {
          const p = request.payload;
          if (req.user.role !== 'MANAGER') fail('Independent manager approval required', 403);
          const journal = await t.journal.findUnique({ where: { id: p.journalId }, include: { scopeAssignment: true, lines: true } });
          if (!journal || journal.branchId || journal.scopeAssignment || journal.reference !== p.journalReference) fail('Journal is unavailable or already attributed', 409);
          await validateSalePostingPeriod(t, journal);
          const scope = await postingScope(t, p, requester);
          if ((p.classification === 'COMPANY' && scope) || (p.classification === 'BRANCH' && (!scope || scope.agencyId)) || (p.classification === 'AGENCY' && !scope?.agencyId) || !['COMPANY', 'BRANCH', 'AGENCY'].includes(p.classification)) fail('Attribution classification is invalid', 409);
          if (journal.lines.reduce((sum, line) => sum + line.debit - line.credit, 0n) !== 0n || journal.lines.reduce((sum, line) => sum + line.debit, 0n) !== request.amount) fail('Journal needs reconciliation', 409);
          operation = await t.journalScopeAssignment.create({ data: { journalId: journal.id, classification: p.classification, branchId: scope?.branchId ?? null, agencyId: scope?.agencyId ?? null, evidenceReference: str(p.evidenceReference), reason: str(p.reason, 500), requesterId: requester.id, approverId: req.user.id, approvalRequestId: request.id } });
          await audit(t, req.user, 'LEDGER_ATTRIBUTION_APPROVED', JSON.stringify({ journalId: journal.id, requestId: request.id, assignmentId: operation.id, classification: p.classification, reason }));
        } else if (request.kind === 'STOCK_ADJUSTMENT') {
          if (req.user.role !== 'MANAGER') fail('Manager approval required', 403);
          operation = await executeStockAdjustment(t, request, requester, req.user);
        } else if (request.kind === 'TRANSFER') {
          await validateSalePostingPeriod(t, request);
          operation = await executeTransfer(t, request.payload, requester);
        } else if (request.kind === 'ALLOCATION') {
          await validateSalePostingPeriod(t, request);
          operation = await approveAllocation(t, request.payload, requester);
        } else if (request.kind === 'FX') {
          await validateSalePostingPeriod(t, request);
          operation = await approveFx(t, request.payload, requester);
        } else if (request.kind === 'PURCHASE')
          operation = await executePurchase(t, request.payload, requester);
        else if (request.kind === 'SALE') {
          const sale = await t.sale.findFirst({
            where: {
              id: request.payload.saleId,
              ...recordScope('sales', requester),
            },
          });
          if (
            !sale ||
            sale.status !== 'AWAITING_APPROVAL' ||
            sale.actorId !== requester.id
          )
            fail('Sale cannot be approved', 409);
          await validateSalePostingPeriod(t, sale);
          const parties = await saleParties(t, requester, sale);
          await reserveSale(t, requester, sale, parties);
          operation = await t.sale.update({
            where: { id: sale.id },
            data: { status: 'PENDING' },
          });
        } else if (request.kind === 'FINANCE')
          operation = await createFinance(t, request.payload, requester);
        else if (request.kind === 'REVERSAL') {
          const targetType = request.payload?.targetType;
          if (targetType === 'FINANCE')
            operation = await reverseFinanceOperation(
              t,
              req.user,
              request.payload.targetId,
              request.payload.reason,
            );
          else if (targetType === 'PURCHASE')
            operation = await reversePurchase(
              t,
              req.user,
              request.payload.targetId,
              request.payload.reason,
              request.id,
            );
          else if (targetType === 'TRANSFER')
            operation = await reverseTransfer(
              t,
              req.user,
              request.payload.targetId,
              request.payload.reason,
            );
          else if (targetType === 'SALE') {
            if (req.user.role !== 'MANAGER' || request.payload?.blockedUntilProviderVerifierConfigured !== true) fail('Authorized independent verification required', 403);
            const sale = await t.sale.findFirst({ where: { id: request.payload.targetId, ...recordScope('sales', requester) }, include: { reversalVerification: true } });
            if (!sale || sale.status !== 'SUCCESS' || sale.providerReference !== request.payload.providerReference || sale.reversalVerification) fail('Successful sale or provider reference changed', 409);
            const digest = request.payload?.evidenceDigest;
            if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) fail('Provider evidence is invalid', 409);
            if (await t.saleReversalVerification.findUnique({ where: { saleId: sale.id } })) fail('Sale reversal verification already exists', 409);
            operation = await t.saleReversalVerification.create({ data: { saleId: sale.id, approvalRequestId: request.id, providerReference: request.payload.providerReference, evidenceReference: request.payload.evidenceReference, evidenceDigest: digest, reason: request.payload.reason, requesterId: requester.id, verifierId: req.user.id } });
            await audit(t, req.user, 'SALE_REVERSAL_VERIFICATION_RECORDED_EXECUTION_BLOCKED', JSON.stringify({ saleId: sale.id, requestId: request.id, evidenceReference: request.payload.evidenceReference, evidenceDigest: digest, providerReference: request.payload.providerReference }));
          }
          else if (targetType === 'STOCK_ADJUSTMENT') {
            if (req.user.role !== 'MANAGER') fail('Manager approval required', 403);
            operation = await reverseStockAdjustment(t, request, requester, req.user);
          }
          else fail('Unsupported reversal request', 409);
        } else fail('Unsupported request kind', 409);
      }
      if (request.kind === 'SALE' && decision !== 'approve') {
        const changed = await t.sale.updateMany({
          where: {
            id: request.payload.saleId,
            actorId: requester.id,
            status: 'AWAITING_APPROVAL',
          },
          data: { status: 'CANCELLED' },
        });
        if (changed.count !== 1) fail('Sale cannot be cancelled', 409);
      }
      const updated = await t.approvalRequest.update({
        where: { id: request.id },
        data: {
          status:
            decision === 'approve'
              ? 'APPROVED'
              : decision === 'cancel'
                ? 'CANCELLED'
                : 'REJECTED',
          approverId: decision === 'cancel' ? null : req.user.id,
          reason,
          decidedAt: new Date(),
        },
      });
      await t.approvalEvent.create({
        data: {
          requestId: request.id,
          actorId: req.user.id,
          action: updated.status,
          reason,
        },
      });
      await audit(
        t,
        req.user,
        `${request.kind === 'REVERSAL' ? 'REVERSAL' : request.kind === 'STOCK_ADJUSTMENT' ? 'STOCK_ADJUSTMENT' : 'FINANCE'}_${updated.status}`,
        request.reference,
      );
      return { request: updated, operation };
    });
    res.json(result);
  });
  r.get('/commission-policy', async (req, res) => {
    if (!canReadModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'], 'commissions'))
      fail('Forbidden', 403);
    res.json(
      (await db.commissionPolicy.findUnique({ where: { id: 'SALES' } })) ?? {
        id: 'SALES',
        enabled: false,
        basis: null,
        rounding: null,
      },
    );
  });
  r.put('/commission-policy', async (req, res) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    const enabled = req.body?.enabled;
    if (typeof enabled !== 'boolean') fail('Invalid commission status');
    const basis = req.body?.basis;
    const rounding = req.body?.rounding;
    if (
      !['SALE_PRICE', 'GROSS_MARGIN'].includes(basis) ||
      !['FLOOR', 'HALF_UP'].includes(rounding)
    )
      fail('Choose commission basis and rounding');
    const reason = str(req.body?.reason, 500);
    const policy = await tx(async (t) => {
      const actor = await byId(t, 'user', req.user.id);
      if (
        typeof req.body?.password !== 'string' ||
        !verify(req.body.password, actor.passwordHash)
      )
        fail('Invalid credentials', 401);
      if (
        enabled &&
        !(await t.commissionContract.count({ where: { status: 'APPROVED' } }))
      )
        fail(
          'Approve a commission contract before enabling automatic calculation',
          409,
        );
      const saved = await t.commissionPolicy.upsert({
        where: { id: 'SALES' },
        create: {
          id: 'SALES',
          enabled,
          basis,
          rounding,
          reason,
          updatedById: actor.id,
        },
        update: { enabled, basis, rounding, reason, updatedById: actor.id },
      });
      await audit(
        t,
        actor,
        'COMMISSION_POLICY_CHANGED',
        JSON.stringify({ enabled, basis, rounding, reason }),
      );
      return saved;
    });
    res.json(policy);
  });
  r.get('/commission-contracts', async (req, res) => {
    if (!canReadModule(req.user, ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR'], 'commissions'))
      fail('Forbidden', 403);
    const rows = await db.commissionContract.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const targetModels = {
      NETWORK: 'network',
      AGENCY: 'agency',
      EMPLOYEE: 'employee',
    };
    const labels = {};
    for (const [type, model] of Object.entries(targetModels)) {
      const targets = await db[model].findMany({
        where: {
          id: {
            in: rows
              .filter((row) => row.targetType === type)
              .map((row) => row.targetId),
          },
        },
        select: { id: true, name: true },
      });
      for (const target of targets) labels[target.id] = target.name;
    }
    res.json({
      rows: rows.map((row) => ({
        ...row,
        targetName: labels[row.targetId] ?? row.targetId,
      })),
    });
  });
  r.post('/commission-contracts', async (req, res) => {
    if (req.user.role !== 'ADMIN') fail('Forbidden', 403);
    const targetType = str(req.body?.targetType);
    const targetId = str(req.body?.targetId);
    const rateBps = Number(req.body?.rateBps);
    const reason = str(req.body?.reason, 500);
    if (
      !Object.hasOwn({ NETWORK: 1, AGENCY: 1, EMPLOYEE: 1 }, targetType) ||
      !Number.isInteger(rateBps) ||
      rateBps < 0 ||
      rateBps > 10000
    )
      fail('Invalid commission contract');
    const model = {
      NETWORK: 'network',
      AGENCY: 'agency',
      EMPLOYEE: 'employee',
    }[targetType];
    const row = await tx(async (t) => {
      await activeRecord(t, model, targetId);
      const contract = await t.commissionContract.create({
        data: { targetType, targetId, rateBps, createdById: req.user.id },
      });
      await audit(
        t,
        req.user,
        'COMMISSION_CONTRACT_DRAFT',
        JSON.stringify({ id: contract.id, reason }),
      );
      return contract;
    });
    res.status(201).json(row);
  });
  r.post('/commission-contracts/:id/approve', async (req, res) => {
    if (!['ADMIN', 'MANAGER'].includes(req.user.role)) fail('Forbidden', 403);
    const reason = str(req.body?.reason, 500);
    const row = await tx(async (t) => {
      const contract = await byId(t, 'commissionContract', req.params.id);
      if (contract.status !== 'DRAFT') fail('Contract already decided', 409);
      if (contract.createdById === req.user.id)
        fail('Creator cannot approve their own rate', 403);
      if (
        await t.commissionContract.count({
          where: {
            targetType: contract.targetType,
            targetId: contract.targetId,
            status: 'APPROVED',
          },
        })
      )
        fail('Deactivate the current approved rate first', 409);
      const updated = await t.commissionContract.update({
        where: { id: contract.id },
        data: {
          status: 'APPROVED',
          approvedById: req.user.id,
          approvedAt: new Date(),
        },
      });
      await audit(
        t,
        req.user,
        'COMMISSION_CONTRACT_APPROVED',
        JSON.stringify({ id: contract.id, reason }),
      );
      return updated;
    });
    res.json(row);
  });
  r.post('/commission-contracts/:id/deactivate', async (req, res) => {
    if (!['ADMIN', 'MANAGER'].includes(req.user.role)) fail('Forbidden', 403);
    const reason = str(req.body?.reason, 500);
    const row = await tx(async (t) => {
      const contract = await byId(t, 'commissionContract', req.params.id);
      if (contract.status !== 'APPROVED')
        fail('Only approved contracts can be deactivated', 409);
      const updated = await t.commissionContract.update({
        where: { id: contract.id },
        data: { status: 'INACTIVE' },
      });
      await audit(
        t,
        req.user,
        'COMMISSION_CONTRACT_INACTIVE',
        JSON.stringify({ id: contract.id, reason }),
      );
      return updated;
    });
    res.json(row);
  });
  r.get('/commission-accruals', async (req, res) => {
    const where =
      req.user.role === 'AGENCY'
        ? { targetType: 'AGENCY', targetId: req.user.agencyId }
        : {};
    if (
      !['ADMIN', 'MANAGER', 'ACCOUNTANT', 'AUDITOR', 'AGENCY'].includes(
        req.user.role,
      )
    )
      fail('Forbidden', 403);
    const rows = await db.commissionAccrual.findMany({
      where,
      include: { sale: { select: { reference: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({
      rows: rows.map((row) => ({
        ...row,
        saleReference: row.sale.reference,
        sale: undefined,
      })),
      total: await db.commissionAccrual.count({ where }),
    });
  });
  r.post('/finance', async (req, res) => {
    const b = req.body;
    const specificId = approvalPolicyId(b.kind, b.currency);
    const policy =
      (await db.approvalPolicy.findUnique({ where: { id: specificId } })) ??
      (await db.approvalPolicy.findUnique({ where: { id: 'FINANCE' } }));
    const amount = money(b.amount);
    if (
      policy?.enabled &&
      (policy.threshold === null || amount >= policy.threshold)
    ) {
      const reference = ref(b.reference);
      const kind = str(b.kind);
      const currency = str(b.currency);
      const note = str(b.note, 500);
      const partyId = b.partyId ? str(b.partyId) : '';
      if (!['AFN', 'USD'].includes(currency)) fail('Invalid currency');
      const pending = await tx(async (t) => {
        const scope = await postingScope(t, b, req.user);
        if (await t.financeOperation.findUnique({ where: { reference } }))
          fail('Duplicate reference', 409);
        const request = await t.approvalRequest.create({
          data: {
            kind: 'FINANCE',
            reference,
            amount,
            currency,
            approverRoles: policy.approverRoles,
            payload: {
              kind,
              currency,
              amount: b.amount,
              reference,
              note,
              partyId,
              branchId: scope?.branchId ?? null,
              agencyId: scope?.agencyId ?? null,
            },
            requesterId: req.user.id,
          },
        });
        await t.approvalEvent.create({
          data: {
            requestId: request.id,
            actorId: req.user.id,
            action: 'REQUESTED',
            reason: '',
          },
        });
        await audit(t, req.user, 'FINANCE_APPROVAL_REQUESTED', reference);
        return request;
      });
      res.status(202).json(pending);
      return;
    }
    const row = await tx((t) => createFinance(t, b, req.user));
    res.status(201).json(row);
  });
  r.get('/journals', async (req, res) => {
    const { where, page, pageSize, orderBy, skip, take } = buildListQuery(
      'journals',
      { ...req.query, branchId: undefined },
    );
    const scope = await accountingScope(db, req.user, req.query);
    const scopedWhere = { AND: [where, scope] };
    const rows = await db.journal.findMany({
      where: scopedWhere,
      orderBy,
      skip,
      take,
      include: { lines: true },
    });
    res.json({
      rows: rows.map((j) => ({
        ...j,
        entries: j.lines
          .map((l) => `${l.account}: D ${l.debit} / C ${l.credit}`)
          .join(' | '),
      })),
      total: await db.journal.count({ where: scopedWhere }),
      ...(scope.OR ? { incomplete: true, limitation: 'Legacy and company-wide journal entries without verified organizational attribution are excluded; this list is not a complete branch ledger.' } : {}),
      page,
      pageSize,
    });
  });
  r.get('/balances', async (req, res) => {
    const result = await db.$transaction(async (t) => {
    const scope = await accountingScope(t, req.user, req.query);
    const branchId = req.user.role === 'BRANCH_MANAGER' ? req.user.branchId : req.query.branchId;
    if (branchId) { await ensureLedger(t); await assertBranchLedgerComplete(t, branchId); }
    const rows = [];
    for (const currency of ['AFN', 'USD'])
      for (const account of accounts) {
        const x = await t.journalLine.aggregate({
          where: { account, journal: { currency, ...scope } },
          _sum: { debit: true, credit: true },
        });
        rows.push({
          id: currency + account,
          currency,
          account,
          debit: x._sum.debit ?? 0n,
          credit: x._sum.credit ?? 0n,
          balance: (x._sum.debit ?? 0n) - (x._sum.credit ?? 0n),
        });
      }
    const { page, pageSize, skip, take } = listPage(req.query);
    const filtered = rows.filter(
      (row) =>
        (!req.query.filter || row.currency === req.query.filter) &&
        (!req.query.q ||
          row.account
            .toLowerCase()
            .includes(String(req.query.q).toLowerCase())),
    );
    return {
      rows: filtered.slice(skip, skip + take),
      total: filtered.length,
      page,
      pageSize,
    };
    }, { isolationLevel: 'RepeatableRead' });
    res.json(result);
  });
  r.get('/reports', async (req, res) => {
    const result = await db.$transaction(async (t) => {
    const scope = await accountingScope(t, req.user, req.query);
    const branchId = req.user.role === 'BRANCH_MANAGER' ? req.user.branchId : req.query.branchId;
    if (branchId) { await ensureLedger(t); await assertBranchLedgerComplete(t, branchId); }
    const { where } = buildListQuery('journals', {
      from: req.query.from,
      to: req.query.to,
    });
    const { page, pageSize, skip, take } = listPage(req.query);
    const rows = [];
    for (const currency of ['AFN', 'USD']) {
      const sums = {};
      for (const account of [
        'REVENUE',
        'COGS',
        'EXPENSE',
        'COMMISSION',
        'SALARY',
        'INVENTORY_LOSS',
        'INVENTORY_ADJUSTMENT',
      ]) {
        const x = await t.journalLine.aggregate({
          where: { account, journal: { currency, ...where, ...scope } },
          _sum: { debit: true, credit: true },
        });
        sums[account] = (x._sum.debit ?? 0n) - (x._sum.credit ?? 0n);
      }
      rows.push({
        id: currency,
        currency,
        revenue: -sums.REVENUE,
        cost: sums.COGS,
        expenses: sums.EXPENSE,
        commission: sums.COMMISSION,
        salary: sums.SALARY,
        inventoryLoss: sums.INVENTORY_LOSS,
        inventoryAdjustment: -sums.INVENTORY_ADJUSTMENT,
        profit: -Object.values(sums).reduce((a, b) => a + b, 0n),
      });
    }
    const filtered = rows.filter(
      (row) =>
        (!req.query.filter || row.currency === req.query.filter) &&
        (!req.query.q ||
          row.currency
            .toLowerCase()
            .includes(String(req.query.q).toLowerCase())),
    );
    return {
      rows: filtered.slice(skip, skip + take),
      total: filtered.length,
      page,
      pageSize,
    };
    }, { isolationLevel: 'RepeatableRead' });
    res.json(result);
  });
  r.get('/reconciliation', async (_req, res) => {
    const rows = await db.$queryRaw`
      WITH movement_totals AS (
        SELECT "stockId",
          SUM(CASE WHEN kind = 'SALE' THEN 0 ELSE amount END) AS available,
          SUM(CASE WHEN kind IN ('RESERVE', 'RELEASE') THEN -amount
                   WHEN kind = 'SALE' THEN amount ELSE 0 END) AS reserved
        FROM "Movement" GROUP BY "stockId"
      )
      SELECT s.id, s.code, s.available, s.reserved,
        COALESCE(m.available, 0)::text AS "expectedAvailable",
        COALESCE(m.reserved, 0)::text AS "expectedReserved"
      FROM "Stock" s LEFT JOIN movement_totals m ON m."stockId" = s.id
      WHERE s.available <> COALESCE(m.available, 0) OR s.reserved <> COALESCE(m.reserved, 0)
      ORDER BY s.code
    `;
    const [inventory, ledger] = await Promise.all([
      db.stock.aggregate({ _sum: { value: true } }),
      balance(db, 'INVENTORY', 'AFN'),
    ]);
    res.json({
      rows,
      total: rows.length,
      page: 1,
      inventoryValue: inventory._sum.value ?? 0n,
      ledgerValue: ledger,
    });
  });
  r.get('/services', async (req, res) => {
    await db.$queryRaw`SELECT 1`;
    res.json({ postgres: true });
  });
  return r;
}
