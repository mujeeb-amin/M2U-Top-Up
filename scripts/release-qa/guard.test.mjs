import { URL } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maintenanceTarget, identifier, freshName, target } from './guard.mjs';
const env = {QA_CONFIRM_DISPOSABLE:'YES', QA_MAINTENANCE_URL:'postgresql://qa:dummy@127.0.0.1:55432/postgres'};
test('accept explicit isolated target', () => assert.equal(maintenanceTarget(env).port,'55432'));
for (const [label, overrides] of Object.entries({
  unconfirmed:{QA_CONFIRM_DISPOSABLE:'NO'},
  remote:{QA_MAINTENANCE_URL:'postgresql://qa@remote.example:55432/postgres'},
  mainPort:{QA_MAINTENANCE_URL:'postgresql://qa@127.0.0.1:5432/postgres'},
  wrongDb:{QA_MAINTENANCE_URL:'postgresql://qa@127.0.0.1:55432/m2u_topup'},
  query:{QA_MAINTENANCE_URL:'postgresql://qa@127.0.0.1:55432/postgres?options=x'},
  nameOverride:{QA_DB_NAME:'m2u_topup'},
  remoteApp:{DATABASE_URL:'postgresql://qa@remote.example:5432/neondb'},
  sharedPort:{DATABASE_URL:'postgresql://qa@localhost:55432/m2u_topup'},
})) test(`reject ${label}`,()=>assert.throws(()=>maintenanceTarget({...env,...overrides})));
test('identifier validation',()=>{assert.throws(()=>identifier('m2u_topup')); assert.throws(()=>identifier('x";DROP DATABASE postgres')); assert.match(identifier(freshName()),/^"m2u_rqa_[a-f0-9]{12}"$/);});
test('generated URL preserves loopback and replaces role/database',()=>{const name=freshName(); const u=new URL(target(maintenanceTarget(env),name,name+'_r','abc'));assert.equal(u.pathname,`/${name}`);assert.equal(u.username,name+'_r');assert.equal(u.hostname,'127.0.0.1');});
