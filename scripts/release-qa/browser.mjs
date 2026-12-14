import { URL } from 'node:url';
import console from 'node:console';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { root } from './db.mjs';

export async function buildBrowser(){
  const dir=await mkdtemp(join(tmpdir(),'m2u-release-browser-'));
  const result=spawnSync(process.execPath,[join(root,'node_modules','vite','bin','vite.js'),'build','--outDir',dir,'--emptyOutDir'],{
    cwd:join(root,'frontend'),env:{...process.env,VITE_API_BASE_URL:'/api/v1',VITE_DEMO_MODE:'false',VITE_PUBLIC_REGISTRATION_ENABLED:'false'},
    encoding:'utf8',timeout:180000
  });
  if(result.status!==0){await rm(dir,{recursive:true,force:true});throw Error('Isolated Vite build failed.');}
  return dir;
}
export async function browserChecks({origin,email,password,codes}){
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({headless:true,...(process.env.QA_CHROME_PATH?{executablePath:process.env.QA_CHROME_PATH}:{})});
  try {
    const context=await browser.newContext({viewport:{width:1440,height:960}});
    const errors=[];
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin){errors.push('External browser request blocked');return route.abort();}
      return route.continue();
    });
    await context.addInitScript(()=>{
      globalThis.__qaCspViolations=[];
      globalThis.document.addEventListener('securitypolicyviolation',event=>{
        globalThis.__qaCspViolations.push({directive:event.violatedDirective,blocked:event.blockedURI});
      });
      globalThis.localStorage.setItem('m2u-topup.language','en');
      globalThis.localStorage.setItem('m2u.theme.mode','light');
    });
    const page=await context.newPage();
    page.on('pageerror',()=>errors.push('Uncaught browser error'));
    page.on('console',msg=>{if(msg.type()==='error')errors.push('Browser console error');});
    page.on('response',res=>{if(res.status()>=500)errors.push(`HTTP ${res.status()} ${new URL(res.url()).pathname}`);});
    page.on('requestfailed',req=>{if(!req.failure()?.errorText.includes('ERR_ABORTED'))errors.push(`Network failure ${new URL(req.url()).pathname}`);});
    await page.goto(origin+'/');
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    const [loginResponse]=await Promise.all([
      page.waitForResponse(res=>res.url()===origin+'/api/v1/login' &&
        res.request().method()==='POST',{timeout:30000}),
      page.getByRole('button',{name:'Sign in',exact:true}).click()
    ]);
    assert.equal(loginResponse.status(),202,
      'Browser login must return HTTP 202 for an Email OTP challenge; check login policy and rate limits.');
    const loginResult=await loginResponse.json();
    assert.equal(loginResult.emailOtpRequired,true,'Browser login must require Email OTP');
    assert.ok(typeof loginResult.challenge==='string' && loginResult.challenge.length>0,
      'Browser login must provide a challenge');
    const input=page.locator('input[name="code"][autocomplete="one-time-code"]');
    await input.waitFor({state:'visible',timeout:30000});
    const code=codes.get(email);assert.match(code,/^\d{6}$/);codes.delete(email);
    await input.fill(code);
    const [verifyResponse]=await Promise.all([
      page.waitForResponse(res=>res.url()===origin+'/api/v1/login/verify-email-otp' &&
        res.request().method()==='POST',{timeout:30000}),
      page.getByRole('button',{name:'Verify',exact:true}).click()
    ]);
    assert.equal(verifyResponse.status(),200,'Browser OTP verification must return HTTP 200');
    await page.locator('.hero').waitFor({state:'visible'});
    const dashboardStyles=await page.evaluate(()=>{
      const computed=selector=>{
        const element=globalThis.document.querySelector(selector);
        return element?globalThis.getComputedStyle(element):null;
      };
      return {donut:computed('.dashboard-donut')?.backgroundImage,
        networkLogo:computed('.network-logo')?.backgroundColor,
        serviceWidth:computed('.service-bar-row i')?.width,
        incomeHeight:computed('.income-bar')?.height};
    });
    assert.match(dashboardStyles.donut??'',/conic-gradient/,'Dynamic network donut must render');
    assert.match(dashboardStyles.networkLogo??'',/^rgb\(/,'Network logo color must render');
    assert.ok(Number.parseFloat(dashboardStyles.serviceWidth)>0,'Service bar width must render');
    assert.ok(Number.parseFloat(dashboardStyles.incomeHeight)>=0,'Income chart must render');
    for(const title of ['Sales','Purchases','Inventory','Customers','Suppliers','Cash & Balances','Reports','Users','System Settings','Dashboard']){
      const nav=page.locator(`aside nav button[title="${title}"]`);
      await nav.waitFor();await nav.click();
      await page.locator('main').waitFor();
    }
    for(const title of ['Networks','Agencies']){
      const nav=page.locator(`aside nav button[title="${title}"]`);
      await nav.waitFor();await nav.click();
      await page.locator('main').waitFor();
      if(title==='Agencies') await page.locator('.agency-workspace').waitFor({state:'visible'});
    }
    await page.locator('aside nav button[title="Networks"]').click();
    const operator=page.locator('.operator-card').first();
    await operator.waitFor();
    assert.notEqual(await operator.evaluate(el=>globalThis.getComputedStyle(el).borderTopColor),'rgba(0, 0, 0, 0)');
    await page.locator('aside nav button[title="Dashboard"]').click();
    await page.locator('.hero').waitFor({state:'visible'});
    await page.locator('.dashboard-quick-grid button').first().click();
    await page.locator('.transaction-modal').waitFor({state:'visible'});
    assert.equal(await page.evaluate(()=>globalThis.getComputedStyle(globalThis.document.body).overflow),'hidden');
    await page.keyboard.press('Escape');
    await page.locator('.transaction-modal').waitFor({state:'hidden'});
    assert.notEqual(await page.evaluate(()=>globalThis.getComputedStyle(globalThis.document.body).overflow),'hidden');
    await page.locator('aside nav button[title="Dashboard"]').click();
    for(const [index,lang,dir] of [[1,'ps-AF','rtl'],[2,'fa-AF','rtl'],[0,'en','ltr']]){
      await page.locator('.language-trigger').click();
      await page.getByRole('menuitemradio').nth(index).click();
      assert.equal(await page.locator('html').getAttribute('lang'),lang);
      assert.equal(await page.locator('html').getAttribute('dir'),dir);
    }
    // Wait for Dashboard to render after navigation and for fonts to settle.
    await page.locator('.hero').waitFor({state:'visible'});
    await page.evaluate(async()=>{await globalThis.document.fonts.ready;});
    const overflowFailures=[];
    for(const width of [390,768,1440]){
      await page.setViewportSize({width,height:900});
      // Allow responsive transitions and React resize handlers to settle.
      // The original overflow condition is still required at every width.
      await page.waitForFunction(()=>{
        return globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth+1;
      },null,{timeout:2000}).catch(error=>{
        if(error.name!=='TimeoutError')throw error;
      });
      const report=await page.evaluate(()=>{
        const doc=globalThis.document;
        const viewport=globalThis.innerWidth;
        const round=n=>Math.round(n*10)/10;
        const label=el=>{
          const tag=el.tagName.toLowerCase();
          const classes=(el.getAttribute('class')||'').trim().split(/\s+/).filter(Boolean).slice(0,5);
          return tag+classes.map(c=>'.'+c).join('');
        };
        const candidates=[];
        for(const el of doc.body.querySelectorAll('*')){
          const rect=el.getBoundingClientRect();
          const style=globalThis.getComputedStyle(el);
          if(!rect.width||!rect.height||style.visibility==='hidden'||style.display==='none')continue;
          const beyond=Math.max(0,rect.right-viewport,-rect.left);
          const ownOverflow=Math.max(0,el.scrollWidth-el.clientWidth);
          if(beyond<=1&&ownOverflow<=1)continue;
          let container=null;
          for(let parent=el.parentElement;parent&&parent!==doc.body&&parent!==doc.documentElement;parent=parent.parentElement){
            if(['auto','scroll','hidden','clip'].includes(globalThis.getComputedStyle(parent).overflowX)){
              container=label(parent);
              break;
            }
          }
          candidates.push({
            element:label(el),parent:el.parentElement?label(el.parentElement):null,
            left:round(rect.left),right:round(rect.right),width:round(rect.width),
            clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,
            overflowX:style.overflowX,whiteSpace:style.whiteSpace,
            containingScroller:container,beyond:round(beyond),ownOverflow
          });
        }
        candidates.sort((a,b)=>Number(Boolean(a.containingScroller))-Number(Boolean(b.containingScroller))||
          Math.max(b.beyond,b.ownOverflow)-Math.max(a.beyond,a.ownOverflow));
        return {viewport,documentWidth:doc.documentElement.scrollWidth,
          bodyWidth:doc.body.scrollWidth,language:doc.documentElement.lang,
          direction:doc.documentElement.dir,overflowCandidates:candidates.slice(0,25)};
      });
      const passed=report.documentWidth<=report.viewport+1;
      console.log(`Viewport ${width}px: ${passed?'PASS':'FAIL'} (document ${report.documentWidth}px)`);
      if(!passed){
        overflowFailures.push({width,documentWidth:report.documentWidth});
        console.log('RESPONSIVE OVERFLOW DETAILS: '+JSON.stringify(report,null,2));
      }
    }
    assert.deepEqual(overflowFailures,[],'Responsive page overflow detected; see detailed selectors above.');
    await page.getByRole('button',{name:'Theme'}).click();
    assert.equal(await page.locator('html').evaluate(el=>el.classList.contains('dark')),true);
    await page.getByRole('button',{name:'Theme'}).click();
    assert.equal(await page.locator('html').evaluate(el=>el.classList.contains('dark')),false);
    await page.waitForFunction(()=>Boolean(globalThis.navigator.serviceWorker.controller),{},{timeout:30000});
    const cached=await page.evaluate(async()=>{
      const result=[];
      for(const name of await globalThis.caches.keys())for(const req of await (await globalThis.caches.open(name)).keys())result.push(new globalThis.URL(req.url).pathname);
      return result;
    });
    assert.ok(cached.includes('/offline.html'));
    assert.ok(cached.every(path=>!path.startsWith('/api/')),'No API data in service worker caches');
    assert.deepEqual(await page.evaluate(()=>globalThis.__qaCspViolations),[],'No CSP violations during browser checks');
    assert.deepEqual(errors,[]);
    await context.setOffline(true);
    await page.goto(origin+'/');
    assert.ok((await page.locator('body').innerText()).trim().length>0);
    assert.equal(await page.locator('.hero').count(),0,'Offline must not show authenticated dashboard');
    await context.close();
    console.log('PASS selected real-browser login, navigation, languages, themes, viewport and PWA cache/offline checks.');
  } finally {await browser.close();}
}
