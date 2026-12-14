import { URL } from 'node:url';
import { createHash } from 'node:crypto';
import path from 'node:path';

export const sha256 = data => createHash('sha256').update(data).digest('hex');
export class ReleaseError extends Error {}
export function requireCheck(ok, message) {
  if (!ok) throw new ReleaseError(message);
}
export function parseDb(raw, label = 'Database URL') {
  let u;
  try { u = new URL(raw); } catch { throw new ReleaseError(`${label}: invalid URL`); }
  requireCheck(['postgres:', 'postgresql:'].includes(u.protocol) && !u.hash &&
    /^[a-z0-9.-]+$/i.test(u.hostname), `${label}: unsupported host or protocol`);
  const database = decodeURIComponent(u.pathname.slice(1));
  const user = decodeURIComponent(u.username);
  const password = decodeURIComponent(u.password);
  const port = Number(u.port || 5432);
  const loopback = ['localhost','127.0.0.1'].includes(u.hostname);
  requireCheck(/^[a-zA-Z0-9_-]+$/.test(database) && /^[a-zA-Z0-9_.-]+$/.test(user) &&
    password && password !== 'REPLACE' && database !== 'DB_NAME' && !password.includes(String.fromCharCode(0)) && !/[\r\n]/.test(password) && port >= 1 && port <= 65535 &&
    !['postgres','template0','template1'].includes(database),
    `${label}: explicit application database, role and password required`);
  const keys = [...u.searchParams.keys()];
  requireCheck(keys.every(k => k === 'sslmode') && keys.length <= 1,
    `${label}: only sslmode is allowed; remove connection overrides`);
  const sslmode = u.searchParams.get('sslmode') || (loopback ? 'disable' : '');
  requireCheck(loopback ? ['disable','verify-full'].includes(sslmode) : sslmode === 'verify-full',
    `${label}: remote connections require sslmode=verify-full`);
  return { url:u.toString(), host:u.hostname, port, database, user, password, sslmode,
    target:`${u.hostname}:${port}/${database}` };
}
export function sameDb(a,b) {
  return a.target === b.target;
}
export function checkRoles(runtime,migration,backup) {
  const host = runtime.host.endsWith('.neon.tech') ?
    runtime.host.replace(/-pooler(?=\.)/, '') : runtime.host;
  requireCheck(host === migration.host && runtime.port === migration.port &&
    runtime.database === migration.database && sameDb(migration,backup) &&
    !/-pooler(?=\.)/.test(migration.host) && !/-pooler(?=\.)/.test(backup.host),
    'Runtime, direct migration and backup URLs must target the same database');
  requireCheck(new Set([runtime.user,migration.user,backup.user]).size === 3,
    'Three distinct database roles are required');
}
export function checkClone(source,clone) {
  requireCheck(/^m2u_release_clone_[a-z0-9_]+$/.test(clone.database) &&
    !sameDb(source,clone) && source.database !== clone.database &&
    !/-pooler(?=\.)/.test(clone.host),
    'Restore target must be a separate, direct m2u_release_clone_* database');
}
export function outside(root, candidate) {
  const rel=path.relative(root,candidate);
  return rel !== '' && (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));
}
export function httpsOrigin(value) {
  let u;
  try { u=new URL(value); } catch { throw new ReleaseError('Invalid HTTPS origin'); }
  requireCheck(u.protocol==='https:' && u.origin===value && !u.username && !u.password,
    'Use an exact HTTPS origin without path, query or trailing slash');
  return u.origin;
}
