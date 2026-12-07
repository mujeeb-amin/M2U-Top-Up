import dotenv from 'dotenv';
import { resolve } from 'node:path';

const loaded = dotenv.config({ path: resolve('.env.demo'), override: true });
if (loaded.error) throw new Error('Create .env.demo first.');
const tester = process.env.DEMO_ALLOWED_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!tester || !password) throw new Error('Set the tester email and admin password in .env.demo.');

async function verify() {
  const port = process.env.DEMO_PORT ?? '5174';
  const base = `http://127.0.0.1:${port}/api/v1`;
  const health = await fetch(`${base}/health`);
  if (!health.ok || (await health.json()).status !== 'ok') throw new Error('Proxied API health check failed.');
  const unauthenticated = await fetch(`${base}/me`);
  if (unauthenticated.status !== 401 || !unauthenticated.headers.get('cache-control')?.includes('no-store'))
    throw new Error('Unauthenticated API access or cache protection check failed.');
  const login = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: tester, password }),
  });
  if (!login.ok) throw new Error(`Tester login failed with HTTP ${login.status}.`);
  const session = await login.json();
  try {
    const meResponse = await fetch(`${base}/me`, { headers: { authorization: `Bearer ${session.token}` } });
    if (!meResponse.ok || (await meResponse.json()).email !== tester || !meResponse.headers.get('cache-control')?.includes('no-store'))
      throw new Error('Authenticated API request failed.');

    const denied = await fetch(`${base}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'other-demo-user@example.invalid', password }),
    });
    if (denied.status !== 401) throw new Error('Non-allowlisted login was not denied.');
    const registration = await fetch(`${base}/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (registration.status !== 403) throw new Error('Public registration was not disabled.');
  } finally {
    await fetch(`${base}/logout`, { method: 'POST', headers: { authorization: `Bearer ${session.token}` } });
  }
}

verify().then(
  () => console.log('PASS: Vite proxy health, allowlisted login, authenticated API, rejected unauthenticated/other-email access, disabled registration, no-store API headers.'),
  (error) => { console.error(error.message); process.exitCode = 1; },
);
