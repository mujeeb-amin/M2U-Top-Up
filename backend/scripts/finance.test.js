import test from 'node:test';
import assert from 'node:assert/strict';
import {dr,cr,checkLines,post} from '../src/finance.js';
test('partial purchase balances',()=>checkLines([dr('INVENTORY',9400n),cr('CASH',4000n),cr('AP',5400n,'s')]));
test('partial sale balances',()=>checkLines([dr('CASH',5000n),dr('AR',4700n,'c'),cr('REVENUE',9700n),dr('COGS',9400n),cr('INVENTORY',9400n)]));
test('unbalanced and negative entries rejected',()=>{assert.throws(()=>checkLines([dr('CASH',2n),cr('CAPITAL',1n)]));assert.throws(()=>checkLines([dr('CASH',-1n),cr('CAPITAL',-1n)]));});
test('insufficient cash rejects before journal creation',async()=>{const t={journalLine:{aggregate:async()=>({_sum:{debit:100n,credit:0n}})},journal:{create:()=>assert.fail('must not write')}};await assert.rejects(post(t,{id:'u'},'x','EXPENSE','AFN',[dr('EXPENSE',101n),cr('CASH',101n)]),/Insufficient cash/);});
test('capital does not use revenue account',async()=>{const t={journal:{create:async({data})=>data}};const v=await post(t,{id:'u'},'x','CAPITAL','USD',[dr('CASH',100n),cr('CAPITAL',100n)]);assert.equal(v.currency,'USD');assert.equal(v.lines.create[1].account,'CAPITAL');});
