import { URL } from 'node:url';

// QA credentials must never leave the isolated loopback origin, including via redirects.
export function qaFetch(input, options = {}) {
  const url = new URL(input);
  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
      !url.port || url.username || url.password)
    throw Error('QA HTTP requests require an explicit loopback origin and port.');
  return globalThis.fetch(url, { ...options, redirect: 'error' });
}

export function assertQaDatabaseEnvironment(env) {
  for (const key of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED']) {
    if (!env[key]) continue;
    const url = new URL(env[key]);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
        url.search || url.hash)
      throw Error(`${key} must point to local PostgreSQL without connection overrides.`);
  }
  if (!env.DATABASE_URL) throw Error('QA requires DATABASE_URL.');
}
