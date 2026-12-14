import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDb, checkRoles, checkClone, outside, httpsOrigin } from './release-safety.mjs';

const db=(user,host='ep-example.neon.tech',name='m2u_topup') =>
  parseDb(`postgresql://${user}:synthetic@${host}/${name}?sslmode=verify-full`);
test('separate roles and pooled Neon runtime map to direct target',()=>{
  checkRoles(db('runtime','ep-example-pooler.neon.tech'),db('migration'),db('backup'));
  assert.throws(()=>checkRoles(db('runtime'),db('runtime'),db('backup')));
  assert.throws(()=>checkRoles(db('runtime','other.neon.tech'),db('migration'),db('backup')));
});
test('rejects remote plaintext and connection overrides',()=>{
  for(const url of [
    'postgresql://u:p@remote.example/db?sslmode=require',
    'postgresql://u:p@remote.example/db?sslmode=verify-full&host=other',
    'postgresql://u:p@remote.example/db?sslmode=verify-full&sslmode=disable',
    'postgresql://u:p@127.0.0.1/postgres',
    'postgresql://u:p@127.0.0.1/db?options=-c',
  ]) assert.throws(()=>parseDb(url));
  assert.equal(parseDb('postgresql://u:p@127.0.0.1:5432/db').sslmode,'disable');
});
test('restore never targets original or arbitrary database',()=>{
  assert.throws(()=>checkClone(db('a'),db('b')));
  assert.throws(()=>checkClone(db('a'),db('b','other.neon.tech','customer')));
  checkClone(db('a'),db('b','other.neon.tech','m2u_release_clone_test'));
});
test('path and HTTPS guards',()=>{
  assert.equal(outside('/project','/project/backups'),false);
  assert.equal(outside('/project','/private'),true);
  assert.equal(httpsOrigin('https://example.test'),'https://example.test');
  for(const url of ['http://example.test','https://example.test/a','https://u:p@example.test'])
    assert.throws(()=>httpsOrigin(url));
});
