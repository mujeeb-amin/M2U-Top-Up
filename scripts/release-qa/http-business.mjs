import console from 'node:console';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { isolated, runMigration, grantRoles, root } from './db.mjs';
import { checkRoles } from './role-checks.mjs';
import { browserChecks, buildBrowser } from './browser.mjs';

const vercel = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
const frontendHeaders = vercel.headers.find(entry => entry.source === '/(.*)')?.headers;
assert.ok(frontendHeaders, 'Vercel frontend headers must cover SPA and assets');
const localHeaders = Object.fromEntries(frontendHeaders
  .filter(({key}) => key.toLowerCase() !== 'strict-transport-security')
  .map(({key, value}) => [key, key.toLowerCase() === 'content-security-policy'
    ? value.replace(/;?\s*upgrade-insecure-requests\s*;?/, '').trim() : value]));
assert.match(localHeaders['Content-Security-Policy'], /frame-ancestors 'none'/);
assert.match(localHeaders['Content-Security-Policy'], /(?:^|;)\s*style-src 'self'(?:;|$)/);
assert.doesNotMatch(localHeaders['Content-Security-Policy'], /unsafe-inline|unsafe-eval/);
assert.equal(localHeaders['X-Frame-Options'], 'DENY');
assert.equal(localHeaders['X-Content-Type-Options'], 'nosniff');

function assertHeaders(res, frontend = false) {
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.match(res.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  if (frontend) {
    assert.equal(res.headers.get('strict-transport-security'), null, 'HTTP frontend QA must not send HSTS');
    for (const [key, value] of Object.entries(localHeaders)) assert.equal(res.headers.get(key), value, key);
    assert.doesNotMatch(res.headers.get('content-security-policy'), /upgrade-insecure-requests/);
  } else {
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
  }
}

await isolated(async qa=>{
  runMigration(qa.urls.r,qa.urls.m);
  await grantRoles(qa);
  await checkRoles(qa);
  Object.assign(process.env,{
    DATABASE_URL:qa.urls.r,DATABASE_URL_UNPOOLED:qa.urls.m,
    BACKUP_DATABASE_URL:qa.urls.b,NODE_ENV:'production',VERCEL:'',
    DEMO_MODE:'false',DEMO_ALLOWED_EMAIL:'',
    PUBLIC_REGISTRATION_ENABLED:'false',REGISTRATION_REQUIRE_ADMIN_APPROVAL:'true',
    FRONTEND_ORIGIN:'',EMAIL_OTP_HMAC_KEY:randomBytes(32).toString('hex'),
    SMTP_HOST:'smtp.invalid',SMTP_PORT:'465',SMTP_SECURE:'true',
    SMTP_USER:'mock',SMTP_PASSWORD:'mock',SMTP_FROM:'QA <qa@example.test>',
    SMTP_ALLOW_INSECURE_TEST:'false',DATABASE_POOL_MAX:'4'
  });
  // Prevent dotenv from loading real backup paths, origin, or hosted flags.
  const backupDir=await mkdtemp(join(tmpdir(),'m2u-release-qa-'));
  process.env.BACKUP_DIR=backupDir;
  let prisma,pool,server,browserDir;
  try {
    ({prisma,pool}=await import('../../backend/src/infrastructure/database/prisma.js'));
    assert.equal((await prisma.$queryRaw`SELECT current_database() AS db`)[0].db,qa.name);
    const {passwordHash,businessRouter}=await import('../../backend/src/business.js');
    const {createApp}=await import('../../backend/src/create-app.js');
    const codes=new Map();
    const apiApp=createApp(businessRouter({sendOtp:async ({to,code})=>{
      assert.ok(to.endsWith('@qa.test'),'Mock sender must receive synthetic address only');
      codes.set(to,code);
    }}));
    const {default:express}=await import('express');
    const app=express();
    app.disable('x-powered-by');
    app.use((_req,res,next)=>{res.set(localHeaders);next();});
    if(process.argv.includes('--browser')){
      browserDir=await buildBrowser();
      app.use(express.static(browserDir,{index:'index.html'}));
      app.get(/^(?!\/api(?:\/|$))\/(?!.*\.[^/]+$).*/, (_req,res)=>res.sendFile(join(browserDir,'index.html')));
    }
    app.use(apiApp);
    app.use((_req,res)=>res.status(404).type('text/plain').send('Not Found'));
    server=await new Promise((resolve,reject)=>{
      const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.once('error',reject);
    });
    const origin=`http://127.0.0.1:${server.address().port}`;
    const base=origin+'/api/v1';
    if (browserDir) {
      for (const path of ['/','/dashboard']) {
        const res=await globalThis.fetch(origin+path);
        assert.equal(res.status,200);assertHeaders(res,true);
        assert.match(res.headers.get('content-type')??'',/text\/html/);
      }
      const assets=await readdir(join(browserDir,'assets'));
      for (const extension of ['.js','.css']) {
        const asset=assets.find(name=>name.endsWith(extension));
        assert.ok(asset,`Built ${extension} asset required`);
        const res=await globalThis.fetch(origin+'/assets/'+asset);
        assert.equal(res.status,200);assertHeaders(res,true);
      }
    }
    const missing=await globalThis.fetch(origin+'/nonexistent-qa-asset.txt',{headers:{Accept:'text/plain'}});
    assert.equal(missing.status,404);assertHeaders(missing);
    const health=await globalThis.fetch(base+'/health');
    assert.equal(health.status,200);assertHeaders(health);
    const missingApi=await globalThis.fetch(base+'/nonexistent-qa-endpoint');
    assert.equal(missingApi.status,401);assertHeaders(missingApi);
    const malformed = await globalThis.fetch(base+'/login', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:'{"password":qa_private_marker}',
    });
    assert.equal(malformed.status,400);
    assertHeaders(malformed);
    assert.deepEqual(await malformed.json(),{error:'Invalid JSON body'});
    const request=async(method,path,token,body,expected=[200])=>{
      const res=await globalThis.fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},
        ...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:globalThis.AbortSignal.timeout(30000)});
      const data=await res.json();
      assert.ok(expected.includes(res.status),`${method} ${path}: expected ${expected.join('/')}, received ${res.status}`);
      assertHeaders(res);
      return data;
    };
    const branchA=await prisma.branch.create({data:{name:'QA Branch A',code:'QA-A'}});
    const branchB=await prisma.branch.create({data:{name:'QA Branch B',code:'QA-B'}});
    const agencyA=await prisma.agency.create({data:{name:'QA Agency A',code:'QA-AA',branchId:branchA.id}});
    const agencyB=await prisma.agency.create({data:{name:'QA Agency B',code:'QA-AB',branchId:branchB.id}});
    const customerA=await prisma.customer.create({data:{name:'QA Customer A',branchId:branchA.id,agencyId:agencyA.id,creditLimit:1000000n}});
    const customerB=await prisma.customer.create({data:{name:'QA Customer B',branchId:branchB.id,agencyId:agencyB.id,creditLimit:1000000n}});
    const network=await prisma.network.create({data:{name:'QA Network',code:'QA-N'}});
    const sim=await prisma.sim.create({data:{number:'0700000000',networkId:network.id}});
    const stock=await prisma.stock.create({data:{code:'QA-S',simId:sim.id,branchId:branchA.id,agencyId:agencyA.id}});
    const supplier=await prisma.supplier.create({data:{name:'QA Supplier'}});
    const password=randomBytes(24).toString('hex')+'Aa!';
    const users={};
    for(const role of ['ADMIN','MANAGER','ACCOUNTANT','AUDITOR','SALES','PURCHASE','BRANCH_MANAGER','AGENCY','RESTRICTED']){
      const email=role.toLowerCase()+'@qa.test';
      users[role]=await prisma.user.create({data:{name:'QA '+role,email,passwordHash:passwordHash(password),
        role:role==='RESTRICTED'?'SALES':role,permissionsConfigured:role==='RESTRICTED',
        ...(role==='BRANCH_MANAGER'?{branchId:branchA.id}:{}),...(role==='AGENCY'?{agencyId:agencyA.id}:{})}});
    }
    const tokens={};
    for(const [role,user] of Object.entries(users)){
      const start=await request('POST','/login',null,{email:user.email,password},[202]);
      const code=codes.get(user.email);assert.match(code,/^\d{6}$/);codes.delete(user.email);
      const verified=await request('POST','/login/verify-email-otp',null,{challenge:start.challenge,code});
      assert.match(verified.token,/^[a-f0-9]{64}$/);tokens[role]=verified.token;
    }
    const admin=tokens.ADMIN;
    const authorizedMissing=await globalThis.fetch(base+'/nonexistent-qa-endpoint',{
      headers:{Authorization:`Bearer ${admin}`}
    });
    assert.equal(authorizedMissing.status,404);assertHeaders(authorizedMissing);
    await request('GET','/dashboard',null,undefined,[401]);
    let cases=0;
    // Independently specified expected denials; never derive expectations from canAccess.
    const protectedPaths=['/users','/USERS/','/users/'+users.ADMIN.id,'/system-settings','/system-information',
      '/registration-requests','/backups','/admin/legacy-assignments'];
    for(const [role,token] of Object.entries(tokens)){
      await request('GET','/me',token);cases++;
      if(role==='ADMIN') continue;
      for(const path of protectedPaths){await request('GET',path,token,undefined,[403]);cases++;}
      await request('POST','/users',token,{name:'Forbidden',email:'forbidden@qa.test',role:'ADMIN',password},[403]);cases++;
      await request('PUT','/users/'+users[role].id,token,{role:'ADMIN'},[403]);cases++;
      await request('DELETE','/users/'+users.ADMIN.id,token,undefined,[403]);cases++;
      await request('PATCH','/system-settings',token,{requireAdminEmailOtp:false},[403]);cases++;
      await request('POST','/backups',token,{},[403]);cases++;
      await request('GET','/backups/qa-placeholder/download',token,undefined,[403]);cases++;
      await request('POST','/backups/qa-placeholder/restore',token,{},[403]);cases++;
    }
    for(const path of ['/users','/system-settings','/system-information','/registration-requests','/backups','/admin/legacy-assignments']){
      await request('GET',path,admin);cases++;
    }
    for(const role of ['BRANCH_MANAGER','AGENCY']){
      const token=tokens[role];
      const list=await request('GET','/customers',token);
      assert.ok(list.rows.some(r=>r.id===customerA.id));assert.ok(!list.rows.some(r=>r.id===customerB.id));cases++;
      await request('GET','/customers/'+customerA.id,token);cases++;
      await request('GET','/customers/'+customerB.id,token,undefined,[403,404]);cases++;
      await request('PUT','/customers/'+customerB.id,token,{name:'Unauthorized'},[403,404]);cases++;
      await request('DELETE','/customers/'+customerB.id,token,undefined,[403,404]);cases++;
      await request('GET','/statements/customers/'+customerB.id,token,undefined,[403,404]);cases++;
    }
    assert.equal((await prisma.customer.findUnique({where:{id:customerB.id}})).name,'QA Customer B');
    for(const path of ['/customers','/sales','/purchases','/finance','/reports','/stocks']){
      await request('GET',path,tokens.RESTRICTED,undefined,[403]);cases++;
    }
    for(const role of ['AUDITOR','SALES','AGENCY','RESTRICTED']){
      await request('POST','/purchases',tokens[role],{reference:'DENIED',stockId:stock.id,supplierId:supplier.id,amount:'100',cost:'80',paid:'0'},[403]);cases++;
    }
    console.log(`PASS ${cases} selected HTTP authorization cases (not an exhaustive endpoint matrix)`);
    // Test real financial posting with synthetic data, unpaid purchase, credit sale,
    // definitive provider failure, duplicate resolution and balanced journals.
    const purchase={reference:'QA-PURCHASE',stockId:stock.id,supplierId:supplier.id,amount:'100',cost:'80',paid:'0'};
    await request('POST','/purchases',admin,purchase,[201]);
    let state=await prisma.stock.findUnique({where:{id:stock.id}});
    assert.equal(state.available,10000n);assert.equal(state.value,8000n);
    await request('POST','/purchases',admin,purchase,[409]);
    const sale={reference:'QA-SALE',stockId:stock.id,customerId:customerA.id,destination:'0700000001',kind:'TOPUP',amount:'10',price:'12',paid:'0'};
    const pending=await request('POST','/sales',admin,sale,[201]);
    assert.equal(pending.status,'PENDING');
    state=await prisma.stock.findUnique({where:{id:stock.id}});
    assert.equal(state.available,9000n);assert.equal(state.reserved,1000n);
    await request('POST',`/sales/${pending.id}/resolve`,admin,{status:'SUCCESS',providerReference:'QA-PROVIDER-1'});
    await request('POST',`/sales/${pending.id}/resolve`,admin,{status:'SUCCESS',providerReference:'QA-PROVIDER-1'},[409]);
    const failed=await request('POST','/sales',admin,{...sale,reference:'QA-FAILED'},[201]);
    await request('POST',`/sales/${failed.id}/resolve`,admin,{status:'FAILED',providerReference:'QA-PROVIDER-2'});
    state=await prisma.stock.findUnique({where:{id:stock.id}});
    assert.equal(state.available,9000n);assert.equal(state.reserved,0n);assert.equal(state.value,7200n);
    const journals=await prisma.journal.findMany({include:{lines:true}});
    assert.ok(journals.length>=2);
    for(const j of journals) assert.equal(j.lines.reduce((n,l)=>n+l.debit-l.credit,0n),0n,`Unbalanced journal ${j.reference}`);
    const balance=(account)=>journals.flatMap(j=>j.lines).filter(l=>l.account===account).reduce((n,l)=>n+l.debit-l.credit,0n);
    assert.equal(balance('AR'),1200n);assert.equal(balance('AP'),-8000n);
    console.log('PASS selected financial regression: purchase, duplicate, successful/failed sale, reservation, inventory value, AR/AP and balanced journals.');
    // M2U OPTIONAL PASSIVE ZAP HOOK
    if(process.env.M2U_ZAP_REPORT){
      const {runZapPassive}=await import('./zap-passive.mjs');
      await runZapPassive({origin,token:admin});
    }
    if(process.argv.includes('--browser')) {
      // Use a separate synthetic admin so the earlier API login cannot
      // consume this account's mandatory 60-second OTP send cooldown.
      const browserAdmin=await prisma.user.create({data:{
        name:'QA Browser Administrator',email:'browser-admin@qa.test',
        passwordHash:passwordHash(password),role:'ADMIN'
      }});
      await browserChecks({origin,email:browserAdmin.email,password,codes});
    } else console.log('NOT RUN: browser checks (add --browser)');
  } finally {
    if(server) await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
    if(prisma) await prisma.$disconnect();
    if(pool && !pool.ended) await pool.end();
    if(browserDir) await rm(browserDir,{recursive:true,force:true});
    await rm(backupDir,{recursive:true,force:true});
  }
});
