import console from 'node:console';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, cp, readdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isolated, root, runMigration, connect } from './db.mjs';

const first='20261209100000_email_otp_only';
const second='20261209110000_revoke_pre_hardening_auth';
const migrations=join(root,'backend','prisma','migrations');
const entries=(await readdir(migrations,{withFileTypes:true})).filter(x=>x.isDirectory()).map(x=>x.name).sort();
assert.ok(entries.includes(first)&&entries.includes(second),'Expected OTP migration pair is missing.');
const before=entries.filter(x=>x<first);
const excluded=new Set(['User','SystemSettings','Session','LoginChallenge','_prisma_migrations']);
const quote=s=>`"${s.replaceAll('"','""')}"`;
async function snapshot(c){
  const tables=(await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r=>r.tablename).filter(n=>!excluded.has(n));
  const result={};
  for(const t of tables){
    const {rows}=await c.query(`SELECT to_jsonb(t)::text AS row FROM public.${quote(t)} t ORDER BY to_jsonb(t)::text`);
    result[t]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
  }
  return result;
}
await isolated(async qa=>{
  const scratch=await mkdtemp(join(root,'.release-qa-migrations-'));
  let c;
  try {
    const old=join(scratch,'prisma');
    await mkdir(join(old,'migrations'),{recursive:true});
    await cp(join(root,'backend','prisma','schema.prisma'),join(old,'schema.prisma'));
    await cp(join(migrations,'migration_lock.toml'),join(old,'migrations','migration_lock.toml'));
    for(const name of before) await cp(join(migrations,name),join(old,'migrations',name),{recursive:true});
    const config=join(scratch,'prisma.config.ts');
    await writeFile(config,"import { defineConfig } from 'prisma/config'; export default defineConfig({schema:'prisma/schema.prisma',migrations:{path:'prisma/migrations'},datasource:{url:process.env.DATABASE_URL_UNPOOLED ?? ''}});\n");
    runMigration(qa.urls.r,qa.urls.m,config);
    c=await connect(qa.urls.m,qa.name,qa.roles.m);
    const count=async()=> (await c.query('SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')).rows[0].n;
    assert.equal(await count(),before.length);
    await c.query(`
      INSERT INTO "Branch" (id,name,code,"updatedAt") VALUES ('b','Historical branch','HIST',now());
      INSERT INTO "Agency" (id,name,code,"branchId","updatedAt") VALUES ('a','Historical agency','HISTA','b',now());
      INSERT INTO "User" (id,name,email,"passwordHash",role,"totpSecret","totpRecoveryHashes","updatedAt")
        VALUES ('u','Historical user','legacy@qa.test','synthetic-not-a-password','ADMIN','synthetic-legacy',ARRAY['synthetic-hash'],now());
      INSERT INTO "Customer" (id,name,"branchId","agencyId","creditLimit","updatedAt") VALUES ('c','Historical customer','b','a',100000,now());
      INSERT INTO "Supplier" (id,name,"updatedAt") VALUES ('s','Historical supplier',now());
      INSERT INTO "Network" (id,name,code,"updatedAt") VALUES ('n','Historical network','HISTN',now());
      INSERT INTO "Sim" (id,number,"networkId","updatedAt") VALUES ('sim','0700000010','n',now());
      INSERT INTO "Stock" (id,code,"simId","branchId","agencyId",available,reserved,value,"updatedAt")
        VALUES ('stock','HISTST','sim','b','a',9000,0,7200,now());
      INSERT INTO "Purchase" (id,reference,"supplierId","stockId",amount,cost,paid,"actorId","updatedAt")
        VALUES ('p','HIST-P','s','stock',10000,8000,0,'u',now());
      INSERT INTO "Sale" (id,reference,"customerId","stockId",destination,kind,amount,price,paid,cost,status,"providerReference","actorId","updatedAt")
        VALUES ('sale','HIST-S','c','stock','0700000011','TOPUP',1000,1200,0,800,'SUCCESS','HIST-PROVIDER','u',now());
      INSERT INTO "Journal" (id,reference,kind,currency,"actorId","branchId","agencyId")
        VALUES ('jp','PURCHASE:HIST-P','PURCHASE','AFN','u','b','a'),('js','SALE:HIST-S','SALE','AFN','u','b','a');
      INSERT INTO "JournalLine" (id,"journalId",account,"partyId",debit,credit) VALUES
        ('l1','jp','INVENTORY','',8000,0),('l2','jp','AP','s',0,8000),
        ('l3','js','AR','c',1200,0),('l4','js','REVENUE','',0,1200),
        ('l5','js','COGS','',800,0),('l6','js','INVENTORY','',0,800);
      INSERT INTO "SystemSettings" (id,"requireAdminFactor","updatedAt") VALUES (1,false,now()) ON CONFLICT(id) DO UPDATE SET "requireAdminFactor"=false;
      INSERT INTO "Session" (id,"tokenHash","userId","expiresAt","updatedAt") VALUES ('sess','synthetic-session','u',now()+interval '1 hour',now());
      INSERT INTO "LoginChallenge" ("tokenHash","userId",ip,"expiresAt") VALUES ('challenge','u','127.0.0.1',now()+interval '1 hour');
    `);
    const original=await snapshot(c);
    const userBefore=(await c.query('SELECT id,name,email,"passwordHash",role,active FROM "User" WHERE id=$1',['u'])).rows[0];
    runMigration(qa.urls.r,qa.urls.m);
    assert.equal(await count(),entries.length);
    const after=await snapshot(c);
    for(const [table,digest] of Object.entries(original)) assert.deepEqual(after[table],digest,`Historical table changed: ${table}`);
    assert.deepEqual((await c.query('SELECT id,name,email,"passwordHash",role,active FROM "User" WHERE id=$1',['u'])).rows[0],userBefore);
    const legacy=(await c.query('SELECT "legacyTotpSecret","legacyTotpRecoveryHashes","emailVerifiedAt" FROM "User" WHERE id=$1',['u'])).rows[0];
    assert.deepEqual(legacy,{legacyTotpSecret:'synthetic-legacy',legacyTotpRecoveryHashes:['synthetic-hash'],emailVerifiedAt:null});
    for(const table of ['Session','LoginChallenge'])assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${quote(table)}`)).rows[0].n,0);
    assert.equal((await c.query('SELECT "requireAdminEmailOtp" FROM "SystemSettings" WHERE id=1')).rows[0].requireAdminEmailOtp,true);
    assert.equal((await c.query('SELECT count(*)::int AS n FROM (SELECT "journalId" FROM "JournalLine" GROUP BY "journalId" HAVING sum(debit)<>sum(credit)) q')).rows[0].n,0);
    console.log(`PASS synthetic historical upgrade ${before.length} -> ${entries.length}; ${Object.keys(original).length} existing non-auth table fingerprints preserved; auth revocation verified.`);
  } finally {if(c)await c.end();await rm(scratch,{recursive:true,force:true});}
});
