import process from 'node:process';
import console from 'node:console';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile, lstat } from 'node:fs/promises';
import { URL } from 'node:url';

const name=process.argv[2]??'.env.release';
try {
  if(!/^\.env\.release(?:-clone)?$/.test(name))throw new Error();
  const file=new URL(`../../${name}`,import.meta.url);
  const info=await lstat(file);
  if(!info.isFile()||info.isSymbolicLink())throw new Error();
  const source=await readFile(file,'utf8');
  const matches=[...source.matchAll(/^\s*EMAIL_OTP_HMAC_KEY\s*=\s*(.*?)\s*$/gm)];
  if(matches.length!==1)throw new Error();
  const current=matches[0][1].replace(/^["']|["']$/g,'');
  if(/^[a-f0-9]{64}$/i.test(current)){
    console.log('Existing valid release key preserved.');
  }else if(current==='REPLACE_WITH_STABLE_64_HEX_KEY'){
    if(!process.argv.includes('--new-environment'))throw new Error();
    const updated=source.replace('EMAIL_OTP_HMAC_KEY=REPLACE_WITH_STABLE_64_HEX_KEY',
      `EMAIL_OTP_HMAC_KEY=${randomBytes(32).toString('hex')}`);
    if(updated===source)throw new Error();
    await writeFile(file,updated,{mode:0o600});
    console.log('New key written privately to release configuration. No live environment changed.');
  }else throw new Error();
}catch{
  console.error('Key setup stopped. Use the existing valid key for an existing environment. For a genuinely new environment, keep the exact template placeholder and pass --new-environment.');
  process.exitCode=1;
}
