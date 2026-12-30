import { chromium } from 'playwright';
import { serve, freeze } from './lib.mjs';
const s = await serve(); const b = await chromium.launch(); const x = await b.newContext({ viewport: { width: 1440, height: 900 } }); await freeze(x); const p = await x.newPage();
for (const r of ['/top','/hr/ghcr.io-bjw-s-labs-charts-app-template-browserless','/repo/tyriis/home-ops']) { await p.goto(s.origin + r);
 console.log(r, await p.evaluate(() => ({ label: document.querySelector('label')?.outerHTML.slice(0,700), select: document.querySelector('select')?.parentElement.outerHTML.slice(0,300), tables: [...document.querySelectorAll('table')].map(t => t.outerHTML.replace(/<svg.*?<\/svg>/g,'<svg/>').slice(0,900)), imgs: [...document.images].map(i=>i.src+' '+i.naturalWidth), tablist: document.querySelector('[role=tablist]')?.outerHTML.slice(0,900) }))); }
await b.close(); s.close();
