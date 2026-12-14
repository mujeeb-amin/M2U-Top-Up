import console from 'node:console';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import process from 'node:process';
const root=fileURLToPath(new URL('../../',import.meta.url));
const lock=JSON.parse(await readFile(new URL('../../package-lock.json',import.meta.url),'utf8'));
const effects=Object.entries(lock.packages??{}).filter(([path])=>/(^|\/)node_modules\/effect$/.test(path));
let blocked=!effects.length;
for(const [path,pkg] of effects){
  const version=pkg.version??'unknown';
  const m=/^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  // Known advisory baseline from prior report; not a replacement for live audit.
  const knownPatched=m&&(Number(m[1])>3||(Number(m[1])===3&&(Number(m[2])>22||(Number(m[2])===22&&Number(m[3])>=1))));
  console.log(`${path}: ${version} ${knownPatched?'passes known advisory version floor':'BLOCKED / unknown version'}`);
  if(!knownPatched)blocked=true;
}
const npm=process.platform==='win32'?'npm.cmd':'npm';
for(const args of [['ls','--all','--json'],['audit','--json','--fetch-retries=0','--fetch-timeout=20000'],['audit','--omit=dev','--json','--fetch-retries=0','--fetch-timeout=20000']]){
  const result=spawnSync(npm,args,{cwd:root,encoding:'utf8',timeout:90000,shell:process.platform==='win32',maxBuffer:20*1024*1024});
  let data;try{data=JSON.parse(result.stdout??'');}catch{ /* fail closed */ }
  const audit=args[0]==='audit';
  const pass=result.status===0&&data&&!data.error&&(audit?data.metadata?.vulnerabilities?.total===0:!data.problems?.length);
  console.log(`${args.join(' ')}: ${pass?'PASS':'BLOCKED (nonzero, unavailable or invalid evidence)'}`);
  if(!pass)blocked=true;
}
console.log(blocked?'DEPENDENCY GATE: BLOCKED':'DEPENDENCY GATE: PASS (current tree and audits only; clean install still required)');
process.exitCode=blocked?1:0;
