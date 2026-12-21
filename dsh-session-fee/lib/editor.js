import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { normalizePriceBook } from './pricing.js';

// Curated display order only. Never use it as price-matching precedence.
const families = [
  ['OpenAI', /^GPT/i, ['GPT-6.3 Astra','GPT-6.2 Astra','GPT-6 Astra','GPT-6.2 Sol','GPT-6.1 Sol','GPT-6.1 Terra','GPT-6 Luna']],
  ['Anthropic', /^Claude/i], ['Google', /^Gemini/i, ['Gemini 4 Argon','Gemini 4 Carbon','Gemini 4 Neon','Gemini Helium','Gemini 4 Hydrogen','Gemini 3.8 Flash']],
  ['xAI', /^Grok/i], ['Subquadratic', /^SubQ /i],
  ['DeepSeek', /^DeepSeek/i, ['DeepSeek-V4-Pro','DeepSeek-V4.1-Flash']], ['阿里巴巴 · Qwen', /^Qwen/i],
  ['月之暗面 · Kimi', /^Kimi/i], ['智谱 · GLM', /^GLM/i, ['GLM-5.4','GLM-5.3','GLM-5.3-FlashX','GLM-5.3-Flash']],
  ['阶跃星辰 · StepFun', /^Step/i], ['小米 · MiMo', /^MiMo/i], ['MiniMax', /^MiniMax/i], ['腾讯 · Hunyuan', /^Hy4/i]
];
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const blank = () => ({ changes: [], vendors: [], order: [] });
const key = m => 'base:' + m.match[0].toLowerCase();
const label = m => m.name || m.match[0];
const vendorOf = m => families.find(f => f[1].test(label(m)))?.[0] || 'Other';
const rank = (order, value) => { const i = order.indexOf(value); return i < 0 ? Infinity : i; };
function compose(base, state) {
  const rows = new Map(base.models.map(model => [key(model), { id:key(model), vendor:vendorOf(model), model }]));
  for (const {id, vendor, model} of state.changes) {
    if (model === null) rows.delete(id);
    else if (model !== undefined || rows.has(id)) rows.set(id, { id, vendor, model:model ?? rows.get(id).model });
  }
  const book = {...base, models:[...rows.values()].map(r => r.model)};
  normalizePriceBook(book);
  const vendors = [...new Set([...rows.values()].map(r => r.vendor))].sort((a,b) => rank(state.vendors,a)-rank(state.vendors,b) || rank(families.map(f=>f[0]),a)-rank(families.map(f=>f[0]),b));
  const groups = vendors.map(vendor => {
    const defaults = families.find(f=>f[0]===vendor)?.[2] || [];
    return { vendor, rows:[...rows.values()].filter(r=>r.vendor===vendor).sort((a,b)=>rank(state.order,a.id)-rank(state.order,b.id) || rank(defaults,label(a.model))-rank(defaults,label(b.model))) };
  });
  return { book, groups };
}
export function openEditor(basePath, overlayPath) {
  function read() {
    const base = JSON.parse(readFileSync(basePath,'utf8')); normalizePriceBook(base);
    let state; try { state = JSON.parse(readFileSync(overlayPath,'utf8')); } catch(e) { if(e.code!=='ENOENT')throw e; state=blank(); }
    const {book, groups} = compose(base,state);
    return { base, state, book, groups, revision:digest([base,state]) };
  }
  function snapshot() { const {revision,groups}=read(); return {revision,groups}; }
  function mutate(cmd) {
    const {revision, base, state, groups} = read();
    if (!cmd || cmd.revision !== revision) fail('价格表已变化，请重新载入后再保存。',409);
    const rows=groups.flatMap(g=>g.rows), row=rows.find(r=>r.id===cmd.id);
    const change = (id, data) => { state.changes=state.changes.filter(c=>c.id!==id); state.changes.push({id,...data}); };
    switch(cmd.action) {
      case 'save': {
        if(cmd.id!=null&&!row) fail('找不到模型');
        if(typeof cmd.vendor!=='string'||!cmd.vendor.trim()||cmd.vendor.length>100) fail('请填写厂商（最多 100 字）');
        const m=cmd.model; if(!m||typeof m.name!=='string'||!m.name.trim()||!Array.isArray(m.match)||!m.match.length||(!m.catalog&&!m.rules?.length)) fail('模型名称、路由和计价规则不能为空');
        normalizePriceBook({...base,models:[m]});
        const id=row?.id??'user:'+randomUUID(), original=base.models.find(x=>key(x)===id);
        change(id,{vendor:cmd.vendor.trim(), ...(original && digest(m)===digest(original) ? {} : {model:m})}); break;
      }
      case 'delete': if(!row)fail('找不到模型'); change(row.id,{model:null}); break;
      case 'move': {
        const vendorLevel=cmd.level==='vendor';
        if(!vendorLevel && (cmd.level!=='model'||!row))fail('无效的排序对象');
        const list=vendorLevel?groups.map(g=>g.vendor):groups.find(g=>g.vendor===row.vendor).rows.map(r=>r.id);
        const i=list.indexOf(vendorLevel?cmd.vendor:row.id), j=i+cmd.delta;
        if(i<0||![1,-1].includes(cmd.delta)||j<0||j>=list.length)fail('已到列表边界');
        [list[i],list[j]]=[list[j],list[i]];
        if(vendorLevel)state.vendors=list;else state.order=[...state.order.filter(id=>!list.includes(id)),...list];break;
      }
      case 'reset': Object.assign(state,blank()); break;
      default: fail('不支持的操作');
    }
    const next=compose(base,state); // reject conflicts before touching disk
    mkdirSync(dirname(overlayPath),{recursive:true});
    const tmp=overlayPath+'.'+randomUUID()+'.tmp'; writeFileSync(tmp,JSON.stringify(state,null,2)+'\n',{mode:0o600,flag:'wx'}); renameSync(tmp,overlayPath);
    return {revision:digest([base,state]),groups:next.groups};
  }
  return {read,snapshot,mutate};
}
export const editorRoute='/session-fee/price-editor';
export function handler(editor, changed) {
  return async (req,res,peer) => {
    let result,status=200;
    try {
      if(peer?.principal?.kind!=='owner')fail('仅限已认证的 owner',403);
      if(req.method==='GET')result=editor.snapshot();
      else if(req.method==='POST') {
        if(!/^application\/json\b/i.test(req.headers['content-type']||''))fail('需要 JSON',415);
        let n=0; const chunks=[]; for await(const chunk of req){ n+=chunk.length;if(n>256*1024)fail('内容太大',413); chunks.push(chunk); }
        let command;try{command=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail('无效 JSON');}
        result=editor.mutate(command);changed();
      } else fail('不支持此方法',405);
    } catch(e) {status=e.status || (e.code?500:400); result={error:status===500?'价格文件读写失败，请查看 Host 日志。':e.message}; if(status===500)console.error('[session-fee]',e);}
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(result));
  };
}
