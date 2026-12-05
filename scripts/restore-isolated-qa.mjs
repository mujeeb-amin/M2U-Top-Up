import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { URL } from 'node:url';
import process from 'node:process';
import console from 'node:console';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const sourceName = process.env.QA_DB_NAME;
if (!/^m2u_(?:qa_codex|scope_qa)_[a-f0-9]{8}$/.test(sourceName ?? ''))
  throw Error('QA_DB_NAME must identify a disposable comprehensive or scope QA database');
const sourceUrl = new URL(process.env.DATABASE_URL);
const source = new URL(sourceUrl);
source.pathname = `/${sourceName}`;
const restoredName = `m2u_qa_restore_${randomUUID().slice(0, 8)}`;
const restored = new URL(sourceUrl);
restored.pathname = `/${restoredName}`;
const maintenance = new URL(sourceUrl);
maintenance.pathname = '/postgres';
const bin = 'C:/Program Files/PostgreSQL/18/bin';
const dump = `${bin}/pg_dump.exe`;
const restore = `${bin}/pg_restore.exe`;
if (!existsSync(dump) || !existsSync(restore))
  throw Error('PostgreSQL 18 dump/restore tools unavailable');
const archive = join(tmpdir(), `afghan-power-qa-${randomUUID()}.dump`);
const commandEnv = {
  ...process.env,
  PGPASSWORD: decodeURIComponent(sourceUrl.password),
};
const connectionArgs = (name) => [
  '-h',
  sourceUrl.hostname,
  '-p',
  sourceUrl.port || '5432',
  '-U',
  decodeURIComponent(sourceUrl.username),
  '-d',
  name,
];
function run(executable, args) {
  const result = spawnSync(executable, args, {
    env: commandEnv,
    encoding: 'utf8',
  });
  if (result.status !== 0)
    throw Error(`${executable} failed: ${result.stderr?.slice(0, 1000)}`);
}
const control = new pg.Client({ connectionString: maintenance.toString() });
await control.connect();
try {
  const check = await control.query(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    [sourceName],
  );
  if (!check.rowCount) throw Error('Isolated source database not found');
  await control.query(`CREATE DATABASE "${restoredName}"`);
} finally {
  await control.end();
}
try {
  run(dump, [...connectionArgs(sourceName), '-Fc', '-f', archive]);
  run(restore, [
    ...connectionArgs(restoredName),
    '--no-owner',
    '--no-acl',
    archive,
  ]);
  const original = new pg.Client({ connectionString: source.toString() });
  const copy = new pg.Client({ connectionString: restored.toString() });
  await Promise.all([original.connect(), copy.connect()]);
  try {
    const tables = (
      await original.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
      )
    ).rows;
    for (const { tablename } of tables) {
      const name = `"${tablename.replaceAll('"', '""')}"`;
      const [a, b] = await Promise.all([
        original.query(`SELECT * FROM public.${name}`),
        copy.query(`SELECT * FROM public.${name}`),
      ]);
      const digest = (rows) =>
        createHash('sha256')
          .update(
            rows
              .map((row) => JSON.stringify(row))
              .sort()
              .join('\n'),
          )
          .digest('hex');
      assert.equal(b.rows.length, a.rows.length, `${tablename} row count`);
      assert.equal(digest(b.rows), digest(a.rows), `${tablename} content`);
    }
    const triggers =
      'SELECT tgname, pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE NOT tgisinternal ORDER BY tgname';
    assert.deepEqual(
      (await copy.query(triggers)).rows,
      (await original.query(triggers)).rows,
    );
    console.log(
      `Current-schema restore passed: ${tables.length} tables and trigger definitions. Source ${sourceName}; copy ${restoredName}.`,
    );
  } finally {
    await Promise.allSettled([original.end(), copy.end()]);
  }
} finally {
  if (existsSync(archive)) unlinkSync(archive);
}
