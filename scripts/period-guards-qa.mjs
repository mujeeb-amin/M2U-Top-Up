/* global URL, process, console */
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import pg from 'pg';
dotenv.config();
const name = `m2u_qa_codex_${randomUUID().slice(0, 8)}`;
const base = new URL(process.env.DATABASE_URL);
const maintenance = new URL(base);
maintenance.pathname = '/postgres';
const admin = new pg.Client({ connectionString: maintenance.toString() });
await admin.connect();
await admin.query(`CREATE DATABASE "${name}"`);
await admin.end();
base.pathname = `/${name}`;
const run = spawnSync(
  'cmd.exe',
  [
    '/d',
    '/s',
    '/c',
    'npm.cmd exec --workspace backend -- prisma migrate deploy --config prisma7.config.ts',
  ],
  { env: { ...process.env, DATABASE_URL: base.toString() }, stdio: 'inherit' },
);
if (run.status !== 0) throw Error('Migration failed');
const client = new pg.Client({ connectionString: base.toString() });
await client.connect();
try {
  await client.query(
    `INSERT INTO "Journal" (id,reference,kind,currency,"actorId","createdAt") VALUES ('j','test','CAPITAL','AFN','test','2020-01-10')`,
  );
  await client.query(
    `INSERT INTO "JournalLine" (id,"journalId",account,debit,credit) VALUES ('d','j','CASH',100,0), ('c','j','CAPITAL',0,100)`,
  );
  await client.query(
    `INSERT INTO "FinanceOperation" (id,reference,kind,currency,amount,note,"actorId","createdAt") VALUES ('f','op','CAPITAL','AFN',100,'test','test','2021-01-01')`,
  );
  await client.query(
    `INSERT INTO "AccountingPeriod" (id,"startsAt","endsAt","closedById",reason,snapshot) VALUES ('p','2020-01-01','2020-02-01','admin','test','{}')`,
  );
  await assert.rejects(
    client.query(
      `INSERT INTO "JournalLine" (id,"journalId",account,debit,credit) VALUES ('late','j','CASH',1,0)`,
    ),
    /Accounting period is closed/,
  );
  await assert.rejects(
    client.query(
      `UPDATE "FinanceOperation" SET "createdAt"='2020-01-11' WHERE id='f'`,
    ),
    /Accounting period is closed/,
  );
  await assert.rejects(
    client.query(
      `INSERT INTO "Journal" (id,reference,kind,currency,"actorId","createdAt") VALUES ('back','back','CAPITAL','AFN','test','2020-01-11')`,
    ),
    /Accounting period is closed/,
  );
  await client.query(
    `UPDATE "FinanceOperation" SET note='allowed open period' WHERE id='f'`,
  );
  console.log(`PASS closed period guards ${name}`);
} finally {
  await client.end();
}
