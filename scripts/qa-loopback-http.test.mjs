import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { qaFetch, assertQaDatabaseEnvironment } from './qa-loopback-http.mjs';

test('QA HTTP requests stay on explicit loopback and reject redirects', async () => {
  for (const address of ['https://example.test', 'http://example.test:4010',
    'http://127.0.0.1', 'http://user:pass@127.0.0.1:4010'])
    assert.throws(() => qaFetch(address), /explicit loopback/);
  const server = createServer((_req, res) => {
    res.writeHead(302, { Location: 'https://example.test/receive' });
    res.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = `http://127.0.0.1:${server.address().port}/`;
    await assert.rejects(qaFetch(address, { redirect: 'follow' }), error =>
      error.cause?.message === 'unexpected redirect');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('QA database source rejects remote and connection overrides', () => {
  assert.doesNotThrow(() => assertQaDatabaseEnvironment({
    DATABASE_URL: 'postgresql://qa@127.0.0.1:55439/postgres'
  }));
  for (const address of ['postgresql://qa@example.test:55439/postgres',
    'postgresql://qa@127.0.0.1:55439/postgres?host=example.test'])
    assert.throws(() => assertQaDatabaseEnvironment({ DATABASE_URL: address }), /local PostgreSQL/);
});
