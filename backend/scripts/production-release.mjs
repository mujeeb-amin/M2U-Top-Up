import process from 'node:process';
import console from 'node:console';
import { URL, fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFile, writeFile, readdir, realpath, stat, open, unlink, lstat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { setTimeout, clearTimeout } from 'node:timers';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { parseDb, checkRoles, checkClone, requireCheck, outside, httpsOrigin, sha256, ReleaseError } from './release-safety.mjs';
import { assertEmailOtpConfiguration, normalizeEmail, generateEmailOtp, sendEmailOtp } from '../src/email-otp.js';

const root=fileURLToPath(new URL('../../',import.meta.url));
const [command, configName='.env.release', ...args]=process.argv.slice(2);
const say=message=>console.log(message);
const need=requireCheck;
const commands=['smtp','preflight','backup','restore-clone','migrate-clone','migrate','verify-db','verify-web'];
const dbCommands=['preflight','backup','restore-clone','migrate-clone','migrate','verify-db'];
const confirm=async expected=>{
  const rl=createInterface({input:process.stdin,output:process.stdout});
  try { need(await rl.question(`Type exactly "${expected}" to continue: `)===expected,'Confirmation did not match'); }
  finally {rl.close();}
};
const hashFile=async file=>{
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
};
const jsonFile=async file=>JSON.parse(await readFile(file,'utf8'));
const writeJson=(file,value)=>writeFile(file,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
const envClean=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>
  !/^(PG|DATABASE_|SMTP_|EMAIL_OTP_|PRISMA_|NODE_OPTIONS$|NODE_DEBUG|NODE_TLS_REJECT_UNAUTHORIZED$|SSLKEYLOGFILE$|VERCEL)/i.test(key)));
const child=async (exe,argv,env,cwd=root,timeout=900000)=>{
  const result=await new Promise((resolve,reject)=>{
    const p=spawn(exe,argv,{cwd,env,stdio:'ignore',windowsHide:true});
    const timer=setTimeout(()=>p.kill(),timeout);
    p.once('error',()=>{clearTimeout(timer);reject(new ReleaseError('Could not start required executable'));});
    p.once('close',code=>{clearTimeout(timer);resolve(code);});
  });
  need(result===0,`Child process failed (exit ${result ?? 'timeout/signal'}). Review privately; do not blindly retry.`);
};
async function main(){
  need(commands.includes(command) && /^\.env\.release(?:-clone)?$/.test(configName),
    `Usage: node backend/scripts/production-release.mjs <${commands.join('|')}> [.env.release|-clone file] [archive path]`);
  need(process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0','TLS certificate validation must remain enabled');
  for(const key of Object.keys(process.env))if(/^PG/i.test(key))delete process.env[key];
  const {default:dotenv}=await import('dotenv');
  const configPath=path.join(root,configName);
  const configInfo=await lstat(configPath);
  need(configInfo.isFile()&&!configInfo.isSymbolicLink(),'Use a regular private release configuration file');
  const cfg=dotenv.parse(await readFile(configPath));
  const stage=cfg.RELEASE_STAGE;
  need(['clone','production'].includes(stage),'RELEASE_STAGE must be clone or production');
  const origin=['preflight','verify-web'].includes(command)?httpsOrigin(cfg.FRONTEND_ORIGIN):null;
  if(origin)need(!origin.includes('your-app.example.com'),'Replace the example frontend origin');
  const smtp={...cfg,NODE_ENV:'production',SMTP_ALLOW_INSECURE_TEST:'false'};
  if(command==='smtp'||command==='preflight'){
    need(cfg.SMTP_ALLOW_INSECURE_TEST!=='true' && !cfg.SMTP_CA_CERT,'Use normal certificate validation, not QA settings or custom CA overrides');
    try {assertEmailOtpConfiguration(smtp);} catch {throw new ReleaseError('SMTP configuration or EMAIL_OTP_HMAC_KEY is invalid');}
  }
  if(command==='smtp'){
    const to=normalizeEmail(cfg.RELEASE_TEST_EMAIL);
    need(to,'Set a real test mailbox you control in RELEASE_TEST_EMAIL');
    await confirm(`SEND TEST EMAIL TO ${to}`);
    await sendEmailOtp({to,code:generateEmailOtp(),language:'en',systemName:'M2U SMTP TEST — not a login code'},smtp);
    say('SMTP accepted one test message. Confirm inbox delivery manually. This is NOT an authentication challenge.');
    return;
  }
  if(command==='verify-web'){
    await confirm(`CHECK ${origin}`);
    const request=async (route,expected)=>{
      const response=await globalThis.fetch(origin+route,{redirect:'error',signal:globalThis.AbortSignal.timeout(15000),headers:{'Cache-Control':'no-cache'}});
      need(response.status===expected,`${route}: expected ${expected}, got ${response.status}`);
      need(response.headers.get('x-content-type-options')==='nosniff' &&
        response.headers.get('x-frame-options')?.toUpperCase()==='DENY' &&
        /max-age=[1-9]\d*/i.test(response.headers.get('strict-transport-security')||'') &&
        !response.headers.has('x-powered-by'),`${route}: security headers missing`);
      if(route.startsWith('/api/'))need(/no-store/i.test(response.headers.get('cache-control')||''),`${route}: missing no-store`);
      say(`${route}: HTTP ${response.status}, header checks PASS`);
      return response;
    };
    const home=await request('/',200);
    const csp=home.headers.get('content-security-policy')||'';
    need(/(?:^|;)\s*style-src\s+'self'\s*(?:;|$)/.test(csp) &&
      /(?:^|;)\s*script-src\s+'self'\s*(?:;|$)/.test(csp) &&
      /frame-ancestors\s+'none'/.test(csp) && !/unsafe-inline|unsafe-eval/.test(csp),'Frontend CSP is not the reviewed strict policy');
    const health=await request('/api/v1/health',200);
    need((await health.json()).status==='ok','Health response invalid');
    for(const route of ['/api/v1/me','/api/v1/dashboard','/api/v1/users','/api/v1/backups'])await request(route,401);
    say('Public smoke checks passed. Real OTP, authenticated permissions, browser behavior and financial acceptance still require authorized manual tests.');
    return;
  }
  need(dbCommands.includes(command),'Unsupported command');
  const runtime=parseDb(cfg.DATABASE_URL,'Runtime');
  const migration=parseDb(cfg.DATABASE_URL_UNPOOLED,'Migration');
  const backup=parseDb(cfg.RELEASE_BACKUP_URL,'Backup');
  checkRoles(runtime,migration,backup);
  need(cfg.RELEASE_CONFIRM_TARGET===migration.target,'RELEASE_CONFIRM_TARGET must exactly match direct host:port/database');
  if(stage==='clone')need(/^m2u_release_clone_[a-z0-9_]+$/.test(migration.database),'Clone mode requires a named release clone');
  else need(!/^m2u_release_clone_/.test(migration.database),'Production mode cannot target a release clone');
  const {default:pg}=await import('pg');
  async function connect(db,fn,readOnly=true){
    const client=new pg.Client({host:db.host,port:db.port,database:db.database,user:db.user,password:db.password,
      ssl:db.sslmode==='disable'?false:{rejectUnauthorized:true},
      connectionTimeoutMillis:10000,statement_timeout:60000,query_timeout:65000});
    try{
      await client.connect();
      if(readOnly)await client.query('BEGIN READ ONLY');
      const {rows:[identity]}=await client.query('SELECT current_database() AS db, current_user AS role');
      need(identity.db===db.database && identity.role===db.user,'Database identity mismatch');
      return await fn(client);
    }finally{await client.end().catch(()=>{});}
  }
  const migrationsDir=path.join(root,'backend','prisma','migrations');
  const migrationNames=(await readdir(migrationsDir,{withFileTypes:true})).filter(e=>e.isDirectory()).map(e=>e.name).sort();
  const checksums=new Map();
  for(const name of migrationNames){
    const bytes=await readFile(path.join(migrationsDir,name,'migration.sql'));
    const lf=bytes.toString('utf8').replace(/\r\n/g,'\n');
    checksums.set(name,[sha256(bytes),sha256(lf),sha256(lf.replace(/\n/g,'\r\n'))]);
  }
  const releaseHash=sha256(JSON.stringify([...checksums].map(([name,hashes])=>[name,hashes[1]])));
  async function history(client){
    const {rows:[table]}=await client.query(`SELECT to_regclass('public."_prisma_migrations"') IS NOT NULL AS present`);
    if(!table.present){
      const {rows:[r]}=await client.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'");
      need(r.n===0,'Nonempty database without Prisma migration history');
      return {applied:0,pending:migrationNames.length};
    }
    const {rows}=await client.query('SELECT migration_name,checksum,finished_at,rolled_back_at FROM public."_prisma_migrations"');
    const active=rows.filter(r=>!r.rolled_back_at);
    need(active.every(r=>r.finished_at && checksums.get(r.migration_name)?.includes(r.checksum)),'Unfinished, unknown or modified migration detected');
    const names=active.map(r=>r.migration_name).sort();
    need(names.every((n,i)=>n===migrationNames[i]),'Migration history is not an exact prefix of the reviewed source');
    return {applied:names.length,pending:migrationNames.length-names.length};
  }
  async function role(db,kind){
    await connect(db,async c=>{
      const {rows:[r]}=await c.query(`SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,
        has_schema_privilege(current_user,'public','CREATE') AS schema_create,
        has_database_privilege(current_user,current_database(),'CREATE') AS database_create
        FROM pg_roles WHERE rolname=current_user`);
      need(Object.values(r).every(v=>v===false),`${kind}: privileged role or CREATE permission`);
      const {rows:[t]}=await c.query(`SELECT count(*)::int AS n FROM pg_class x JOIN pg_namespace n ON n.oid=x.relnamespace
        WHERE n.nspname='public' AND x.relkind IN ('r','p') AND
        (pg_has_role(current_user,x.relowner,'MEMBER') OR has_table_privilege(current_user,x.oid,'TRUNCATE') OR
        ($1='backup' AND (NOT has_table_privilege(current_user,x.oid,'SELECT') OR has_table_privilege(current_user,x.oid,'INSERT,UPDATE,DELETE'))) OR
        ($1='runtime' AND x.relname='_prisma_migrations' AND has_table_privilege(current_user,x.oid,'SELECT,INSERT,UPDATE,DELETE')))`,[kind]);
      need(t.n===0,`${kind}: ${t.n} table privilege/ownership violations`);
    });
    say(`${kind}: basic least-privilege checks PASS (not a complete grant audit)`);
  }
  async function integrity(db){
    return connect(db,async c=>{
      const {rows:[r]}=await c.query(`SELECT
        (SELECT count(*)::int FROM (SELECT j.id FROM public."Journal" j LEFT JOIN public."JournalLine" l ON l."journalId"=j.id
          GROUP BY j.id HAVING count(l.id)<2 OR coalesce(sum(l.debit),0)<>coalesce(sum(l.credit),0)) x) AS unbalanced,
        (SELECT count(*)::int FROM public."JournalLine" l LEFT JOIN public."Journal" j ON j.id=l."journalId" WHERE j.id IS NULL) AS orphan_lines,
        (SELECT count(*)::int FROM public."Stock" WHERE available<0 OR reserved<0 OR value<0) AS negative_stock`);
      need(Object.values(r).every(v=>v===0),'Financial invariant checks failed');
      const {rows:[t]}=await c.query(`SELECT count(*)::int AS n FROM pg_trigger WHERE NOT tgisinternal AND tgenabled IN ('O','A')
        AND ((tgname='journal_append_only' AND tgrelid='public."Journal"'::regclass) OR
        (tgname='journal_lines_append_only' AND tgrelid='public."JournalLine"'::regclass) OR
        (tgname='audit_append_only' AND tgrelid='public."AuditLog"'::regclass))`);
      need(t.n===3,'Append-only trigger check failed');
      say('Read-only journal balance, orphan lines, stock and append-only trigger checks PASS');
    });
  }
  const current=()=>connect(migration,history);
  if(command==='preflight'){
    need(cfg.DEMO_MODE==='false' && cfg.PUBLIC_REGISTRATION_ENABLED==='false' && cfg.REGISTRATION_REQUIRE_ADMIN_APPROVAL==='true', 'Production flags must disable demo and public registration and require approval');
    const h=await current();
    say(`Target: ${migration.target}; stage: ${stage}; applied ${h.applied}; pending ${h.pending}`);
    await role(runtime,'runtime');await role(backup,'backup');
    if(h.applied>=8)await integrity(backup);
    say('Configuration and read-only checks passed. SMTP delivery, actual runtime DML grants and independent review still pending.');
    return;
  }
  if(command==='verify-db'){
    const h=await current();need(h.pending===0,'Pending migrations remain');
    await role(runtime,'runtime');await role(backup,'backup');await integrity(backup);
    say('Database read-only verification PASS. Not a financial or authorization signoff.');
    return;
  }
  const privateDir=async()=>{
    need(cfg.RELEASE_BACKUP_DIR && path.isAbsolute(cfg.RELEASE_BACKUP_DIR),'Set an absolute private encrypted backup directory');
    const dir=await realpath(cfg.RELEASE_BACKUP_DIR);
    need(outside(await realpath(root),dir) && (await stat(dir)).isDirectory(),'Backup directory must exist outside the repository');
    return dir;
  };
  const pgEnv=db=>{
    const env={...envClean(),PGHOST:db.host,PGPORT:String(db.port),PGDATABASE:db.database,PGUSER:db.user,
      PGPASSWORD:db.password,PGSSLMODE:db.sslmode,PGCONNECT_TIMEOUT:'10'};
    if(db.sslmode==='verify-full'){
      need(cfg.RELEASE_PG_SSL_ROOT_CERT,'Set RELEASE_PG_SSL_ROOT_CERT to a trusted CA file or system (PG18)');
      env.PGSSLROOTCERT=cfg.RELEASE_PG_SSL_ROOT_CERT;
    }
    return env;
  };
  const pgTool=name=>{
    need(cfg.RELEASE_PG_BIN && path.isAbsolute(cfg.RELEASE_PG_BIN),'Set absolute RELEASE_PG_BIN');
    return path.join(cfg.RELEASE_PG_BIN,name+(process.platform==='win32'?'.exe':''));
  };
  if(command==='backup'){
    const dir=await privateDir();
    await role(backup,'backup');
    const h=await current();
    await confirm(`BACKUP ${migration.target} WRITES FROZEN ENCRYPTED STORAGE`);
    const file=path.join(dir,`m2u-${new Date().toISOString().replace(/[:.]/g,'-')}.dump`);
    const handle=await open(file,'wx',0o600);await handle.close();
    try{
      await child(pgTool('pg_dump'),['--format=custom','--no-password','--file',file],pgEnv(backup));
      await child(pgTool('pg_restore'),['--list',file],envClean());
      await writeJson(file+'.json',{target:migration.target,stage,sha256:await hashFile(file),releaseHash,history:h,createdAt:new Date().toISOString()});
    }catch(e){await unlink(file).catch(()=>{});throw e;}
    say(`Backup and checksum manifest: ${file}`);
    say('Archive listing passed; restore rehearsal is still required. Keep the archive encrypted and private.');
    return;
  }
  const dir=await privateDir();
  need(args.length===1 && path.isAbsolute(args[0]),'Supply one absolute backup archive path');
  const archive=await realpath(args[0]);
  need(!outside(dir,archive) && archive.endsWith('.dump'),'Archive must be inside the configured private backup directory');
  const manifest=await jsonFile(archive+'.json');
  need(manifest.target===migration.target && manifest.stage===stage && manifest.releaseHash===releaseHash && manifest.sha256===await hashFile(archive),'Backup target, migration fingerprint or checksum mismatch');
  const absent=async file=>{try{await lstat(file);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}};
  if(command==='restore-clone'){
    need(await absent(archive+'.restore.json'),'Restore evidence already exists; use a new backup for a new rehearsal');
    const clone=parseDb(cfg.RELEASE_RESTORE_URL,'Restore clone');
    checkClone(migration,clone);
    need(cfg.RELEASE_RESTORE_CONFIRM_TARGET===clone.target,'Confirm exact clone target in configuration');
    await connect(clone,async c=>{
      const {rows:[r]}=await c.query(`SELECT count(*)::int AS n FROM pg_class x JOIN pg_namespace n ON n.oid=x.relnamespace
        WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'`);
      need(r.n===0,'Restore database is not empty');
    });
    await confirm(`RESTORE ${clone.target} FROM ${migration.target}`);
    await child(pgTool('pg_restore'),['--single-transaction','--exit-on-error','--no-owner','--no-acl','--no-password',archive],pgEnv(clone));
    const h=await connect(clone,history);
    need(h.applied===manifest.history.applied,'Restored migration history differs');
    if(h.applied>=8)await integrity(clone);
    await writeJson(archive+'.restore.json',{source:manifest.target,clone:clone.target,sha256:manifest.sha256,history:h,releaseHash,createdAt:new Date().toISOString()});
    say('Restore rehearsal passed selected checks. Compare all row fingerprints, constraints and grants separately. No production restore was performed.');
    return;
  }
  const runMigrations=async (r,m)=>{
    const env={...envClean(),NODE_ENV:'production',DATABASE_URL:r.url,DATABASE_URL_UNPOOLED:m.url};
    await child(process.execPath,[path.join(root,'node_modules','prisma','build','index.js'),'migrate','deploy','--config','prisma7.config.ts'],env,path.join(root,'backend'));
  };
  const rehearsal=await jsonFile(archive+'.restore.json');
  need(rehearsal.source===migration.target && rehearsal.sha256===manifest.sha256 &&
    rehearsal.releaseHash===releaseHash && rehearsal.clone!==migration.target,'Matching restore rehearsal evidence required');
  if(command==='migrate-clone'){
    const clone=parseDb(cfg.RELEASE_RESTORE_URL,'Restore clone');
    const cloneRuntime=parseDb(cfg.RELEASE_CLONE_RUNTIME_URL,'Clone runtime');
    checkClone(migration,clone);
    need(clone.target===rehearsal.clone && cfg.RELEASE_RESTORE_CONFIRM_TARGET===clone.target &&
      cloneRuntime.target===clone.target && cloneRuntime.user!==clone.user,'Clone runtime and migration roles must match the rehearsed clone and differ');
    need(await absent(archive+'.upgrade.json'),'Clone migration evidence already exists');
    const before=await connect(clone,history);
    need(before.applied===manifest.history.applied,'Clone migration history changed since restore');
    await confirm(`MIGRATE CLONE ${clone.target} ${before.pending} PENDING`);
    if(before.pending)await runMigrations(cloneRuntime,clone);
    const after=await connect(clone,history);
    need(after.pending===0,'Clone migrations still pending');
    await integrity(clone);
    await writeJson(archive+'.upgrade.json',{source:manifest.target,clone:clone.target,sha256:manifest.sha256,releaseHash,history:after,createdAt:new Date().toISOString()});
    say('Clone migration and selected financial checks PASS. Verify all data fingerprints, runtime grants and OTP on clone before owner approval.');
    return;
  }
  if(command==='migrate'){
    const upgrade=await jsonFile(archive+'.upgrade.json');
    need(upgrade.source===manifest.target && upgrade.clone===rehearsal.clone && upgrade.sha256===manifest.sha256 &&
      upgrade.releaseHash===releaseHash && upgrade.history.pending===0,'Matching clone upgrade evidence required');
    const clone=parseDb(cfg.RELEASE_RESTORE_URL,'Restore clone');
    checkClone(migration,clone);
    need(clone.target===upgrade.clone && cfg.RELEASE_RESTORE_CONFIRM_TARGET===clone.target,'Clone identity changed after rehearsal');
    need((await connect(clone,history)).pending===0,'Rehearsed clone no longer has the expected migration history');
    const h=await current();
    need(h.applied===manifest.history.applied,'Migration history changed since backup');
    if(h.pending===0){say('No pending migrations. No writes performed.');return;}
    await confirm(`MIGRATE ${migration.target} ${h.pending} PENDING`);
    await confirm('OWNER APPROVED INDEPENDENT REVIEW CLONE VERIFIED WRITES FROZEN');
    await runMigrations(runtime,migration);
    need((await current()).pending===0,'Migrations still pending after command');
    say('Migration history is current. Keep writes frozen; verify grants, data, SMTP and matching application deployment.');
  }
}
main().catch(error=>{
  // Avoid printing connection strings, provider messages, stack traces or SMTP responses.
  console.error(error instanceof ReleaseError?error.message:'Release check failed. Inspect configuration or provider diagnostics privately; no raw error was printed.');
  process.exitCode=1;
});
