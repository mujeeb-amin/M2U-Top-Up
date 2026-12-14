import { URL } from 'node:url';
import { randomBytes } from 'node:crypto';
export function maintenanceTarget(env) {
  if (env.QA_CONFIRM_DISPOSABLE !== 'YES') throw Error('Set QA_CONFIRM_DISPOSABLE=YES only for a separate disposable PostgreSQL cluster.');
  if (!env.QA_MAINTENANCE_URL) throw Error('Explicit QA_MAINTENANCE_URL required.');
  const url = new URL(env.QA_MAINTENANCE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.pathname !== '/postgres' || !url.username || !url.port ||
      url.port === '5432' || url.search || url.hash)
    throw Error('QA requires explicit loopback /postgres on a separate non-5432 port; no URL options.');
  for (const key of ['QA_DATABASE_NAME','QA_DB_NAME']) if (env[key]) throw Error('Database name overrides forbidden.');
  for (const key of ['DATABASE_URL','DATABASE_URL_UNPOOLED','BACKUP_DATABASE_URL']) {
    if (!env[key]) continue;
    const existing = new URL(env[key]);
    if (!['localhost','127.0.0.1','[::1]'].includes(existing.hostname))
      throw Error(`${key}: remote target present; clear it before isolated QA.`);
    if (Number(existing.port || 5432) === Number(url.port))
      throw Error(`${key}: QA cluster must not share the configured application port.`);
  }
  return url;
}
export function identifier(name) {
  if (!/^m2u_rqa_[a-f0-9]{12}(?:_[mrb])?$/.test(name)) throw Error('Unsafe generated QA identifier.');
  return `"${name}"`;
}
export const freshName = () => `m2u_rqa_${randomBytes(6).toString('hex')}`;
export function target(url, name, role, password) {
  identifier(name);
  const result = new URL(url);
  result.pathname = `/${name}`;
  if (role) { identifier(role); result.username = role; result.password = password; }
  return result.toString();
}
