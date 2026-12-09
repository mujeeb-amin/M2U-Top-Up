import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import console from 'node:console';
import dotenv from 'dotenv';
import pg from 'pg';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: join(root, '.env') });
const id = randomUUID().slice(0, 8);
const name = `m2u_upgrade_qa_${id}`;
const scratch = resolve(root, `tmp-migration-upgrade-${id}`);
assert.ok(scratch.startsWith(root + sep));
const sourceUrl = new URL(process.env.DATABASE_URL);
const maintenanceUrl = new URL(sourceUrl); maintenanceUrl.pathname = '/postgres';
const isolatedUrl = new URL(sourceUrl); isolatedUrl.pathname = `/${name}`;
const env = { ...process.env, DATABASE_URL: isolatedUrl.toString() };
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, env, encoding: 'utf8' });
  if (result.status !== 0) throw Error(`${command} failed: ${result.stderr || result.stdout}`);
};
const control = new pg.Client({ connectionString: maintenanceUrl.toString() });
let client;
try {
  await control.connect();
  await control.query(`CREATE DATABASE "${name}"`);
  await control.end();
  const base = join(root, 'backend/prisma');
  const target = join(scratch, 'prisma');
  const migrationDirectories = readdirSync(join(base, 'migrations'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const expectedBeforeCount = migrationDirectories.length - 1;
  mkdirSync(join(target, 'migrations'), { recursive: true });
  cpSync(join(base, 'schema.prisma'), join(target, 'schema.prisma'));
  for (const entry of migrationDirectories) {
    if (entry !== '20261204040000_sale_reversal_verification') cpSync(join(base, 'migrations', entry), join(target, 'migrations', entry), { recursive: true });
  }
  writeFileSync(join(scratch, 'prisma.config.ts'), "import { defineConfig } from 'prisma/config'; export default defineConfig({ schema: 'prisma/schema.prisma', migrations: { path: 'prisma/migrations' }, datasource: { url: process.env.DATABASE_URL ?? '' } });\n");
  const prismaCli = join(root, 'node_modules/prisma/build/index.js');
  run(process.execPath, [prismaCli, 'migrate', 'deploy', '--config', join(scratch, 'prisma.config.ts')]);
  client = new pg.Client({ connectionString: isolatedUrl.toString() });
  await client.connect();
  assert.equal((await client.query('SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL')).rows[0].n, expectedBeforeCount);
  const branch = randomUUID(), user = randomUUID(), journal = randomUUID();
  await client.query('INSERT INTO "Branch" (id,name,code,"updatedAt") VALUES ($1,$2,$3,NOW())', [branch, 'Upgrade QA branch', `B-${id}`]);
  await client.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"updatedAt") VALUES ($1,$2,$3,$4,$5,NOW())', [user, 'Upgrade QA user', `${id}@upgrade.test`, 'synthetic-no-login', 'ADMIN']);
  await client.query('INSERT INTO "Journal" (id,reference,kind,currency,"actorId","branchId") VALUES ($1,$2,$3,$4,$5,$6)', [journal, `UPGRADE-${id}`, 'CAPITAL', 'AFN', user, branch]);
  await client.query('INSERT INTO "JournalLine" (id,"journalId",account,debit,credit) VALUES ($1,$2,$3,123,0),($4,$2,$5,0,123)', [randomUUID(), journal, 'CASH', randomUUID(), 'CAPITAL']);
  const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations' ORDER BY tablename")).rows.map((row) => row.tablename);
  const digest = async (name) => {
    const escaped = `"${name.replaceAll('"', '""')}"`;
    const rows = (await client.query(`SELECT * FROM public.${escaped}`)).rows;
    return { count: rows.length, sha256: createHash('sha256').update(rows.map((row) => JSON.stringify(row)).sort().join('\n')).digest('hex') };
  };
  const before = new Map();
  for (const table of tables) before.set(table, await digest(table));
  run(process.execPath, [prismaCli, 'migrate', 'deploy', '--config', join(root, 'backend/prisma7.config.ts')]);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL')).rows[0].n, migrationDirectories.length);
  for (const table of tables) assert.deepEqual(await digest(table), before.get(table), `Existing table ${table} changed during upgrade`);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM "JournalCashOwnershipReview"')).rows[0].n, 0);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM "SaleReversalVerification"')).rows[0].n, 0);
  console.log(`Migration upgrade QA passed on ${name}: ${expectedBeforeCount} → ${migrationDirectories.length} migrations, ${tables.length} existing table counts and content hashes preserved.`);
} finally {
  if (client) await client.end().catch(() => {});
  if (control._connected) await control.end().catch(() => {});
  const drop = new pg.Client({ connectionString: maintenanceUrl.toString() });
  try { await drop.connect(); await drop.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`); } finally { await drop.end().catch(() => {}); }
  assert.ok(scratch.startsWith(root + sep));
  rmSync(scratch, { recursive: true, force: true });
}
import { URL } from 'node:url';
