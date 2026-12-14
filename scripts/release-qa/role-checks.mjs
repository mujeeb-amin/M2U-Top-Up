import console from 'node:console';
import assert from 'node:assert/strict';
import { connect } from './db.mjs';
import { identifier } from './guard.mjs';

export async function checkRoles({name,roles,urls}) {
  const owner=await connect(urls.m,name,roles.m);
  try {
    await owner.query('CREATE TABLE public.release_qa_probe (id int PRIMARY KEY, value text)');
    await owner.query('INSERT INTO public.release_qa_probe VALUES (1, $1)',['fixture']);
    await owner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON public.release_qa_probe TO ${identifier(roles.r)}`);
    await owner.query(`GRANT SELECT ON public.release_qa_probe TO ${identifier(roles.b)}`);
  } finally {await owner.end();}
  for(const kind of ['r','b']) {
    const c=await connect(urls[kind],name,roles[kind]);
    try {
      const {rows:[r]}=await c.query(`SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=current_user`);
      assert.ok(Object.values(r).every(v=>v===false),'Privileged role attributes must all be false');
      const privileges=await c.query(`SELECT has_schema_privilege(current_user,'public','CREATE') AS schema_create,
        has_database_privilege(current_user,current_database(),'CREATE') AS database_create,
        has_database_privilege(current_user,current_database(),'TEMP') AS temp_create`);
      assert.ok(Object.values(privileges.rows[0]).every(v=>v===false));
      assert.equal((await c.query('SELECT value FROM public.release_qa_probe WHERE id=1')).rows[0].value,'fixture');
      for(const sql of [
        'CREATE TABLE public.forbidden_qa (id int)',
        'ALTER TABLE public.release_qa_probe ADD COLUMN forbidden int',
        'DROP TABLE public.release_qa_probe',
        'TRUNCATE public.release_qa_probe',
        'CREATE SCHEMA forbidden_qa',
        `SET ROLE ${identifier(roles.m)}`,
      ]) await assert.rejects(c.query(sql),e=>e.code==='42501');
      if(kind==='r') {
        await c.query("INSERT INTO public.release_qa_probe VALUES (2,'runtime')");
        await c.query("UPDATE public.release_qa_probe SET value='updated' WHERE id=2");
        await c.query('DELETE FROM public.release_qa_probe WHERE id=2');
        await assert.rejects(c.query('SELECT * FROM public."_prisma_migrations"'),e=>e.code==='42501');
      } else {
        for(const sql of [
          "INSERT INTO public.release_qa_probe VALUES (2,'backup')",
          "UPDATE public.release_qa_probe SET value='changed'",
          'DELETE FROM public.release_qa_probe',
        ]) await assert.rejects(c.query(sql),e=>e.code==='42501');
        assert.ok((await c.query('SELECT count(*)::int AS n FROM public."_prisma_migrations"')).rows[0].n>0);
      }
    } finally {await c.end();}
    console.log(`PASS PostgreSQL ${kind==='r'?'runtime DML / denied DDL':'backup read-only / denied writes'} role checks`);
  }
  const cleanup=await connect(urls.m,name,roles.m);
  try {await cleanup.query('DROP TABLE public.release_qa_probe');} finally {await cleanup.end();}
}
