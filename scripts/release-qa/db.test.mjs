import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanupIsolated, runWithCleanup } from './db.mjs';

test('successful work returns its result and cleans up', async () => {
  const calls = [];
  assert.equal(await runWithCleanup(async () => { calls.push('work'); return 42; }, async () => { calls.push('cleanup'); }), 42);
  assert.deepEqual(calls, ['work', 'cleanup']);
});

test('test failure remains the original error after successful cleanup', async () => {
  const failure = Error('test failed');
  let cleaned = false;
  await assert.rejects(runWithCleanup(() => { throw failure; }, () => { cleaned = true; }), error => error === failure);
  assert.equal(cleaned, true);
});

test('cleanup failure is reported', async () => {
  const failure = Error('cleanup failed');
  await assert.rejects(runWithCleanup(() => 1, () => { throw failure; }), error => error === failure);
});

test('simultaneous failures retain both original errors', async () => {
  const work = Error('test failed');
  const cleanup = Error('cleanup failed');
  await assert.rejects(runWithCleanup(() => { throw work; }, () => { throw cleanup; }), error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [work, cleanup]);
    return true;
  });
});

test('disposable database cleanup checks connections before drop and closes control', async () => {
  const name = 'm2u_rqa_123456789abc';
  const calls = [];
  const control = {
    query: async (sql, args) => { calls.push([sql, args]); return { rows: [{ n: 0 }] }; },
    end: async () => { calls.push(['end']); },
  };
  await cleanupIsolated(control, name, true, [`${name}_m`]);
  assert.match(calls[0][0], /pg_stat_activity/);
  assert.deepEqual(calls[0][1], [name]);
  assert.equal(calls[1][0], `DROP DATABASE "${name}"`);
  assert.equal(calls[2][0], `DROP ROLE "${name}_m"`);
  assert.deepEqual(calls[3], ['end']);
});

test('active connections prevent force-drop and still close control', async () => {
  const calls = [];
  const control = {
    query: async sql => { calls.push(sql); return { rows: [{ n: 1 }] }; },
    end: async () => { calls.push('end'); },
  };
  await assert.rejects(cleanupIsolated(control, 'm2u_rqa_123456789abc', true, []), /refusing force-drop/);
  assert.equal(calls.length, 2);
  assert.equal(calls[1], 'end');
});
