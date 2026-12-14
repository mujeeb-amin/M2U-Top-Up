import { request } from 'node:http';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { URL, URLSearchParams } from 'node:url';
import process from 'node:process';
import console from 'node:console';

export async function runZapPassive({origin,token}){
  const target=new URL(origin);
  const port=Number(process.env.M2U_ZAP_PORT);
  const key=process.env.M2U_ZAP_KEY;
  const report=process.env.M2U_ZAP_REPORT;
  if(process.env.QA_CONFIRM_DISPOSABLE!=='YES'||target.protocol!=='http:'||target.hostname!=='127.0.0.1'||
    target.origin!==origin||Number(target.port)<1024||[4000,5173,5432,port].includes(Number(target.port))||
    !Number.isInteger(port)||port<1024||port>65535||!key||!report||!/^[a-f0-9]{64}$/.test(token))
    throw Error('ZAP requires a guarded disposable QA origin and synthetic admin token.');
  async function api(path,params={}){
    const query=new URLSearchParams(params);
    const res=await globalThis.fetch(`http://127.0.0.1:${port}/JSON/${path}/?${query}`,{
      headers:{'X-ZAP-API-Key':key},signal:globalThis.AbortSignal.timeout(20000),redirect:'error'});
    if(!res.ok)throw Error('ZAP API HTTP failure: '+path);
    const data=await res.json();
    if(data.code)throw Error('ZAP API rejected: '+path);
    return data;
  }
  async function action(path,params){
    const d=await api(path,params);
    if(d.Result!=='OK')throw Error('ZAP action not confirmed: '+path);
  }
  const version=(await api('core/view/version')).version;
  const context='M2U-disposable';
  const created=await api('context/action/newContext',{contextName:context});
  if(!created.contextId)throw Error('ZAP context not created');
  await action('context/action/includeInContext',{contextName:context,regex:origin.replace(/\./g,'\\.')+'/.*'});
  await action('context/action/setContextInScope',{contextName:context,booleanInScope:'true'});
  await action('pscan/action/setEnabled',{enabled:'true'});
  await action('pscan/action/setScanOnlyInScope',{onlyInScope:'true'});
  const rules=(await api('pscan/view/scanners')).scanners;
  if(!Array.isArray(rules)||!rules.some(r=>String(r.enabled)==='true'))throw Error('No enabled passive rules');
  const before=Number((await api('core/view/numberOfMessages',{baseurl:origin})).numberOfMessages);
  if(!Number.isFinite(before)||before!==0)throw Error('Expected fresh ZAP session for this target');
  // Only ordinary GETs on the existing disposable app. No spider, active scan,
  // fuzzing, external URLs, redirects, or financial mutations.
  const paths=[['/',false,200],['/api/v1/health',false,200],['/api/v1/dashboard',false,401],
    ...['/me','/dashboard','/users','/customers','/suppliers','/stocks','/sales','/purchases','/system-settings','/backups'].map(p=>['/api/v1'+p,true,200])];
  const responses=[];
  for(const [path,auth,expected] of paths){
    const status=await new Promise((resolve,reject)=>{
      const req=request({host:'127.0.0.1',port,method:'GET',path:origin+path,
        headers:{Host:target.host,Accept:'*/*',...(auth?{Authorization:'Bearer '+token}:{})}},res=>{
        res.resume();res.on('end',()=>resolve(res.statusCode));res.on('error',reject);
      });
      req.setTimeout(30000,()=>req.destroy(Error('ZAP proxied GET timed out')));
      req.on('error',reject);req.end();
    });
    responses.push({path,authenticated:auth,status,expected});
    if(status!==expected)throw Error('Unexpected proxied status for '+path+': '+status);
  }
  let idle=0;
  for(let i=0;i<120&&idle<3;i++){
    const n=Number((await api('pscan/view/recordsToScan')).recordsToScan);
    if(!Number.isFinite(n))throw Error('Invalid passive queue status');
    idle=n===0?idle+1:0;
    if(idle<3)await delay(1000);
  }
  if(idle<3)throw Error('ZAP passive queue did not drain');
  const after=Number((await api('core/view/numberOfMessages',{baseurl:origin})).numberOfMessages);
  if(!Number.isFinite(after)||after<paths.length)throw Error('Incomplete ZAP proxy evidence');
  const total=Number((await api('core/view/numberOfAlerts',{baseurl:origin})).numberOfAlerts);
  if(!Number.isInteger(total)||total<0||total>10000)throw Error('Invalid alert count');
  const alerts=[];
  for(let start=0;start<total;start+=100){
    const page=(await api('core/view/alerts',{baseurl:origin,start:String(start),count:'100'})).alerts;
    if(!Array.isArray(page)||!page.length)throw Error('Incomplete ZAP alert page');
    for(const a of page){
      const url=new URL(a.url);
      if(url.origin!==origin)throw Error('Out-of-scope alert');
      // No evidence, request/response, auth headers, query strings or attack fields.
      alerts.push({rule:a.pluginId,name:a.name||a.alert,risk:a.risk,confidence:a.confidence,path:url.pathname});
    }
  }
  if(alerts.length!==total)throw Error('Alert count mismatch');
  await writeFile(report,JSON.stringify({status:total?'REVIEW':'NO_FINDINGS',version,scope:'Selected normal GET requests only; synthetic admin and unauthenticated access; no active scanning or browser crawl.',responses,messages:after,enabledRules:rules.filter(r=>String(r.enabled)==='true').length,findings:total,alerts},null,2)+'\n',{flag:'wx'});
  console.log(`ZAP passive inspection completed: ${total} alerts require review; ${after} observed messages.`);
}
