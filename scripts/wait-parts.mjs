const root=process.cwd();
const { chromium } = await import(root+'/node_modules/playwright/index.mjs');
import { readFileSync } from 'node:fs';
const b=await chromium.launch();
const html=readFileSync(root+'/dist/examples/good.html','utf8');
const med=a=>a.sort((x,y)=>x-y)[a.length>>1].toFixed(1);
const axe=readFileSync(root+'/node_modules/axe-core/axe.min.js','utf8').replace('window.axe=axe','void 0');
const T={
  noop:p=>p.evaluate(()=>1),
  fonts:p=>p.evaluate(async()=>{await document.fonts.ready}),
  raf2:p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))),
  'raf2 again':p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))),
  'wff true':async p=>{await (await p.waitForFunction(()=>true)).dispose()},
  'wff true again':async p=>{await (await p.waitForFunction(()=>true)).dispose()},
  'wff full':async p=>{await (await p.waitForFunction(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return true})).dispose()},
  'send axe text only':p=>p.evaluate(s=>s.length,axe),
  'compile only':p=>p.evaluate(s=>{new Function(s);return 1},axe),
  'eval axe':async p=>{await (await p.evaluateHandle('({c:(()=>{const module={exports:{}};const define=undefined;'+axe+'\n return module.exports})()})')).dispose()},
};
for(const mode of ['goto','setContent']){
  const out={}; const c=await b.newContext({viewport:{width:390,height:844}}); const p=await c.newPage();
  for(let i=0;i<12;i++){
    for(const [k,f] of Object.entries(T)){
      if(!k.endsWith('again')){ if(mode==='goto') await p.goto('file://'+root+'/dist/examples/good.html'); else await p.setContent(html); }
      const t=performance.now(); await f(p); (out[k]??=[]).push(performance.now()-t);
    }
  }
  console.log(mode,Object.entries(out).map(([k,v])=>k+' '+med(v)).join(' | ')); await c.close();
}
await b.close();
