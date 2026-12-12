import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openEditor, handler } from '../lib/editor.js';
import { createPricer, normalizePriceBook } from '../lib/pricing.js';

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'fee-editor-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const base=join(dir,'prices.json'),over=join(dir,'custom.json');writeFileSync(base,readFileSync(new URL('../prices.json',import.meta.url)));
  return {base,open:()=>openEditor(base,over)};
}
test('ordering is persistent, independent of billing; edits merge over newer defaults',t=>{
  const f=fixture(t),e=f.open(), orig=e.read().book, send=op=>e.mutate({revision:e.snapshot().revision,...op});
  assert.deepEqual(e.snapshot().groups.slice(0,4).map(g=>g.vendor),['OpenAI','Anthropic','Google','xAI']);
  const group=e.snapshot().groups[0];assert.equal(group.vendor,'OpenAI');
  assert.deepEqual(group.rows.slice(0,2).map(r=>r.model.name),['GPT-6.3 Astra','GPT-6.2 Astra']);
  assert.ok(e.snapshot().groups.find(g=>g.vendor==='Subquadratic').rows.some(r=>r.model.name==='SubQ Savant 1.4'));
  send({action:'move',level:'model',id:group.rows[0].id,delta:1});assert.equal(e.snapshot().groups[0].rows[1].id,group.rows[0].id);
  send({action:'move',level:'vendor',vendor:group.vendor,delta:1});assert.equal(e.snapshot().groups[1].vendor,group.vendor);
  assert.deepEqual(e.read().book,orig);
  const r=e.snapshot().groups.flatMap(x=>x.rows).find(x=>x.model.name==='GLM-5.4');r.model.rules[0].input=88;
  send({action:'save',id:r.id,vendor:r.vendor,model:r.model});
  const book=normalizePriceBook(f.open().read().book),fee=createPricer({book}).price({provider:'qoder',model:'glm-5.4'},{uncachedInputTokens:1e6,cacheReadTokens:0,cacheWriteTokens:0,outputTokens:0,reasoningTokens:0},0);
  assert.equal(fee.amount,88);assert.deepEqual(JSON.parse(readFileSync(f.base)),orig);
  const extra={name:'Future',match:['*/future'],rules:[{input:1,output:2,currency:'USD'}]};writeFileSync(f.base,JSON.stringify({...orig,models:[...orig.models,extra]}));assert.ok(e.read().book.models.some(m=>m.name==='Future'));
});
test('add, conflict, duplicate, delete and reset do not overwrite the baseline',t=>{
  const e=fixture(t).open(),s=e.snapshot(),send=op=>e.mutate({revision:e.snapshot().revision,...op});
  const m={name:'New',match:['*/new'],rules:[{input:0,output:2,currency:'USD'}]};send({action:'save',model:m,vendor:'Lab'});
  assert.throws(()=>e.mutate({action:'reset',revision:s.revision}),e=>e.status===409);
  assert.throws(()=>send({action:'save',model:m,vendor:'Else'}),/already claimed/);
  const row=e.snapshot().groups.find(g=>g.vendor==='Lab').rows[0];send({action:'delete',id:row.id});assert.ok(!e.snapshot().groups.some(g=>g.vendor==='Lab'));
  send({action:'delete',id:s.groups[0].rows[0].id});send({action:'reset'});assert.deepEqual(e.snapshot(),s);
});
test('price API refuses unauthenticated or non-owner requests',async()=>{
  const cb=handler({snapshot:()=>assert.fail('not authorized')},()=>{});
  for(const peer of [undefined,{principal:{kind:'guest'}}])await cb({method:'GET'},{writeHead(code){assert.equal(code,403)},end(){}},peer);
});
