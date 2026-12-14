import { qaLogin, qaBrowserLogin } from './qa-email-otp.mjs';
import { qaFetch, assertQaDatabaseEnvironment } from './qa-loopback-http.mjs';
/* global URL, process, fetch, setTimeout, HTMLAnchorElement, document, console */
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { chromium } from 'playwright';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
assertQaDatabaseEnvironment(process.env);
const root = fileURLToPath(new URL('../', import.meta.url));
const { Client } = createRequire(import.meta.url)('pg');
const name = `m2u_qa_codex_${randomUUID().slice(0, 8)}`;
const maintenance = new URL(process.env.DATABASE_URL); maintenance.pathname = '/postgres';
const pg = new Client({ connectionString: maintenance.toString() });
await pg.connect(); await pg.query(`CREATE DATABASE "${name}"`); await pg.end();
const url = new URL(process.env.DATABASE_URL); url.pathname = `/${name}`;
const password = `${randomBytes(20).toString('hex')}Q!`;
const email = `archive-${randomUUID()}@qa.test`;
const env = { ...process.env, DATABASE_URL: url.toString(), DATABASE_URL_UNPOOLED: url.toString(), PORT: '4010', FRONTEND_ORIGIN: 'http://127.0.0.1:5173', VITE_API_BASE_URL: 'http://127.0.0.1:4010/api/v1', EMAIL_OTP_HMAC_KEY: randomBytes(32).toString('hex') };
process.env.DATABASE_URL = url.toString();
process.env.DATABASE_URL_UNPOOLED = url.toString();
function run(command) { const r = spawnSync('cmd.exe', ['/d','/s','/c',command], {cwd: root,env,stdio:'inherit'}); if (r.status !== 0) throw Error(`${command} failed`); }
run('npm.cmd exec --workspace backend -- prisma migrate deploy --config prisma7.config.ts');
run('npm.cmd run db:generate --workspace backend');
run('npm.cmd run build --workspace frontend');
const { passwordHash } = await import('../backend/src/business.js');
const { prisma } = await import('../backend/src/infrastructure/database/prisma.js');
await prisma.user.create({data:{email,name:'QA admin',role:'ADMIN',active:true,passwordHash:passwordHash(password)}});
const api = spawn(process.execPath,['backend/src/server.js'],{cwd:root,env,stdio:'ignore'});
const web = spawn(process.execPath,['../node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','5173'],{cwd:fileURLToPath(new URL('../frontend/',import.meta.url)),env,stdio:'ignore'});
let browser, context, page; const log=[];
try {
  for (const address of ['http://127.0.0.1:4010/api/v1/health','http://127.0.0.1:5173/']) {
    const deadline=Date.now()+20000; for (;;) { try { if ((await qaFetch(address)).ok) break; } catch { /* Service is starting. */ } if (Date.now()>deadline) throw Error(`Service not ready: ${address}`); await new Promise(r=>setTimeout(r,100)); }
  }
  const login=await qaLogin('http://127.0.0.1:4010/api/v1', email, password);
  async function req(method,path,body) { const res=await qaFetch(`http://127.0.0.1:4010/api/v1/${path}`,{method,headers:{Authorization:`Bearer ${login.token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}); const result=await res.json(); assert(res.ok,JSON.stringify(result)); return result; }
  const branch=await req('POST','branches',{name:`Archive QA ${randomUUID()}`,code:`B${randomUUID()}`});
  await req('POST','agencies',{name:`Child ${randomUUID()}`,code:`A${randomUUID()}`,branchId:branch.id});
  const network=await req('POST','networks',{name:`Archive network ${randomUUID()}`,code:`N${randomUUID()}`,lowStock:'0'});
  const sim=await req('POST','sims',{number:`070${String(Math.floor(Math.random()*10000000)).padStart(7,'0')}`,networkId:network.id});
  await req('POST','stocks',{code:`Stock ${randomUUID()}`,simId:sim.id,branchId:branch.id});
  for (const [type,id] of [['branches',branch.id],['networks',network.id],['sims',sim.id]]) await req('DELETE',`${type}/${id}`);
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  context=await browser.newContext({viewport:{width:1920,height:1080}}); await context.tracing.start({screenshots:true,snapshots:true,sources:true}); page=await context.newPage();
  page.on('console',msg=>log.push(`console ${msg.type()} ${msg.text()}`)); page.on('pageerror',e=>log.push(`pageerror ${e.stack}`));
  page.on('request',r=>{if(r.url().includes('/api/v1/'))log.push(`request ${r.method()} ${r.url()}`)});
  page.on('response',r=>{if(r.url().includes('/api/v1/'))log.push(`response ${r.status()} ${r.request().method()} ${r.url()}`)});
  await page.goto('http://127.0.0.1:5173/'); await qaBrowserLogin(page, email, password); await page.locator('.hero').waitFor();
  for (const [module,type,record,label] of [['Branches','branches',branch,branch.name],['Networks','networks',network,network.name],['SIM cards','sims',sim,sim.number]]) {
    log.push(`STEP ${module} id=${record.id}`);
    await page.locator(`aside nav button[title="${module}"]`).click();
    await page.locator('.table-search input').fill(label);
    const row=page.getByRole('row').filter({hasText:label});
    await row.getByText('Inactive',{exact:true}).waitFor();
    await row.getByRole('button',{name:'Restore'}).click();
    await row.getByText('Active',{exact:true}).waitFor();
    if (module === 'Networks') {
      await page.evaluate(() => {
        globalThis.__qaWorkbook = null;
        const original = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () {
          if (this.download === 'networks.xlsx') {
            globalThis.__qaWorkbook = fetch(this.href).then((response) => response.arrayBuffer());
            return;
          }
          return original.call(this);
        };
      });
      await page.getByRole('button', { name: 'Excel', exact: true }).click();
      await page.waitForFunction(() => Boolean(globalThis.__qaWorkbook));
      await page.evaluate(() => globalThis.__qaWorkbook);
    }
    await row.getByRole('button',{name:'Delete',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Delete this record?'});
    await dialog.waitFor();
    await dialog.getByRole('button',{name:'Delete',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    await row.getByText('Inactive',{exact:true}).waitFor();
    assert.equal((await prisma[{branches:'branch',networks:'network',sims:'sim'}[type]].findUniqueOrThrow({where:{id:record.id}})).active,false);
  }
  await context.tracing.stop(); console.log(`PASS archive restore archive ${name} branch ${branch.id}`);
} catch(e) {
  await mkdir('qa-artifacts',{recursive:true});
  if(page) { await page.screenshot({path:'qa-artifacts/archive-failure.png',fullPage:true}); const state=await page.evaluate(()=>({dialogs:[...document.querySelectorAll('dialog')].map(d=>({open:d.open,html:d.outerHTML})),rows:[...document.querySelectorAll('tbody tr')].map(r=>({text:r.innerText,buttons:[...r.querySelectorAll('button')].map(b=>({label:b.getAttribute('aria-label')||b.textContent,disabled:b.disabled,html:b.outerHTML}))})),alerts:[...document.querySelectorAll('[role=alert]')].map(n=>n.textContent)})); log.push(`DOM ${JSON.stringify(state)}`); }
  if(context) await context.tracing.stop({path:'qa-artifacts/archive-trace.zip'}); await writeFile('qa-artifacts/archive-log.txt',log.join('\n')); throw e;
} finally { if(browser) await browser.close(); api.kill(); web.kill(); await prisma.$disconnect(); }
