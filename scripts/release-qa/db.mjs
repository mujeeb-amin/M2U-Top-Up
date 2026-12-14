import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import process from 'node:process';
import pg from 'pg';
import { maintenanceTarget, freshName, identifier, target } from './guard.mjs';

export const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(root,'node_modules','prisma','build','index.js');
export function runMigration(runtime, migration, config=join(root,'backend','prisma7.config.ts')) {
  if (!existsSync(cli)) throw Error('Install reviewed dependencies before QA.');
  const result=spawnSync(process.execPath,[cli,'migrate','deploy','--config',config],{
    cwd:root, env:{...process.env,NODE_ENV:'production',VERCEL:'',DATABASE_URL:runtime,DATABASE_URL_UNPOOLED:migration},
    encoding:'utf8',timeout:180000
  });
  if (result.status!==0) throw Error(`Prisma migration failed (exit ${result.status ?? 'timeout'}). Inspect the disposable environment locally.`);
}
export async function connect(url, database, user) {
  const client=new pg.Client({connectionString:url,connectionTimeoutMillis:5000,statement_timeout:30000});
  await client.connect();
  try {
    const {rows:[r]}=await client.query('SELECT current_database() AS db,current_user AS usr');
    assert.equal(r.db,database);
    if(user) assert.equal(r.usr,user);
    return client;
  } catch(e) {await client.end();throw e;}
}
export async function runWithCleanup(work, cleanup) {
  let workError;
  let result;
  try { result = await work(); } catch (error) { workError = error; }
  let cleanupError;
  try { await cleanup(); } catch (error) { cleanupError = error; }
  if (workError && cleanupError)
    throw new AggregateError([workError, cleanupError], 'QA failed and disposable database cleanup also failed.');
  if (workError) throw workError;
  if (cleanupError) throw cleanupError;
  return result;
}
export async function cleanupIsolated(control, name, databaseCreated, created) {
  return runWithCleanup(async () => {
    if(databaseCreated) {
      const active=await control.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=$1',[name]);
      if(active.rows[0].n) throw Error(`QA connections remain in ${name}; refusing force-drop. Close the disposable cluster manually.`);
      await control.query(`DROP DATABASE ${identifier(name)}`);
    }
    for(const role of [...created].reverse()) await control.query(`DROP ROLE ${identifier(role)}`);
  }, () => control.end());
}
export async function isolated(callback) {
  const maintenance=maintenanceTarget(process.env);
  const name=freshName();
  const roles={m:name+'_m',r:name+'_r',b:name+'_b'};
  const passwords=Object.fromEntries(Object.keys(roles).map(k=>[k,randomBytes(24).toString('hex')]));
  const control=await connect(maintenance.toString(),'postgres');
  const created=[];
  let databaseCreated=false;
  return runWithCleanup(async () => {
    const {rows:[r]}=await control.query('SELECT rolsuper FROM pg_roles WHERE rolname=current_user');
    assert.equal(r.rolsuper,true,'Use a superuser ONLY in the disposable cluster.');
    for(const k of Object.keys(roles)) {
      const role=roles[k];
      assert.equal((await control.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[role])).rowCount,0);
      await control.query(`CREATE ROLE ${identifier(role)} LOGIN PASSWORD '${passwords[k]}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
      created.push(role);
    }
    assert.equal((await control.query('SELECT 1 FROM pg_database WHERE datname=$1',[name])).rowCount,0);
    await control.query(`CREATE DATABASE ${identifier(name)} OWNER ${identifier(roles.m)}`);
    databaseCreated=true;
    await control.query(`REVOKE ALL ON DATABASE ${identifier(name)} FROM PUBLIC`);
    await control.query(`GRANT CONNECT ON DATABASE ${identifier(name)} TO ${identifier(roles.r)}, ${identifier(roles.b)}`);
    const urls=Object.fromEntries(Object.keys(roles).map(k=>[k,target(maintenance,name,roles[k],passwords[k])]));
    const owner=await connect(urls.m,name,roles.m);
    try {
      await owner.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
      await owner.query(`GRANT USAGE ON SCHEMA public TO ${identifier(roles.r)},${identifier(roles.b)}`);
    } finally {await owner.end();}
    return callback({name,roles,urls});
  }, () => cleanupIsolated(control, name, databaseCreated, created));
}
export async function grantRoles({name,roles,urls}) {
  const c=await connect(urls.m,name,roles.m);
  try {
    await c.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${identifier(roles.r)}`);
    await c.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${identifier(roles.r)}`);
    await c.query(`REVOKE UPDATE, DELETE ON TABLE public."Journal", public."JournalLine", public."AuditLog" FROM ${identifier(roles.r)}`);
    await c.query(`REVOKE ALL ON TABLE public."_prisma_migrations" FROM ${identifier(roles.r)}`);
    await c.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${identifier(roles.b)}`);
    await c.query(`GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO ${identifier(roles.b)}`);
  } finally {await c.end();}
}
