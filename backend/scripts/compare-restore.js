import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import pg from 'pg';

const sourceUrl = process.env.DATABASE_URL;
const restoredName = process.env.QA_DB_NAME;
if (!sourceUrl || !/^m2u_qa_verify_\d{8}_\d{6}$/.test(restoredName ?? '')) {
  throw Error('Source URL and isolated verification database name required');
}
const restoredUrl = new URL(sourceUrl);
restoredUrl.pathname = `/${restoredName}`;
const source = new pg.Client({ connectionString: sourceUrl });
const restored = new pg.Client({ connectionString: restoredUrl.toString() });

const digest = rows => createHash('sha256')
  .update(rows.map(row => JSON.stringify(row)).sort().join('\n'))
  .digest('hex');

try {
  await source.connect();
  await restored.connect();
  const { rows: tables } = await source.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename");
  for (const { tablename } of tables) {
    const quoted = `"${tablename.replaceAll('"', '""')}"`;
    const [original, copy] = await Promise.all([
      source.query(`SELECT * FROM public.${quoted}`),
      restored.query(`SELECT * FROM public.${quoted}`),
    ]);
    assert.equal(copy.rows.length, original.rows.length, `${tablename} row count`);
    assert.equal(digest(copy.rows), digest(original.rows), `${tablename} content`);
  }
  console.log(`Restored row counts and content hashes match across ${tables.length} tables.`);
} finally {
  await Promise.allSettled([source.end(), restored.end()]);
}
